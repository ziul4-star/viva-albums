import { contextBridge, ipcRenderer, webUtils } from 'electron';

const api = {
  isDesktop: true,
  getPreferences: () => ipcRenderer.invoke('prefs:get'),
  setPreferences: (patch: Record<string, unknown>) => ipcRenderer.invoke('prefs:set', patch),
  listRecentProjects: () => ipcRenderer.invoke('projects:recent'),
  removeRecentProject: (filePath: string) => ipcRenderer.invoke('projects:remove-recent', filePath),
  pickImageFiles: () => ipcRenderer.invoke('dialog:pick-images'),
  pickImageFolder: () => ipcRenderer.invoke('dialog:pick-folder'),
  scanPathsForImages: (paths: string[]) => ipcRenderer.invoke('images:scan-paths', paths),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
  importImages: (filePaths: string[]) => ipcRenderer.invoke('images:import', filePaths),
  relinkImagesFolder: (assets: unknown[]) => ipcRenderer.invoke('images:relink-folder', assets),
  watchProjectFiles: (filePaths: string[]) => ipcRenderer.invoke('images:watch', filePaths),
  saveProjectFile: (project: unknown, forceSaveAs = false) => ipcRenderer.invoke('project:save', { project, forceSaveAs }),
  openProjectFileDialog: () => ipcRenderer.invoke('project:open-dialog'),
  openProjectByPath: (filePath: string) => ipcRenderer.invoke('project:open-path', filePath),
  pickExportFolder: () => ipcRenderer.invoke('export:pick-folder'),
  exportAlbum: (payload: unknown) => ipcRenderer.invoke('export:run', payload),
  cancelExport: () => ipcRenderer.invoke('export:cancel'),
  openFolderInExplorer: (dirOrFilePath: string, revealFile = false) =>
    ipcRenderer.invoke('shell:open-path', { target: dirOrFilePath, revealFile }),
  openExternal: (url: string) => ipcRenderer.invoke('shell:open-external', url),
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  setEditorActive: (active: boolean) => ipcRenderer.invoke('app:set-editor-active', active),
  detectPhotoshop: () => ipcRenderer.invoke('photoshop:detect'),
  pickPhotoshopExe: () => ipcRenderer.invoke('photoshop:pick-exe'),
  openInPhotoshop: (filePath: string) => ipcRenderer.invoke('photoshop:open', filePath),

  onImportProgress: (cb: (data: unknown) => void) => {
    const handler = (_e: unknown, data: unknown) => cb(data);
    ipcRenderer.on('import:progress', handler);
    return () => ipcRenderer.removeListener('import:progress', handler);
  },
  onExportProgress: (cb: (data: unknown) => void) => {
    const handler = (_e: unknown, data: unknown) => cb(data);
    ipcRenderer.on('export:progress', handler);
    return () => ipcRenderer.removeListener('export:progress', handler);
  },
  onImageUpdatedFromDisk: (cb: (asset: unknown) => void) => {
    const handler = (_e: unknown, asset: unknown) => cb(asset);
    ipcRenderer.on('images:updated', handler);
    return () => ipcRenderer.removeListener('images:updated', handler);
  },
  onProjectOpenedFromOS: (cb: (project: unknown) => void) => {
    const handler = (_e: unknown, project: unknown) => cb(project);
    ipcRenderer.on('project:opened-from-os', handler);
    return () => ipcRenderer.removeListener('project:opened-from-os', handler);
  },
  onMenuCommand: (cb: (cmd: string) => void) => {
    const handler = (_e: unknown, cmd: string) => cb(cmd);
    ipcRenderer.on('menu:command', handler);
    return () => ipcRenderer.removeListener('menu:command', handler);
  },
};

contextBridge.exposeInMainWorld('vivaDesktop', api);
