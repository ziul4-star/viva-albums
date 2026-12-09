import { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, shell } from 'electron';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AppPreferences, ExportFormat, ImageAsset, ImportFileResult, Project, RecentProjectEntry } from '../src/lib/album/types';
import { GITHUB_URL } from '../src/lib/appMeta';
import { normalizeProject } from '../src/lib/album/ops';
import type { Manifest } from '../src/lib/album/validate';
import {
  collectImageFilesFromPaths,
  exportSpreadMaximumQuality,
  importImageFile,
  previewPathsFor,
  writeExportManifestAndReadme,
} from './imagePipeline';
import { ProjectFileWatcher, detectPhotoshopExe, launchPhotoshopWithFile } from './photoshop';

// Must be called before app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'viva-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      bypassCSP: true,
    },
  },
]);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let exportCancelled = false;
let currentProjectAssetsByPath = new Map<string, ImageAsset>();
let pendingOpenPath: string | null = extractVivaArg(process.argv);

function extractVivaArg(argv: string[]): string | null {
  for (const a of argv.slice(1)) {
    if (a && !a.startsWith('-') && a.toLowerCase().endsWith('.viva')) {
      return a;
    }
  }
  return null;
}

function getAppDataPaths() {
  const userData = app.getPath('userData');
  return {
    userData,
    previewsDir: path.join(userData, 'previews'),
    prefsFile: path.join(userData, 'preferences.json'),
    recentFile: path.join(userData, 'recent-projects.json'),
  };
}

async function atomicWriteJson(targetPath: string, data: unknown): Promise<void> {
  const dir = path.dirname(targetPath);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  const fh = await fs.open(tmpPath, 'w');
  try {
    await fh.writeFile(JSON.stringify(data, null, 2), 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
  await fs.rename(tmpPath, targetPath);
}

async function readPreferences(): Promise<AppPreferences> {
  const { prefsFile } = getAppDataPaths();
  try {
    const raw = await fs.readFile(prefsFile, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AppPreferences>;
    return {
      photoshopPath: parsed.photoshopPath ?? null,
      lastExportDir: parsed.lastExportDir ?? null,
      lastProjectDir: parsed.lastProjectDir ?? null,
      defaultJpegQuality: parsed.defaultJpegQuality ?? 92,
      invertTimelineWheel: Boolean(parsed.invertTimelineWheel),
      ...(parsed.lastBorderStyle ? { lastBorderStyle: parsed.lastBorderStyle } : {}),
      ...(parsed.lastCustomSpec ? { lastCustomSpec: parsed.lastCustomSpec } : {}),
    };
  } catch {
    return {
      photoshopPath: null,
      lastExportDir: null,
      lastProjectDir: null,
      defaultJpegQuality: 92,
      invertTimelineWheel: false,
    };
  }
}

async function writePreferences(patch: Partial<AppPreferences>): Promise<AppPreferences> {
  const { prefsFile } = getAppDataPaths();
  const prev = await readPreferences();
  const next = { ...prev, ...patch };
  await atomicWriteJson(prefsFile, next);
  return next;
}

async function readRecentProjects(): Promise<RecentProjectEntry[]> {
  const { recentFile } = getAppDataPaths();
  try {
    const raw = await fs.readFile(recentFile, 'utf8');
    const list = JSON.parse(raw) as RecentProjectEntry[];
    if (!Array.isArray(list)) return [];
    const existing: RecentProjectEntry[] = [];
    for (const item of list) {
      if (item.filePath && (await fs.stat(item.filePath).then((s) => s.isFile()).catch(() => false))) {
        existing.push(item);
      }
    }
    return existing;
  } catch {
    return [];
  }
}

async function upsertRecentProject(project: Project, filePath: string): Promise<void> {
  const { recentFile } = getAppDataPaths();
  const prev = await readRecentProjects();
  const entry: RecentProjectEntry = {
    id: project.id,
    name: project.name,
    filePath,
    presetName: project.albumSpec.name,
    spreadCount: project.spreads.length,
    imageCount: Object.keys(project.images).length,
    updatedAt: project.updatedAt,
  };
  const next = [entry, ...prev.filter((x) => x.filePath.toLowerCase() !== filePath.toLowerCase())].slice(0, 20);
  await atomicWriteJson(recentFile, next);
}

async function openProjectFromPath(filePath: string): Promise<{ ok: boolean; project?: Project; error?: string }> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = normalizeProject(JSON.parse(raw) as Project);
    parsed.filePath = filePath;
    // Check which original files still exist on disk
    for (const img of Object.values(parsed.images)) {
      const ok = await fs
        .stat(img.filePath)
        .then((s) => s.isFile())
        .catch(() => false);
      img.status = ok ? 'ok' : 'missing';
    }
    await upsertRecentProject(parsed, filePath);
    syncWatchedAssets(Object.values(parsed.images));
    return { ok: true, project: parsed };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Falha ao abrir o projeto.' };
  }
}

const fileWatcher = new ProjectFileWatcher(async (changedPath) => {
  const existing = currentProjectAssetsByPath.get(changedPath.toLowerCase());
  if (!existing) return;
  try {
    const { previewsDir } = getAppDataPaths();
    const updated = await importImageFile(changedPath, previewsDir, {
      forceRegenerate: true,
      existingId: existing.id,
      prevVersion: existing.previewVersion ?? 1,
    });
    // Keep user ratings/favorites/colorLabel from the project
    updated.rating = existing.rating;
    updated.isFavorite = existing.isFavorite;
    updated.colorLabel = existing.colorLabel ?? updated.colorLabel;
    currentProjectAssetsByPath.set(changedPath.toLowerCase(), updated);
    mainWindow?.webContents.send('images:updated', updated);
  } catch {
    // ignore transient read lock while another app finishes writing
  }
});

function syncWatchedAssets(assets: ImageAsset[]) {
  currentProjectAssetsByPath = new Map(assets.map((a) => [path.resolve(a.filePath).toLowerCase(), a]));
  void fileWatcher.setWatchedFiles(assets.filter((a) => a.status !== 'missing').map((a) => a.filePath));
}

const EDITOR_MENU_ITEM_IDS = [
  'save-album',
  'save-album-as',
  'import-photos',
  'export-album',
  'undo',
  'redo',
  'open-photoshop',
  'mode-editor',
  'mode-storyboard',
  'mode-present',
] as const;

let isEditorActive = false;

function syncMenuEditorState(active: boolean) {
  isEditorActive = active;
  const menu = Menu.getApplicationMenu();
  if (!menu) return;
  for (const id of EDITOR_MENU_ITEM_IDS) {
    const item = menu.getMenuItemById(id);
    if (item) {
      item.enabled = active;
    }
  }
}

function createMenu() {
  const send = (cmd: string) => mainWindow?.webContents.send('menu:command', cmd);
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'Arquivo',
      submenu: [
        { label: 'Novo Álbum…', accelerator: 'CmdOrCtrl+N', click: () => send('new-album') },
        { label: 'Abrir Projeto…', accelerator: 'CmdOrCtrl+O', click: () => send('open-album') },
        { id: 'save-album', label: 'Salvar', accelerator: 'CmdOrCtrl+S', enabled: isEditorActive, click: () => send('save-album') },
        {
          id: 'save-album-as',
          label: 'Salvar Como…',
          accelerator: 'CmdOrCtrl+Shift+S',
          enabled: isEditorActive,
          click: () => send('save-album-as'),
        },
        { type: 'separator' },
        {
          id: 'import-photos',
          label: 'Importar Fotos…',
          accelerator: 'CmdOrCtrl+I',
          enabled: isEditorActive,
          click: () => send('import-photos'),
        },
        {
          id: 'export-album',
          label: 'Exportar Álbum…',
          accelerator: 'CmdOrCtrl+Shift+E',
          enabled: isEditorActive,
          click: () => send('export-album'),
        },
        { type: 'separator' },
        { label: 'Sair', role: 'quit' },
      ],
    },
    {
      label: 'Editar',
      submenu: [
        { id: 'undo', label: 'Desfazer', accelerator: 'CmdOrCtrl+Z', enabled: isEditorActive, click: () => send('undo') },
        { id: 'redo', label: 'Refazer', accelerator: 'CmdOrCtrl+Shift+Z', enabled: isEditorActive, click: () => send('redo') },
        { type: 'separator' },
        {
          id: 'open-photoshop',
          label: 'Abrir Foto no Photoshop',
          accelerator: 'CmdOrCtrl+E',
          enabled: isEditorActive,
          click: () => send('open-photoshop'),
        },
        { type: 'separator' },
        { label: 'Configurações…', accelerator: 'CmdOrCtrl+,', click: () => send('open-settings') },
      ],
    },
    {
      label: 'Visualizar',
      submenu: [
        { id: 'mode-editor', label: 'Modo Editor', enabled: isEditorActive, click: () => send('mode-editor') },
        {
          id: 'mode-storyboard',
          label: 'Modo Storyboard (Grade)',
          accelerator: 'G',
          enabled: isEditorActive,
          click: () => send('mode-storyboard'),
        },
        {
          id: 'mode-present',
          label: 'Modo Apresentação (Tela Cheia)',
          accelerator: 'F',
          enabled: isEditorActive,
          click: () => send('mode-present'),
        },
        { type: 'separator' },
        { label: 'Tela Cheia da Janela', role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Ajuda',
      submenu: [
        { label: 'Sobre o Viva Albums', click: () => send('open-about') },
        { label: 'Apoiar / Doações', click: () => send('open-donations') },
        { type: 'separator' },
        { label: 'Repositório no GitHub', click: () => void shell.openExternal(GITHUB_URL) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: '#1b1b1b',
    title: 'Viva Albums',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  createMenu();

  if (process.env.VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.webContents.on('did-finish-load', async () => {
    if (pendingOpenPath) {
      const target = pendingOpenPath;
      pendingOpenPath = null;
      const res = await openProjectFromPath(target);
      if (res.ok && res.project) {
        mainWindow?.webContents.send('project:opened-from-os', res.project);
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.on('second-instance', async (_event, argv) => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
  const fileArg = extractVivaArg(argv);
  if (fileArg) {
    const res = await openProjectFromPath(fileArg);
    if (res.ok && res.project) {
      mainWindow?.webContents.send('project:opened-from-os', res.project);
    }
  }
});

app.whenReady().then(() => {
  const { previewsDir } = getAppDataPaths();

  protocol.handle('viva-media', async (request) => {
    try {
      const u = new URL(request.url);
      if (u.hostname === 'preview') {
        const parts = u.pathname.split('/').filter(Boolean);
        const fingerprint = decodeURIComponent(parts[0] ?? '');
        const level = Number(parts[1] ?? 0) >= 1 ? 1 : 0;
        const { l0, l1 } = previewPathsFor(previewsDir, fingerprint);
        const target = level === 1 ? l1 : l0;
        const exists = await fs.stat(target).then(() => true).catch(() => false);
        const finalPath = exists ? target : l0;
        return net.fetch(pathToFileURL(finalPath).toString());
      }
      if (u.hostname === 'file') {
        const filePath = u.searchParams.get('path');
        if (!filePath) return new Response('Missing path', { status: 400 });
        return net.fetch(pathToFileURL(path.resolve(filePath)).toString());
      }
      return new Response('Not found', { status: 404 });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  // Preferences & recents
  ipcMain.handle('prefs:get', () => readPreferences());
  ipcMain.handle('prefs:set', (_e, patch: Partial<AppPreferences>) => writePreferences(patch));
  ipcMain.handle('projects:recent', () => readRecentProjects());
  ipcMain.handle('projects:remove-recent', async (_e, filePath: string) => {
    const { recentFile } = getAppDataPaths();
    const list = await readRecentProjects();
    const next = list.filter((x) => x.filePath.toLowerCase() !== filePath.toLowerCase());
    await atomicWriteJson(recentFile, next);
    return next;
  });

  // File & folder dialogs
  ipcMain.handle('dialog:pick-images', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Importar Fotos',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Imagens', extensions: ['jpg', 'jpeg', 'png', 'webp', 'tif', 'tiff'] }],
    });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.handle('dialog:pick-folder', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Selecionar Pasta com Fotos',
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return [];
    return collectImageFilesFromPaths(res.filePaths);
  });

  ipcMain.handle('images:scan-paths', (_e, paths: string[]) => collectImageFilesFromPaths(paths));

  ipcMain.handle('images:import', async (_e, filePaths: string[]) => {
    const sortedPaths = [...filePaths].sort((a, b) =>
      path.basename(a).localeCompare(path.basename(b), undefined, { numeric: true, sensitivity: 'base' }),
    );
    const results = new Array<ImportFileResult>(sortedPaths.length);
    const total = sortedPaths.length;
    let nextIndex = 0;
    let done = 0;

    // Process 4 images concurrently using sharp while preserving natural filename order
    const worker = async () => {
      while (true) {
        const idx = nextIndex++;
        if (idx >= total) break;
        const filePath = sortedPaths[idx];
        try {
          const asset = await importImageFile(filePath, previewsDir);
          currentProjectAssetsByPath.set(path.resolve(asset.filePath).toLowerCase(), asset);
          results[idx] = { filePath, asset };
          done++;
          mainWindow?.webContents.send('import:progress', { done, total, asset });
        } catch (err) {
          results[idx] = { filePath, error: err instanceof Error ? err.message : 'Erro ao ler imagem' };
          done++;
          mainWindow?.webContents.send('import:progress', { done, total });
        }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    return results;
  });

  ipcMain.handle('images:relink-folder', async (_e, assets: ImageAsset[]) => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Selecionar Pasta das Fotos Originais',
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths.length) {
      const remaining = assets.filter((a) => a.status === 'missing').length;
      return { relinked: [], remainingMissing: remaining };
    }
    const foundPaths = await collectImageFilesFromPaths(res.filePaths);
    const byName = new Map<string, string>();
    for (const fp of foundPaths) {
      byName.set(path.basename(fp).toLowerCase(), fp);
    }
    const relinked: ImageAsset[] = [];
    for (const a of assets) {
      const candidate = byName.get(a.fileName.toLowerCase());
      if (candidate) {
        try {
          const updated = await importImageFile(candidate, previewsDir, {
            existingId: a.id,
            prevVersion: a.previewVersion ?? 1,
          });
          updated.rating = a.rating;
          updated.isFavorite = a.isFavorite;
          updated.colorLabel = a.colorLabel;
          currentProjectAssetsByPath.set(path.resolve(updated.filePath).toLowerCase(), updated);
          relinked.push(updated);
        } catch {
          // ignore unreadable
        }
      }
    }
    const relinkedIds = new Set(relinked.map((r) => r.id));
    const remainingMissing = assets.filter((a) => a.status === 'missing' && !relinkedIds.has(a.id)).length;
    return { relinked, remainingMissing };
  });

  ipcMain.handle('images:watch', async (_e, assetsOrPaths: (string | ImageAsset)[]) => {
    const resolvedPaths: string[] = [];
    for (const item of assetsOrPaths) {
      if (typeof item === 'string') {
        resolvedPaths.push(item);
      } else if (item && item.filePath) {
        currentProjectAssetsByPath.set(path.resolve(item.filePath).toLowerCase(), item);
        if (item.status !== 'missing') resolvedPaths.push(item.filePath);
      }
    }
    await fileWatcher.setWatchedFiles(resolvedPaths);
  });

  // Save & open .viva projects
  ipcMain.handle('project:save', async (_e, payload: { project: Project; forceSaveAs?: boolean }) => {
    const project = payload.project;
    let targetPath = payload.forceSaveAs ? undefined : project.filePath;
    if (!targetPath) {
      const prefs = await readPreferences();
      const baseDir = prefs.lastProjectDir || app.getPath('documents');
      const safeName = project.name.replace(/[<>:"/\\|?*]+/g, '_').trim() || 'Novo_Album';
      const res = await dialog.showSaveDialog(mainWindow!, {
        title: 'Salvar Projeto Viva Albums',
        defaultPath: path.join(baseDir, `${safeName}.viva`),
        filters: [{ name: 'Projeto Viva Albums', extensions: ['viva'] }],
      });
      if (res.canceled || !res.filePath) return { ok: false, canceled: true };
      targetPath = res.filePath;
      await writePreferences({ lastProjectDir: path.dirname(targetPath) });
    }
    const toWrite: Project = {
      ...project,
      filePath: targetPath,
      updatedAt: new Date().toISOString(),
    };
    try {
      await atomicWriteJson(targetPath, toWrite);
      await upsertRecentProject(toWrite, targetPath);
      syncWatchedAssets(Object.values(toWrite.images));
      return { ok: true, filePath: targetPath };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Erro ao salvar projeto.' };
    }
  });

  ipcMain.handle('project:open-dialog', async () => {
    const prefs = await readPreferences();
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Abrir Projeto Viva Albums',
      defaultPath: prefs.lastProjectDir || app.getPath('documents'),
      properties: ['openFile'],
      filters: [{ name: 'Projeto Viva Albums', extensions: ['viva'] }],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    const fp = res.filePaths[0];
    await writePreferences({ lastProjectDir: path.dirname(fp) });
    return openProjectFromPath(fp);
  });

  ipcMain.handle('project:open-path', (_e, filePath: string) => openProjectFromPath(filePath));

  // Export at maximum quality
  ipcMain.handle('export:pick-folder', async () => {
    const prefs = await readPreferences();
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Escolher Pasta de Destino para Exportação',
      defaultPath: prefs.lastExportDir || app.getPath('desktop'),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return null;
    await writePreferences({ lastExportDir: res.filePaths[0] });
    return res.filePaths[0];
  });

  ipcMain.handle(
    'export:run',
    async (
      _e,
      payload: { project: Project; outDir: string; format: ExportFormat; jpegQuality?: number; manifest: Manifest },
    ) => {
      exportCancelled = false;
      const { project, outDir, format, jpegQuality, manifest } = payload;
      try {
        await fs.mkdir(outDir, { recursive: true });
        const total = project.spreads.length;
        const metaCache = new Map<string, Promise<{ origW: number; origH: number }>>();
        const concurrency = Math.min(3, Math.max(2, Math.floor(os.cpus().length / 2)));
        let nextIndex = 0;
        let completed = 0;

        const worker = async () => {
          while (true) {
            if (exportCancelled) return;
            const idx = nextIndex++;
            if (idx >= total) return;
            const spread = project.spreads[idx];
            const res = await exportSpreadMaximumQuality(
              project,
              spread,
              idx,
              outDir,
              format,
              jpegQuality,
              metaCache,
            );
            completed++;
            mainWindow?.webContents.send('export:progress', {
              current: completed,
              total,
              fileName: res.fileName,
            });
          }
        };

        const workerCount = Math.min(concurrency, Math.max(1, total));
        await Promise.all(Array.from({ length: workerCount }, () => worker()));

        if (exportCancelled) {
          return { ok: false, canceled: true, error: 'Exportação cancelada pelo usuário.' };
        }
        await writeExportManifestAndReadme(project, manifest, outDir);
        return { ok: true, outDir, count: total };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : 'Falha na exportação.' };
      }
    },
  );

  ipcMain.handle('export:cancel', () => {
    exportCancelled = true;
  });

  ipcMain.handle('shell:open-path', async (_e, payload: { target: string; revealFile?: boolean }) => {
    if (payload.revealFile) shell.showItemInFolder(path.resolve(payload.target));
    else await shell.openPath(path.resolve(payload.target));
  });

  ipcMain.handle('shell:open-external', async (_e, url: string) => {
    try {
      const u = new URL(url);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        await shell.openExternal(u.toString());
        return { ok: true };
      }
      return { ok: false };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    platform: process.platform,
  }));

  ipcMain.handle('app:set-editor-active', (_e, active: boolean) => {
    syncMenuEditorState(Boolean(active));
  });

  // Adobe Photoshop integration
  ipcMain.handle('photoshop:detect', async () => {
    const prefs = await readPreferences();
    const found = await detectPhotoshopExe(prefs.photoshopPath);
    if (found && !prefs.photoshopPath) {
      await writePreferences({ photoshopPath: found });
    }
    return { found: !!found, path: found };
  });

  ipcMain.handle('photoshop:pick-exe', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Selecionar Adobe Photoshop (Photoshop.exe)',
      defaultPath: 'C:\\Program Files\\Adobe',
      properties: ['openFile'],
      filters: [{ name: 'Executável Photoshop', extensions: ['exe'] }],
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, path: null };
    const exePath = res.filePaths[0];
    await writePreferences({ photoshopPath: exePath });
    return { ok: true, path: exePath };
  });

  ipcMain.handle('photoshop:open', async (_e, filePath: string) => {
    const prefs = await readPreferences();
    const res = await launchPhotoshopWithFile(filePath, prefs.photoshopPath);
    if (res.ok && res.photoshopPath && !prefs.photoshopPath) {
      await writePreferences({ photoshopPath: res.photoshopPath });
    }
    return res;
  });

  createWindow();
});

app.on('window-all-closed', () => {
  void fileWatcher.close();
  if (process.platform !== 'darwin') app.quit();
});
