// Prepress math + crop math. See §0.4 and §5.2 of docs/CONTEXTO_PROJETO.md.
import type {
  AlbumSpec,
  CanvasGeometrySnapshot,
  Crop,
  FaceRect,
  ImageSource,
  MM,
  Project,
  ProjectSettings,
  Rect,
  Spread,
} from './types';

export const MM_PER_INCH = 25.4;
export const PT_PER_MM = 72 / 25.4;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** §0.4 — ceil with epsilon so floating point noise never adds a pixel. */
export function px(mm: MM, dpi: number): number {
  return Math.ceil((mm * dpi) / MM_PER_INCH - 1e-9);
}

export interface Area {
  x: MM;
  y: MM;
  w: MM;
  h: MM;
}

export interface CanvasGeometry extends CanvasGeometrySnapshot {
  bleed: MM; // bleed (spread) or wrap (cover)
  area: Area; // usable area for automatic layouts (mm from trim origin)
  pageW: MM; // width of one page (spread) or one board (cover)
  foldSeverity: number;
  safeZoneMM: MM;
  spacing: MM;
  spineMM?: MM;
  hingeMM?: MM;
  frontX?: MM;
}

export function totalPages(p: Pick<Project, 'spreads'>): number {
  return p.spreads.length * 2;
}

/** §5.2.2 — linear interpolation; outside the table is an error (flagged, value clamped). */
export function spineMM(spec: AlbumSpec, pages: number): { mm: MM; outOfTable: boolean } {
  const t = [...spec.cover.spineTable].sort((a, b) => a[0] - b[0]);
  if (t.length === 0) return { mm: 0, outOfTable: spec.cover.type === 'photo_wrap' };
  if (pages < t[0][0]) return { mm: t[0][1], outOfTable: true };
  const last = t[t.length - 1];
  if (pages > last[0]) return { mm: last[1], outOfTable: true };
  for (let i = 0; i < t.length - 1; i++) {
    const [p0, s0] = t[i];
    const [p1, s1] = t[i + 1];
    if (pages >= p0 && pages <= p1) {
      const f = p1 === p0 ? 0 : (pages - p0) / (p1 - p0);
      return { mm: s0 + f * (s1 - s0), outOfTable: false };
    }
  }
  return { mm: last[1], outOfTable: false };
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
    bleed: spec.bleedMM,
    area: { x: m, y: m, w: trimW - 2 * m, h: trimH - 2 * m },
    foldX: 0.5,
    foldBandMM: spec.foldBandMM,
    foldSeverity: spec.binding === 'layflat' ? 0.3 : 1,
    safeZoneMM: spec.safeZoneMM,
    spacing: settings.photoSpacing,
  };
}

/** §5.2.3 — flat cover: back | hinge | spine | hinge | front. Wrap acts as bleed. */
export function coverGeometry(spec: AlbumSpec, settings: ProjectSettings, pages: number): CanvasGeometry {
  const c = spec.cover;
  const spine = spineMM(spec, pages).mm;
  const trimW = 2 * c.boardWidthMM + spine + 2 * c.hingeMM;
  const trimH = c.boardHeightMM;
  const frontX = c.boardWidthMM + 2 * c.hingeMM + spine;
  const m = settings.outerMargin;
  return {
    kind: 'cover',
    trimW,
    trimH,
    pageW: c.boardWidthMM,
    bleed: c.wrapMM,
    area: { x: frontX + m, y: m, w: c.boardWidthMM - 2 * m, h: trimH - 2 * m },
    foldX: 0.5,
    foldBandMM: spine + 2 * c.hingeMM,
    foldSeverity: 1,
    safeZoneMM: spec.safeZoneMM,
    spacing: settings.photoSpacing,
    spineMM: spine,
    hingeMM: c.hingeMM,
    frontX,
  };
}

export function geometryFor(project: Project, spread: Pick<Spread, 'kind'>): CanvasGeometry {
  return spread.kind === 'cover'
    ? coverGeometry(project.albumSpec, project.settings, totalPages(project))
    : spreadGeometry(project.albumSpec, project.settings);
}

export function geometrySnapshot(g: CanvasGeometry): CanvasGeometrySnapshot {
  return { kind: g.kind, trimW: g.trimW, trimH: g.trimH, foldX: g.foldX, foldBandMM: g.foldBandMM };
}

/** §0.4 — aspect of a normalized rect MUST go through millimetres. */
export function frameAspect(rect: Rect, g: { trimW: MM; trimH: MM }): number {
  return (rect.w * g.trimW) / Math.max(1e-9, rect.h * g.trimH);
}

export function cropLossFor(aImg: number, aFrame: number): number {
  return 1 - Math.min(aFrame / aImg, aImg / aFrame);
}

/** Visible window size (fraction of the image) for cover fit at a zoom. */
export function visibleSize(aImg: number, aFrame: number, zoom = 1): { vw: number; vh: number } {
  const z = Math.max(1, zoom);
  if (aImg > aFrame) return { vw: aFrame / aImg / z, vh: 1 / z };
  return { vw: 1 / z, vh: aImg / aFrame / z };
}

/** Invariant I4. */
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

/** Projects a face (image coords) to canvas-normalized coords through crop + rect. Visible part only. */
export function projectFace(face: FaceRect, rect: Rect, win: CropWindow): Rect | null {
  const x0 = clamp((face.x - win.x) / win.w, 0, 1);
  const y0 = clamp((face.y - win.y) / win.h, 0, 1);
  const x1 = clamp((face.x + face.w - win.x) / win.w, 0, 1);
  const y1 = clamp((face.y + face.h - win.y) / win.h, 0, 1);
  if (x1 - x0 <= 1e-9 || y1 - y0 <= 1e-9) return null;
  return { x: rect.x + x0 * rect.w, y: rect.y + y0 * rect.h, w: (x1 - x0) * rect.w, h: (y1 - y0) * rect.h };
}

/** §5.2.5 — effective DPI considering crop. */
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

/** §0.4 — frames touching the trim edge get extended by the bleed on export. */
export function bleedEdges(rect: Rect) {
  const e = 1e-6;
  return {
    left: rect.x <= e,
    top: rect.y <= e,
    right: rect.x + rect.w >= 1 - e,
    bottom: rect.y + rect.h >= 1 - e,
  };
}

export interface ExportSizes {
  dpi: number;
  spread: { mm: [number, number]; px: [number, number] };
  cover: { mm: [number, number]; px: [number, number]; spineMM: number; outOfTable: boolean } | null;
}

export function exportSizes(project: Project): ExportSizes {
  const spec = project.albumSpec;
  const dpi = spec.dpi;
  const sw = 2 * spec.page.widthMM + 2 * spec.bleedMM;
  const sh = spec.page.heightMM + 2 * spec.bleedMM;
  let cover: ExportSizes['cover'] = null;
  if (spec.cover.type === 'photo_wrap') {
    const s = spineMM(spec, totalPages(project));
    const c = spec.cover;
    const cw = 2 * c.boardWidthMM + s.mm + 2 * c.hingeMM + 2 * c.wrapMM;
    const ch = c.boardHeightMM + 2 * c.wrapMM;
    cover = { mm: [round2(cw), round2(ch)], px: [px(cw, dpi), px(ch, dpi)], spineMM: round2(s.mm), outOfTable: s.outOfTable };
  }
  return { dpi, spread: { mm: [round2(sw), round2(sh)], px: [px(sw, dpi), px(sh, dpi)] }, cover };
}

export const round2 = (v: number) => Math.round(v * 100) / 100;

/** Template tokens: {album} {index} {index:0N} {kind} {ext}. */
export function formatFileName(
  template: string,
  vars: { album: string; index: number; kind: string; ext: string },
): string {
  const t = template && template.trim() ? template : '{index:02}_{kind}.{ext}';
  return t.replace(/\{(\w+)(?::0?(\d+))?\}/g, (_m, key: string, pad?: string) => {
    if (key === 'index') return pad ? String(vars.index).padStart(Number(pad), '0') : String(vars.index);
    if (key === 'album') return vars.album;
    if (key === 'kind') return vars.kind;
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

// ---------- Media (spike) ----------

export type PreviewLevel = 0 | 1 | 2;
const LEVEL_PX: Record<PreviewLevel, number> = { 0: 256, 1: 1024, 2: 2048 };

/** §8.3 — pick a preview level from on-screen pixels. */
export function levelForPixels(screenPx: number): PreviewLevel {
  if (screenPx < 300) return 0;
  if (screenPx < 1200) return 1;
  return 2;
}

export function imageSrc(
  img: { aspect: number; fingerprint: string; source: ImageSource },
  level: PreviewLevel,
): string {
  const L = LEVEL_PX[level];
  const s = img.source;
  if (s.kind === 'pexels') {
    const base = `https://images.pexels.com/photos/${s.photoId}/pexels-photo-${s.photoId}.jpeg?auto=compress&cs=tinysrgb`;
    if (s.forceAspect) {
      const w = img.aspect >= 1 ? L : Math.round(L * img.aspect);
      const h = img.aspect >= 1 ? Math.round(L / img.aspect) : L;
      return `${base}&fit=crop&w=${w}&h=${h}`;
    }
    return img.aspect >= 1 ? `${base}&w=${L}` : `${base}&h=${L}`;
  }
  if (s.kind === 'fixture') return `/api/fixtures?seed=${s.seed}&ar=${img.aspect.toFixed(4)}`;
  return `/api/previews/${encodeURIComponent(img.fingerprint)}/${level}`;
}
