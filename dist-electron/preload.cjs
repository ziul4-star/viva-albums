"use strict";

// electron/preload.ts
var import_electron = require("electron");
var api = {
  isDesktop: true,
  getPreferences: () => import_electron.ipcRenderer.invoke("prefs:get"),
  setPreferences: (patch) => import_electron.ipcRenderer.invoke("prefs:set", patch),
  listRecentProjects: () => import_electron.ipcRenderer.invoke("projects:recent"),
  removeRecentProject: (filePath) => import_electron.ipcRenderer.invoke("projects:remove-recent", filePath),
  pickImageFiles: () => import_electron.ipcRenderer.invoke("dialog:pick-images"),
  pickImageFolder: () => import_electron.ipcRenderer.invoke("dialog:pick-folder"),
  scanPathsForImages: (paths) => import_electron.ipcRenderer.invoke("images:scan-paths", paths),
  getPathForFile: (file) => {
    try {
      return import_electron.webUtils.getPathForFile(file) || "";
    } catch {
      return "";
    }
  },
  importImages: (filePaths) => import_electron.ipcRenderer.invoke("images:import", filePaths),
  relinkImagesFolder: (assets) => import_electron.ipcRenderer.invoke("images:relink-folder", assets),
  watchProjectFiles: (filePaths) => import_electron.ipcRenderer.invoke("images:watch", filePaths),
  saveProjectFile: (project, forceSaveAs = false) => import_electron.ipcRenderer.invoke("project:save", { project, forceSaveAs }),
  openProjectFileDialog: () => import_electron.ipcRenderer.invoke("project:open-dialog"),
  openProjectByPath: (filePath) => import_electron.ipcRenderer.invoke("project:open-path", filePath),
  pickExportFolder: () => import_electron.ipcRenderer.invoke("export:pick-folder"),
  exportAlbum: (payload) => import_electron.ipcRenderer.invoke("export:run", payload),
  cancelExport: () => import_electron.ipcRenderer.invoke("export:cancel"),
  openFolderInExplorer: (dirOrFilePath, revealFile = false) => import_electron.ipcRenderer.invoke("shell:open-path", { target: dirOrFilePath, revealFile }),
  openExternal: (url) => import_electron.ipcRenderer.invoke("shell:open-external", url),
  getAppInfo: () => import_electron.ipcRenderer.invoke("app:info"),
  setEditorActive: (active) => import_electron.ipcRenderer.invoke("app:set-editor-active", active),
  detectPhotoshop: () => import_electron.ipcRenderer.invoke("photoshop:detect"),
  pickPhotoshopExe: () => import_electron.ipcRenderer.invoke("photoshop:pick-exe"),
  openInPhotoshop: (filePath) => import_electron.ipcRenderer.invoke("photoshop:open", filePath),
  onImportProgress: (cb) => {
    const handler = (_e, data) => cb(data);
    import_electron.ipcRenderer.on("import:progress", handler);
    return () => import_electron.ipcRenderer.removeListener("import:progress", handler);
  },
  onExportProgress: (cb) => {
    const handler = (_e, data) => cb(data);
    import_electron.ipcRenderer.on("export:progress", handler);
    return () => import_electron.ipcRenderer.removeListener("export:progress", handler);
  },
  onImageUpdatedFromDisk: (cb) => {
    const handler = (_e, asset) => cb(asset);
    import_electron.ipcRenderer.on("images:updated", handler);
    return () => import_electron.ipcRenderer.removeListener("images:updated", handler);
  },
  onProjectOpenedFromOS: (cb) => {
    const handler = (_e, project) => cb(project);
    import_electron.ipcRenderer.on("project:opened-from-os", handler);
    return () => import_electron.ipcRenderer.removeListener("project:opened-from-os", handler);
  },
  onMenuCommand: (cb) => {
    const handler = (_e, cmd) => cb(cmd);
    import_electron.ipcRenderer.on("menu:command", handler);
    return () => import_electron.ipcRenderer.removeListener("menu:command", handler);
  }
};
import_electron.contextBridge.exposeInMainWorld("vivaDesktop", api);
