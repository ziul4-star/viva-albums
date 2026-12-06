import type {
  AlbumSpec,
  Crop,
  FaceRect,
  ImageAsset,
  MM,
  Project,
  ProjectSettings,
  Rect,
} from './types';

export const MM_PER_INCH = 25.4;
export const PT_PER_MM = 72 / 25.4;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Exact pixel dimension rounded to nearest integer matching SmartAlbums / Photoshop @300 DPI:
 * 15x21 (425 x 152 mm) -> 5020 x 1795 px
 * 20x30 (600 x 200 mm) -> 7087 x 2362 px
 * 30x30 (600 x 280 mm) -> 7087 x 3307 px
 */
export function px(mm: MM, dpi: number): number {
  return Math.max(1, Math.round((mm * dpi) / MM_PER_INCH));
}

export interface Area {
  x: MM;
  y: MM;
  w: MM;
  h: MM;
}

export interface CanvasGeometry {
  kind: 'spread';
  trimW: MM;
  trimH: MM;
  bleed: MM;
  area: Area;
  pageW: MM;
  foldX: number;
  foldBandMM: MM;
  foldSeverity: number;
  safeZoneMM: MM;
  spacing: MM;
  outerMargin?: MM;
  symmetricPageMargin?: boolean;
  panoramicFullBleed?: boolean;
}

export function totalPages(p: Pick<Project, 'spreads'>): number {
  return p.spreads.length * 2;
}

export function spreadGeometry(spec: AlbumSpec, settings: ProjectSettings): CanvasGeometry {
  const pageW = spec.page.widthMM;
  const trimW = 2 * pageW;
  const trimH = spec.page.heightMM;
  const m = settings.outerMargin;
  return {
    kind: 'spread',
    trimW,
    trimH,
    pageW,
    bleed: 0,
    area: { x: m, y: m, w: Math.max(10, trimW - 2 * m), h: Math.max(10, trimH - 2 * m) },
    foldX: 0.5,
    foldBandMM: spec.foldBandMM,
    foldSeverity: 0.3,
    safeZoneMM: 0,
    spacing: settings.photoSpacing,
    outerMargin: settings.outerMargin,
    symmetricPageMargin: settings.symmetricPageMargin ?? false,
    panoramicFullBleed: settings.panoramicFullBleed ?? true,
  };
}

export function geometryFor(project: Pick<Project, 'albumSpec' | 'settings'>): CanvasGeometry {
  return spreadGeometry(project.albumSpec, project.settings);
}

export function frameAspect(rect: Rect, g: { trimW: MM; trimH: MM }): number {
  return (rect.w * g.trimW) / Math.max(1e-9, rect.h * g.trimH);
}

export function cropLossFor(aImg: number, aFrame: number): number {
  return 1 - Math.min(aFrame / aImg, aImg / aFrame);
}

export function visibleSize(aImg: number, aFrame: number, zoom = 1): { vw: number; vh: number } {
  const z = Math.max(1, zoom);
  if (aImg > aFrame) return { vw: aFrame / aImg / z, vh: 1 / z };
  return { vw: 1 / z, vh: aImg / aFrame / z };
}

export function clampCrop(crop: Crop, aImg: number, aFrame: number): Crop {
  const zoom = clamp(Number.isFinite(crop.zoom) ? crop.zoom : 1, 1, 8);
  const { vw, vh } = visibleSize(aImg, aFrame, zoom);
  return {
    cx: clamp(crop.cx, vw / 2, 1 - vw / 2),
    cy: clamp(crop.cy, vh / 2, 1 - vh / 2),
    zoom,
  };
}

export interface CropWindow {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function cropWindow(crop: Crop, aImg: number, aFrame: number): CropWindow {
  const c = clampCrop(crop, aImg, aFrame);
  const { vw, vh } = visibleSize(aImg, aFrame, c.zoom);
  return { x: c.cx - vw / 2, y: c.cy - vh / 2, w: vw, h: vh };
}

export function projectFace(face: FaceRect, rect: Rect, win: CropWindow): Rect | null {
  const x0 = clamp((face.x - win.x) / win.w, 0, 1);
  const y0 = clamp((face.y - win.y) / win.h, 0, 1);
  const x1 = clamp((face.x + face.w - win.x) / win.w, 0, 1);
  const y1 = clamp((face.y + face.h - win.y) / win.h, 0, 1);
  if (x1 - x0 <= 1e-9 || y1 - y0 <= 1e-9) return null;
  return { x: rect.x + x0 * rect.w, y: rect.y + y0 * rect.h, w: (x1 - x0) * rect.w, h: (y1 - y0) * rect.h };
}

export function effectiveDPI(
  img: { widthPx: number; aspect: number },
  rect: Rect,
  crop: Crop,
  g: { trimW: MM; trimH: MM },
): number {
  const aF = frameAspect(rect, g);
  const { vw } = visibleSize(img.aspect, aF, crop.zoom);
  const visiblePxW = img.widthPx * vw;
  const frameWIn = (rect.w * g.trimW) / MM_PER_INCH;
  return visiblePxW / Math.max(1e-9, frameWIn);
}

export interface ExportSizes {
  dpi: number;
  spread: { mm: [number, number]; cm: [number, number]; px: [number, number] };
}

export function exportSizes(project: Pick<Project, 'albumSpec'>): ExportSizes {
  const spec = project.albumSpec;
  const dpi = spec.dpi;
  const sw = 2 * spec.page.widthMM;
  const sh = spec.page.heightMM;
  return {
    dpi,
    spread: {
      mm: [round2(sw), round2(sh)],
      cm: [round2(sw / 10), round2(sh / 10)],
      px: [px(sw, dpi), px(sh, dpi)],
    },
  };
}

export const round2 = (v: number) => Math.round(v * 100) / 100;

export function formatFileName(
  template: string,
  vars: { album: string; index: number; ext: string },
): string {
  const t = template && template.trim() ? template : '{album}_{index:02}.{ext}';
  return t.replace(/\{(\w+)(?::0?(\d+))?\}/g, (_m, key: string, pad?: string) => {
    if (key === 'index') return pad ? String(vars.index).padStart(Number(pad), '0') : String(vars.index);
    if (key === 'album') return vars.album;
    if (key === 'ext') return vars.ext;
    return _m;
  });
}

export function slugAlbum(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'album'
  );
}

export type PreviewLevel = 0 | 1;

export function levelForPixels(screenPx: number): PreviewLevel {
  return screenPx < 360 ? 0 : 1;
}

export function imageSrc(
  img: Pick<ImageAsset, 'fingerprint' | 'previewVersion' | 'filePath'>,
  level: PreviewLevel,
): string {
  const v = img.previewVersion ?? 1;
  return `viva-media://preview/${encodeURIComponent(img.fingerprint)}/${level}?v=${v}`;
}

export function originalImageSrc(img: Pick<ImageAsset, 'filePath' | 'previewVersion'>): string {
  const v = img.previewVersion ?? 1;
  return `viva-media://file?path=${encodeURIComponent(img.filePath)}&v=${v}`;
}
