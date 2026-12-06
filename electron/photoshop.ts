import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import chokidar, { type FSWatcher } from 'chokidar';

const execFileAsync = promisify(execFile);

async function fileExists(p: string): Promise<boolean> {
  try {
    const st = await fs.stat(p);
    return st.isFile();
  } catch {
    return false;
  }
}

async function queryRegistryAppPath(): Promise<string | null> {
  if (process.platform !== 'win32') return null;
  const keys = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\Photoshop.exe',
    'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\Photoshop.exe',
  ];
  for (const key of keys) {
    try {
      const { stdout } = await execFileAsync('reg', ['query', key, '/ve'], { windowsHide: true });
      const match = stdout.match(/REG_(?:SZ|EXPAND_SZ)\s+(.+)/i);
      if (match?.[1]) {
        const candidate = match[1].trim().replace(/^"|"$/g, '');
        if (await fileExists(candidate)) return candidate;
      }
    } catch {
      // registry key missing
    }
  }
  return null;
}

async function scanAdobeProgramFiles(): Promise<string | null> {
  const roots = [
    process.env.ProgramFiles || 'C:\\Program Files',
    process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)',
  ];
  const candidates: string[] = [];
  for (const root of roots) {
    const adobeDir = path.join(root, 'Adobe');
    try {
      const entries = await fs.readdir(adobeDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() && /photoshop/i.test(entry.name)) {
          const exe = path.join(adobeDir, entry.name, 'Photoshop.exe');
          if (await fileExists(exe)) candidates.push(exe);
        }
      }
    } catch {
      // folder does not exist
    }
  }
  if (!candidates.length) return null;
  // Prefer newest version (highest year/number in folder name)
  candidates.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  return candidates[0];
}

export async function detectPhotoshopExe(savedPath?: string | null): Promise<string | null> {
  if (savedPath && (await fileExists(savedPath))) return savedPath;
  const fromReg = await queryRegistryAppPath();
  if (fromReg) return fromReg;
  return scanAdobeProgramFiles();
}

export async function launchPhotoshopWithFile(
  filePath: string,
  savedPhotoshopPath?: string | null,
): Promise<{ ok: boolean; photoshopPath?: string; reason?: string; error?: string }> {
  if (!(await fileExists(filePath))) {
    return { ok: false, reason: 'FILE_NOT_FOUND', error: `Arquivo original não encontrado: ${filePath}` };
  }
  const exe = await detectPhotoshopExe(savedPhotoshopPath);
  if (!exe) {
    return {
      ok: false,
      reason: 'PHOTOSHOP_NOT_FOUND',
      error: 'Adobe Photoshop não localizado automaticamente. Selecione o executável Photoshop.exe.',
    };
  }
  try {
    const child = spawn(exe, [filePath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
    return { ok: true, photoshopPath: exe };
  } catch (e) {
    return {
      ok: false,
      reason: 'SPAWN_ERROR',
      error: e instanceof Error ? e.message : 'Falha ao iniciar o Adobe Photoshop.',
    };
  }
}

export class ProjectFileWatcher {
  private watcher: FSWatcher | null = null;
  private watchedPaths = new Set<string>();
  private debounceMap = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(private readonly onFileChanged: (filePath: string) => void) {}

  async setWatchedFiles(filePaths: string[]): Promise<void> {
    const nextNorm = new Set(filePaths.map((p) => path.resolve(p).toLowerCase()));
    const dirs = Array.from(new Set(filePaths.map((p) => path.dirname(path.resolve(p)))));

    // Check if directory set changed
    const currentDirs = this.watcher ? Object.keys(this.watcher.getWatched()) : [];
    const sameDirs =
      dirs.length === currentDirs.length && dirs.every((d) => currentDirs.some((cd) => cd.toLowerCase() === d.toLowerCase()));

    this.watchedPaths = nextNorm;
    if (sameDirs && this.watcher) return;

    await this.close();
    if (!dirs.length) return;

    this.watcher = chokidar.watch(dirs, {
      ignoreInitial: true,
      depth: 0,
      awaitWriteFinish: {
        stabilityThreshold: 450,
        pollInterval: 100,
      },
    });

    const handleEvent = (changedPath: string) => {
      const resolved = path.resolve(changedPath);
      const lower = resolved.toLowerCase();
      if (!this.watchedPaths.has(lower)) return;
      const prevTimer = this.debounceMap.get(lower);
      if (prevTimer) clearTimeout(prevTimer);
      this.debounceMap.set(
        lower,
        setTimeout(() => {
          this.debounceMap.delete(lower);
          this.onFileChanged(resolved);
        }, 180),
      );
    };

    this.watcher.on('change', handleEvent);
    this.watcher.on('add', handleEvent);
  }

  async close(): Promise<void> {
    for (const t of this.debounceMap.values()) clearTimeout(t);
    this.debounceMap.clear();
    if (this.watcher) {
      await this.watcher.close();
      this.watcher = null;
    }
  }
}
