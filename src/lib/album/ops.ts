// Domain operations. They MUTATE the given objects, so call them inside Immer recipes
// (client) or on freshly built plain objects (server). No React here.
import type { AlbumSpec, CropMode, Frame, ID, ImageAsset, Project, ProjectSettings, Spread } from './types';
import { type CanvasGeometry, clampCrop, frameAspect, geometryFor } from './geometry';
import { WEIGHTS, generateCandidates, resolveKey, type GenerateResult, type LayoutCandidate, type LayoutParams, type LayoutPhoto } from './layout';

export const SCHEMA_VERSION = 1;

export function uid(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  photoSpacing: 4,
  outerMargin: 0,
  background: { color: '#ffffff' },
  defaultCropMode: 'face',
  maxCropLoss: 0.15,
  minFrameMM: 25,
};

export function emptySpread(kind: 'cover' | 'spread' = 'spread'): Spread {
  return { id: uid(), kind, frames: [], layout: { candidateIndex: 0, locked: false } };
}

export function createProject(name: string, spec: AlbumSpec, now = new Date().toISOString()): Project {
  return {
    id: uid(),
    schemaVersion: SCHEMA_VERSION,
    name,
    albumSpec: spec,
    cover: emptySpread('cover'),
    spreads: [],
    images: {},
    bins: [],
    settings: { ...DEFAULT_SETTINGS, background: { ...DEFAULT_SETTINGS.background } },
    exportOverrides: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** Light migration/normalization when loading a stored document (§8.5). */
export function normalizeProject(p: Project): Project {
  return {
    ...p,
    schemaVersion: p.schemaVersion ?? SCHEMA_VERSION,
    bins: p.bins ?? [],
    exportOverrides: p.exportOverrides ?? [],
    settings: { ...DEFAULT_SETTINGS, ...p.settings },
    cover: p.cover ?? emptySpread('cover'),
    spreads: p.spreads ?? [],
    images: p.images ?? {},
  };
}

export function captureMs(a: ImageAsset | undefined): number {
  const t = a?.exif.captureTime ? Date.parse(a.exif.captureTime) : NaN;
  return Number.isFinite(t) ? t : 0;
}

export function chronoCompare(a: ImageAsset, b: ImageAsset): number {
  const d = captureMs(a) - captureMs(b);
  if (d !== 0) return d;
  if (a.path !== b.path) return a.path < b.path ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function coverAcceptsPhotos(spec: AlbumSpec): boolean {
  return spec.cover.type === 'photo_wrap' || spec.cover.type === 'flush';
}

export function spreadImageIds(spread: Spread): ID[] {
  return spread.frames.map((f) => f.imageId).filter((x): x is ID => !!x);
}

export function layoutParams(project: Project, spread: Pick<Spread, 'kind'>): LayoutParams {
  return {
    geometry: geometryFor(project, spread),
    maxCropLoss: project.settings.maxCropLoss,
    minFrameMM: project.settings.minFrameMM,
    cropMode: project.settings.defaultCropMode === 'manual' ? 'face' : project.settings.defaultCropMode,
    weights: { ...WEIGHTS, ...project.settings.scoreWeights },
  };
}

/** Re-runs candidate generation for every unlocked spread (used after weight calibration). */
export function relayoutAll(project: Project): void {
  for (const s of project.spreads) if (!s.layout.locked) layoutFresh(project, s, spreadImageIds(s));
  if (!project.cover.layout.locked) layoutFresh(project, project.cover, spreadImageIds(project.cover));
}

/** Builds engine input. `seq` = chronological rank inside the spread (order term, §4.3). */
export function photosFor(project: Project, imageIds: ID[]): LayoutPhoto[] {
  const assets = imageIds.map((id) => project.images[id]);
  const ranked = assets.map((a, k) => ({ a, k })).sort((x, y) => (x.a && y.a ? chronoCompare(x.a, y.a) : x.k - y.k));
  const seq: number[] = new Array(assets.length).fill(0);
  ranked.forEach((r, rank) => (seq[r.k] = rank));
  return assets.map((a, k) => ({
    aspect: a ? a.aspect : 1.5,
    faces: a?.faces?.map((f) => ({ x: f.x, y: f.y, w: f.w, h: f.h, confidence: f.confidence })),
    seq: seq[k],
  }));
}

export function applyCandidate(
  project: Project,
  spread: Spread,
  cand: LayoutCandidate,
  imageIds: ID[],
  g: CanvasGeometry,
  meta: { index: number; relaxed: boolean },
): void {
  const oldByImage = new Map<ID, Frame>();
  for (const f of spread.frames) if (f.imageId) oldByImage.set(f.imageId, f);
  const defaultMode: CropMode = project.settings.defaultCropMode === 'manual' ? 'face' : project.settings.defaultCropMode;
  const frames: Frame[] = cand.frames.map((cf) => {
    const imageId = imageIds[cf.photo];
    const old = imageId ? oldByImage.get(imageId) : undefined;
    const img = imageId ? project.images[imageId] : undefined;
    let crop = { cx: cf.crop.cx, cy: cf.crop.cy, zoom: cf.crop.zoom };
    let cropMode: CropMode = defaultMode;
    if (old && old.cropMode === 'manual' && img) {
      const aOld = frameAspect(old.rect, g);
      const aNew = frameAspect(cf.rect, g);
      if (Math.abs(aOld / aNew - 1) < 0.01) {
        crop = clampCrop({ cx: old.crop.cx, cy: old.crop.cy, zoom: old.crop.zoom }, img.aspect, aNew);
        cropMode = 'manual';
      }
    }
    return {
      id: old?.id ?? uid(),
      rect: { x: cf.rect.x, y: cf.rect.y, w: cf.rect.w, h: cf.rect.h },
      imageId,
      crop,
      cropMode,
      locked: false,
    };
  });
  spread.frames = frames;
  spread.layout = { ...spread.layout, treeKey: cand.key, candidateIndex: meta.index, score: cand.score, relaxed: meta.relaxed };
}

export function candidatesFor(project: Project, spread: Spread): GenerateResult & { imageIds: ID[] } {
  const ids = spreadImageIds(spread);
  if (ids.length === 0) return { candidates: [], relaxed: false, imageIds: ids };
  return { ...generateCandidates(photosFor(project, ids), layoutParams(project, spread)), imageIds: ids };
}

/** New photo set → new candidates (n changed), best applied. Photos sorted chronologically. */
export function layoutFresh(project: Project, spread: Spread, imageIds: ID[]): void {
  const ids = imageIds.filter((id) => !!project.images[id]);
  ids.sort((a, b) => chronoCompare(project.images[a], project.images[b]));
  if (ids.length === 0 || (spread.kind === 'cover' && !coverAcceptsPhotos(project.albumSpec))) {
    spread.frames = [];
    spread.layout = { candidateIndex: 0, locked: spread.layout.locked };
    return;
  }
  const params = layoutParams(project, spread);
  const { candidates, relaxed } = generateCandidates(photosFor(project, ids), params);
  if (candidates.length) applyCandidate(project, spread, candidates[0], ids, params.geometry, { index: 0, relaxed });
}

/** Same photos (frame order), keep treeKey, re-solve with current geometry (§4.5). */
export function reresolve(project: Project, spread: Spread): void {
  const ids = spreadImageIds(spread);
  if (ids.length === 0 || (spread.kind === 'cover' && !coverAcceptsPhotos(project.albumSpec))) {
    spread.frames = [];
    return;
  }
  const params = layoutParams(project, spread);
  const photos = photosFor(project, ids);
  if (spread.layout.treeKey) {
    const c = resolveKey(spread.layout.treeKey, photos, params);
    if (c) {
      applyCandidate(project, spread, c, ids, params.geometry, { index: spread.layout.candidateIndex, relaxed: false });
      return;
    }
  }
  const { candidates, relaxed } = generateCandidates(photos, params);
  if (candidates.length) applyCandidate(project, spread, candidates[0], ids, params.geometry, { index: 0, relaxed });
}

export function reresolveCover(project: Project): void {
  if (!project.cover.layout.locked) reresolve(project, project.cover);
}

export function reflowAll(project: Project): void {
  for (const s of project.spreads) if (!s.layout.locked) reresolve(project, s);
  reresolveCover(project);
}

export function updateSettings(project: Project, patch: Partial<ProjectSettings>): void {
  Object.assign(project.settings, patch);
  reflowAll(project);
}

export function changeSpec(project: Project, spec: AlbumSpec): void {
  project.albumSpec = spec;
  reflowAll(project);
}

/** Fluxo A — drop on an occupied/empty frame: replace (or swap inside the spread), keep tree. */
export function placeInFrame(project: Project, spread: Spread, frameId: ID, imageId: ID): void {
  const f = spread.frames.find((fr) => fr.id === frameId);
  if (!f || !project.images[imageId]) return;
  const other = spread.frames.find((fr) => fr.imageId === imageId && fr.id !== frameId);
  if (other) other.imageId = f.imageId;
  f.imageId = imageId;
  f.cropMode = project.settings.defaultCropMode === 'manual' ? 'face' : project.settings.defaultCropMode;
  reresolve(project, spread);
}

export function addImagesToSpread(project: Project, spread: Spread, imageIds: ID[]): void {
  const existing = spreadImageIds(spread);
  const merged = [...existing, ...imageIds.filter((id) => !existing.includes(id))];
  layoutFresh(project, spread, merged.slice(0, 20));
}

export function removeImageFromSpread(project: Project, spread: Spread, imageId: ID): void {
  const rest = spreadImageIds(spread).filter((id) => id !== imageId);
  layoutFresh(project, spread, rest);
}

export function insertSpread(project: Project, index: number, imageIds: ID[]): Spread {
  const s = emptySpread('spread');
  layoutFresh(project, s, imageIds);
  project.spreads.splice(Math.max(0, Math.min(index, project.spreads.length)), 0, s);
  reresolveCover(project);
  return s;
}

export function removeSpread(project: Project, index: number): void {
  project.spreads.splice(index, 1);
  reresolveCover(project);
}

export function moveSpread(project: Project, from: number, to: number): void {
  if (from === to || from < 0 || from >= project.spreads.length) return;
  const [s] = project.spreads.splice(from, 1);
  const target = to > from ? to - 1 : to;
  project.spreads.splice(Math.max(0, Math.min(target, project.spreads.length)), 0, s);
}

/** Uso DERIVADO (invariante I5): imageId → indices (−1 = capa). */
export function computeUsage(project: Pick<Project, 'cover' | 'spreads'>): Map<ID, number[]> {
  const m = new Map<ID, number[]>();
  const add = (id: ID, idx: number) => {
    const arr = m.get(id);
    if (!arr) m.set(id, [idx]);
    else if (!arr.includes(idx)) arr.push(idx);
  };
  project.cover.frames.forEach((f) => f.imageId && add(f.imageId, -1));
  project.spreads.forEach((s, i) => s.frames.forEach((f) => f.imageId && add(f.imageId, i)));
  return m;
}

export const canvasLabel = (idx: number) => (idx < 0 ? 'capa' : `spread ${idx + 1}`);

export function addImages(project: Project, assets: ImageAsset[]): { added: number; skipped: number } {
  const known = new Set(Object.values(project.images).map((a) => a.fingerprint));
  let added = 0;
  let skipped = 0;
  for (const a of assets) {
    if (known.has(a.fingerprint)) {
      skipped++;
      continue;
    }
    known.add(a.fingerprint);
    project.images[a.id] = a;
    added++;
  }
  return { added, skipped };
}

/** Picks the best cover photo: rating/quality first, then the smallest crop on the front panel. */
export function autoCover(project: Project): void {
  if (!coverAcceptsPhotos(project.albumSpec) || project.cover.frames.length > 0) return;
  const g = geometryFor(project, project.cover);
  const frontAspect = g.area.w / g.area.h;
  const imgs = Object.values(project.images).filter((a) => a.status !== 'missing');
  if (!imgs.length) return;
  const rank = (a: ImageAsset) =>
    a.rating * 2 + (a.isFavorite ? 2 : 0) + (a.qualityScore ?? 0.5) * 2 - 6 * (1 - Math.min(a.aspect / frontAspect, frontAspect / a.aspect));
  const best = imgs.slice().sort((a, b) => rank(b) - rank(a) || chronoCompare(a, b))[0];
  layoutFresh(project, project.cover, [best.id]);
}
