// Domain model — mirrors §3 of docs/CONTEXTO_PROJETO.md (v2).
// Pure types: safe to import from server and client code.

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

export type CropMode = 'center' | 'face' | 'saliency' | 'manual';

export interface Crop {
  cx: Norm; // center of the visible window, image coords
  cy: Norm;
  zoom: number; // >= 1; 1 = cover fit
}

export interface Frame {
  id: ID;
  rect: Rect; // relative to the trim of the canvas (spread or cover)
  imageId?: ID;
  crop: Crop;
  cropMode: CropMode;
  locked: boolean;
}

export interface SpreadLayoutState {
  treeKey?: string; // grammar in §4.2.7
  candidateIndex: number;
  locked: boolean;
  score?: number;
  relaxed?: boolean;
}

export interface Spread {
  id: ID;
  kind: 'cover' | 'spread';
  frames: Frame[]; // frame order == photo order referenced by treeKey
  layout: SpreadLayoutState;
  background?: { color: string };
  notes?: string;
}

export interface FaceRect {
  x: Norm;
  y: Norm;
  w: Norm;
  h: Norm;
  confidence: Norm;
}

/** Spike-only: where the preview pixels come from (the product uses the disk cache, §8.1). */
export type ImageSource =
  | { kind: 'pexels'; photoId: number; forceAspect?: boolean }
  | { kind: 'upload' }
  | { kind: 'fixture'; seed: number };

export interface ImageAsset {
  id: ID;
  path: string;
  fingerprint: string;
  fullHash?: string;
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
  colorLabel?: string;
  isFavorite: boolean;
  faces?: FaceRect[];
  qualityScore?: Norm;
  status: 'ok' | 'missing' | 'modified';
  source: ImageSource;
  credit?: string;
  moment?: string; // demo datasets only (label shown in tooltips)
}

export interface Bin {
  id: ID;
  name: string;
  imageIds: ID[];
  isSystem: boolean;
}

/** §4.3 score weights. Spike: calibratable per project to run sessions with photographers. */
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
  background: { color: string };
  defaultCropMode: CropMode;
  maxCropLoss: Norm;
  minFrameMM: MM;
}

export interface CoverSpec {
  type: 'photo_wrap' | 'flush' | 'material' | 'none';
  boardWidthMM: MM;
  boardHeightMM: MM;
  spineTable: [number, MM][];
  wrapMM: MM;
  hingeMM: MM;
  imprint?: { positions: ('spine' | 'front')[]; maxChars: number };
}

export interface LabExportFormat {
  format: 'jpeg' | 'tiff';
  jpegQuality?: number;
  iccProfile: string;
  layout: 'spread' | 'single_pages';
  fileNameTemplate: string;
  submissionUrl?: string;
}

export interface AlbumSpec {
  id: ID;
  labName: string;
  productName: string;
  region: string;
  page: { widthMM: MM; heightMM: MM };
  bleedMM: MM;
  safeZoneMM: MM;
  dpi: number;
  pages: { min: number; max: number; step: number };
  pageUnit?: 'sides' | 'spreads';
  binding: 'layflat' | 'standard';
  foldBandMM: MM;
  cover: CoverSpec;
  export: LabExportFormat;
  source: 'lab_api' | 'public_spec' | 'manual';
  labApproved: boolean;
  lastValidated?: ISODate | null;
  specHash?: string;
}

export interface Project {
  id: ID;
  schemaVersion: number;
  name: string;
  albumSpec: AlbumSpec;
  cover: Spread;
  spreads: Spread[];
  images: Record<ID, ImageAsset>;
  bins: Bin[];
  settings: ProjectSettings;
  proofingSessionId?: ID;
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

// ---------- Proofing (cloud) ----------

export type ProofStatus = 'draft' | 'in_review' | 'changes_requested' | 'approved' | 'archived';
export type SpreadProofStatus = 'pending' | 'approved' | 'changes_requested';

/** Geometry needed to render a spread snapshot without the full spec. */
export interface CanvasGeometrySnapshot {
  kind: 'spread' | 'cover';
  trimW: MM;
  trimH: MM;
  foldX: number;
  foldBandMM: MM;
}

export interface SpreadProof {
  spreadId: ID;
  label: string;
  version: number;
  contentHash: string;
  status: SpreadProofStatus;
  spread: Spread; // snapshot (no faces anywhere — §6.5)
  geometry: CanvasGeometrySnapshot;
}

export interface ProofImage {
  id: ID;
  aspect: number;
  fingerprint: string;
  source: ImageSource;
}

export interface ProofSnapshot {
  spreads: SpreadProof[];
  images: Record<ID, ProofImage>;
  background: string;
}

export interface ProofComment {
  id: ID;
  spreadId: ID;
  spreadVersion: number;
  frameId: ID | null;
  anchor: { x: Norm; y: Norm };
  authorName: string;
  role: 'client' | 'photographer';
  text: string;
  type: 'change_request' | 'question' | 'approval';
  resolved: boolean;
  stale: boolean; // derived at read time, never stored
  createdAt: ISODate;
}

export interface ProofSessionView {
  id: ID;
  albumName: string;
  status: ProofStatus;
  publishedVersion: number;
  snapshot: ProofSnapshot;
  comments: ProofComment[];
  updatedAt: ISODate;
}
