import type {
  AppPreferences,
  ExportFormat,
  ExportProgress,
  ImageAsset,
  ImportFileResult,
  Project,
  RecentProjectEntry,
} from './album/types';
import type { Manifest } from './album/validate';

export interface DesktopBridge {
  isDesktop: boolean;
  getPreferences: () => Promise<AppPreferences>;
  setPreferences: (patch: Partial<AppPreferences>) => Promise<AppPreferences>;
  listRecentProjects: () => Promise<RecentProjectEntry[]>;
  removeRecentProject: (filePath: string) => Promise<RecentProjectEntry[]>;
  pickImageFiles: () => Promise<string[]>;
  pickImageFolder: () => Promise<string[]>;
  scanPathsForImages: (paths: string[]) => Promise<string[]>;
  getPathForFile: (file: File) => string;
  importImages: (filePaths: string[]) => Promise<ImportFileResult[]>;
  relinkImagesFolder: (assets: ImageAsset[]) => Promise<{ relinked: ImageAsset[]; remainingMissing: number }>;
  watchProjectFiles: (assetsOrPaths: (string | ImageAsset)[]) => Promise<void>;
  saveProjectFile: (project: Project, forceSaveAs?: boolean) => Promise<{ ok: boolean; filePath?: string; canceled?: boolean; error?: string }>;
  openProjectFileDialog: () => Promise<{ ok: boolean; project?: Project; canceled?: boolean; error?: string }>;
  openProjectByPath: (filePath: string) => Promise<{ ok: boolean; project?: Project; error?: string }>;
  pickExportFolder: () => Promise<string | null>;
  exportAlbum: (payload: {
    project: Project;
    outDir: string;
    format: ExportFormat;
    jpegQuality?: number;
    manifest: Manifest;
  }) => Promise<{ ok: boolean; outDir?: string; count?: number; error?: string; canceled?: boolean }>;
  cancelExport: () => Promise<void>;
  openFolderInExplorer: (dirOrFilePath: string, revealFile?: boolean) => Promise<void>;
  openExternal: (url: string) => Promise<{ ok: boolean }>;
  getAppInfo: () => Promise<{ version: string; electron: string; platform: string }>;
  setEditorActive: (active: boolean) => Promise<void>;
  detectPhotoshop: () => Promise<{ found: boolean; path: string | null }>;
  pickPhotoshopExe: () => Promise<{ ok: boolean; path: string | null }>;
  openInPhotoshop: (filePath: string) => Promise<{ ok: boolean; reason?: string; error?: string }>;
  onImportProgress: (cb: (data: { done: number; total: number; asset?: ImageAsset }) => void) => () => void;
  onExportProgress: (cb: (data: ExportProgress) => void) => () => void;
  onImageUpdatedFromDisk: (cb: (asset: ImageAsset) => void) => () => void;
  onProjectOpenedFromOS: (cb: (project: Project) => void) => () => void;
  onMenuCommand: (cb: (cmd: string) => void) => () => void;
}

declare global {
  interface Window {
    vivaDesktop?: DesktopBridge;
  }
}

export function getDesktop(): DesktopBridge {
  if (typeof window !== 'undefined' && window.vivaDesktop) {
    return window.vivaDesktop;
  }
  throw new Error('Viva Albums deve ser executado dentro do ambiente desktop Electron.');
}
