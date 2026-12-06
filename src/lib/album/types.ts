export type ISODate = string;
export type MM = number;
export type Norm = number; // 0..1
export type ID = string;

export interface Rect {
  x: Norm;
  y: Norm;
  w: Norm;
  h: Norm;
}

export type CropMode = 'center' | 'face' | 'manual';

export interface Crop {
  cx: Norm;
  cy: Norm;
  zoom: number; // >= 1; 1 = cover fit
}

export interface Frame {
  id: ID;
  rect: Rect; // relative to trim (0..1)
  imageId?: ID;
  crop: Crop;
  cropMode: CropMode;
  locked: boolean;
}

export interface SpreadLayoutState {
  treeKey?: string;
  candidateIndex: number;
  locked: boolean;
  score?: number;
  relaxed?: boolean;
}

export interface Spread {
  id: ID;
  kind: 'spread';
  frames: Frame[];
  layout: SpreadLayoutState;
  background?: { color: string };
  flagged?: boolean;
  notes?: string;
}

export interface FaceRect {
  x: Norm;
  y: Norm;
  w: Norm;
  h: Norm;
  confidence: Norm;
}

export type ColorLabel = 'red' | 'yellow' | 'green' | 'blue' | 'purple';

export interface PhotoAdjustments {
  exposure: number;    // -1.50 .. +1.50 EV (passo 0.05)
  highlights: number;  // -50 .. +50
  shadows: number;     // -50 .. +50
  contrast: number;    // -50 .. +50
  temperature: number; // -40 .. +40 (frio/azul <-> quente/âmbar)
  saturation: number;  // -100 .. +50 (-100 = P&B puro)
}

export interface ImageAsset {
  id: ID;
  filePath: string;
  fileName: string;
  fileSize: number;
  modifiedAtMs: number;
  fingerprint: string;
  previewVersion: number;
  widthPx: number;
  heightPx: number;
  aspect: number;
  exif: {
    captureTime?: ISODate;
    camera?: string;
    lens?: string;
    iso?: number;
    shutter?: string;
    aperture?: string;
  };
  rating: 0 | 1 | 2 | 3 | 4 | 5;
  colorLabel?: ColorLabel;
  isFavorite: boolean;
  faces?: FaceRect[];
  adjustments?: PhotoAdjustments;
  status: 'ok' | 'missing';
}

export interface Bin {
  id: ID;
  name: string;
  imageIds: ID[];
  isSystem: boolean;
}

export interface ScoreWeights {
  fold: number;
  crop: number;
  empty: number;
  imbalance: number;
  nearFold: number;
  variance: number;
  order: number;
}

export interface ProjectSettings {
  scoreWeights?: Partial<ScoreWeights>;
  photoSpacing: MM;
  outerMargin: MM;
  symmetricPageMargin?: boolean; // aplica outerMargin também junto à dobra em layouts por página
  panoramicFullBleed?: boolean;  // mantém lâminas panorâmicas 1-foto (0~F) sangradas [0,0,trimW,trimH]
  frameBorderMM: MM;             // espessura do filete na foto (0..5 mm)
  frameBorderColor: string;      // cor hex do filete (ex.: '#ffffff')
  background: { color: string };
  defaultCropMode: CropMode;
  maxCropLoss: Norm;
  minFrameMM: MM;
}

export type AlbumPresetId = 'preset_15x21' | 'preset_20x30' | 'preset_30x30' | 'preset_custom';
export type AutoBuildRule = 'two_per_spread' | 'alternating_1_2' | 'one_per_spread';
export type ExportFormat = 'jpeg' | 'tiff';

export interface AlbumSpec {
  id: AlbumPresetId;
  name: string;
  label: string;
  spreadWidthCM: number;
  spreadHeightCM: number;
  page: { widthMM: MM; heightMM: MM };
  bleedMM: 0;
  safeZoneMM: 0;
  dpi: 300;
  binding: 'layflat';
  foldBandMM: MM;
  startsWith: 'full_spread';
  endsWith: 'full_spread';
  includeFullSpread: true;
  autoBuildRule?: AutoBuildRule;
  export: {
    format: ExportFormat;
    jpegQuality: number;
    iccProfile: 'sRGB';
    layout: 'spread';
    fileNameTemplate: string;
  };
  specHash?: string;
}

export interface Project {
  id: ID;
  schemaVersion: number;
  name: string;
  filePath?: string;
  albumSpec: AlbumSpec;
  spreads: Spread[];
  images: Record<ID, ImageAsset>;
  bins: Bin[];
  settings: ProjectSettings;
  exportOverrides?: string[];
  createdAt: ISODate;
  updatedAt: ISODate;
}

export type Severity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  id: string;
  severity: Severity;
  code: string;
  message: string;
  overridable: boolean;
  spreadId?: ID;
  frameId?: ID;
  imageId?: ID;
  suggestedFix?: string;
}

export interface RecentProjectEntry {
  id: ID;
  name: string;
  filePath: string;
  presetName: string;
  spreadCount: number;
  imageCount: number;
  updatedAt: ISODate;
}

export interface AppPreferences {
  photoshopPath: string | null;
  lastExportDir: string | null;
  lastProjectDir: string | null;
  defaultJpegQuality?: number;
  invertTimelineWheel?: boolean;
  lastBorderStyle?: {
    outerMargin: number;
    photoSpacing: number;
    symmetricPageMargin: boolean;
    panoramicFullBleed: boolean;
    frameBorderMM: number;
    frameBorderColor: string;
    backgroundColor: string;
  };
  lastCustomSpec?: {
    name: string;
    spreadWidthCM: number;
    spreadHeightCM: number;
    autoBuildRule: AutoBuildRule;
  };
}

export interface ExportProgress {
  current: number;
  total: number;
  fileName: string;
}

export interface ImportFileResult {
  asset?: ImageAsset;
  error?: string;
  filePath: string;
}
