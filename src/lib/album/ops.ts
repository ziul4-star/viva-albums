import type { AlbumSpec, CropMode, Frame, ID, ImageAsset, MM, Project, ProjectSettings, Spread } from './types';
import { type CanvasGeometry, clampCrop, frameAspect, geometryFor } from './geometry';
import { normalizePhotoAdjustments } from './colorAdjust';
import {
  WEIGHTS,
  flipTreeHorizontal,
  flipTreeVertical,
  generateCandidates,
  parseKey,
  resolveKey,
  serializeKey,
  type GenerateResult,
  type LayoutCandidate,
  type LayoutParams,
  type LayoutPhoto,
  type Struct,
} from './layout';

export const SCHEMA_VERSION = 2;

export function uid(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  photoSpacing: 0,
  outerMargin: 0,
  symmetricPageMargin: false,
  panoramicFullBleed: true,
  frameBorderMM: 0,
  frameBorderColor: '#ffffff',
  background: { color: '#ffffff' },
  defaultCropMode: 'face',
  maxCropLoss: 0.15,
  minFrameMM: 25,
};

export interface BorderPreset {
  id: 'none' | 'thin' | 'classic' | 'passepartout';
  label: string;
  desc: string;
  outerMargin: MM;
  photoSpacing: MM;
  symmetricPageMargin: boolean;
  panoramicFullBleed: boolean;
  frameBorderMM: MM;
}

export const BORDER_PRESETS: readonly BorderPreset[] = [
  { id: 'none', label: 'Sem Borda', desc: 'Sangria total 0 mm', outerMargin: 0, photoSpacing: 0, symmetricPageMargin: false, panoramicFullBleed: true, frameBorderMM: 0 },
  { id: 'thin', label: 'Borda Fina', desc: '3 mm · filete limpo', outerMargin: 3, photoSpacing: 3, symmetricPageMargin: false, panoramicFullBleed: true, frameBorderMM: 0 },
  { id: 'classic', label: 'Clássica', desc: '8 mm · margem por página', outerMargin: 8, photoSpacing: 4, symmetricPageMargin: true, panoramicFullBleed: true, frameBorderMM: 0 },
  { id: 'passepartout', label: 'Passe-partout', desc: '14 mm + filete 0,6 mm', outerMargin: 14, photoSpacing: 6, symmetricPageMargin: true, panoramicFullBleed: true, frameBorderMM: 0.6 },
];

export function emptySpread(): Spread {
  return { id: uid(), kind: 'spread', frames: [], layout: { candidateIndex: 0, locked: false } };
}

export function createProject(name: string, spec: AlbumSpec, now = new Date().toISOString()): Project {
  return {
    id: uid(),
    schemaVersion: SCHEMA_VERSION,
    name,
    albumSpec: spec,
    spreads: [],
    images: {},
    bins: [],
    settings: { ...DEFAULT_SETTINGS, background: { ...DEFAULT_SETTINGS.background } },
    exportOverrides: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeProject(p: Project): Project {
  const spreads = (p.spreads ?? []).map((s) => ({
    ...s,
    kind: 'spread' as const,
    frames: s.frames ?? [],
    layout: s.layout ?? { candidateIndex: 0, locked: false },
  }));
  const images: Record<ID, ImageAsset> = {};
  for (const [id, img] of Object.entries(p.images ?? {})) {
    const adjustments = normalizePhotoAdjustments(img.adjustments);
    const nextImg: ImageAsset = {
      ...img,
      previewVersion: img.previewVersion ?? 1,
      status: img.status ?? 'ok',
    };
    if (adjustments) {
      nextImg.adjustments = adjustments;
    } else {
      delete nextImg.adjustments;
    }
    images[id] = nextImg;
  }
  const rawSettings = (p.settings ?? {}) as Partial<ProjectSettings>;
  const settings: ProjectSettings = {
    ...DEFAULT_SETTINGS,
    ...rawSettings,
    symmetricPageMargin: rawSettings.symmetricPageMargin ?? DEFAULT_SETTINGS.symmetricPageMargin,
    panoramicFullBleed: rawSettings.panoramicFullBleed ?? DEFAULT_SETTINGS.panoramicFullBleed,
    frameBorderMM: rawSettings.frameBorderMM ?? DEFAULT_SETTINGS.frameBorderMM,
    frameBorderColor: rawSettings.frameBorderColor || DEFAULT_SETTINGS.frameBorderColor,
    background: { ...DEFAULT_SETTINGS.background, ...(rawSettings.background ?? {}) },
  };
  return {
    ...p,
    schemaVersion: SCHEMA_VERSION,
    bins: p.bins ?? [],
    exportOverrides: p.exportOverrides ?? [],
    settings,
    spreads,
    images,
  };
}

export function captureMs(a: ImageAsset | undefined): number {
  const t = a?.exif.captureTime ? Date.parse(a.exif.captureTime) : NaN;
  return Number.isFinite(t) ? t : a?.modifiedAtMs ?? 0;
}

export function chronoCompare(a: ImageAsset, b: ImageAsset): number {
  const d = captureMs(a) - captureMs(b);
  if (d !== 0) return d;
  if (a.fileName !== b.fileName) return a.fileName.localeCompare(b.fileName, undefined, { numeric: true });
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function nameCompare(a: ImageAsset, b: ImageAsset): number {
  const c = a.fileName.localeCompare(b.fileName, undefined, { numeric: true, sensitivity: 'base' });
  if (c !== 0) return c;
  const p = a.filePath.localeCompare(b.filePath, undefined, { numeric: true, sensitivity: 'base' });
  if (p !== 0) return p;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function spreadImageIds(spread: Spread): ID[] {
  return spread.frames.map((f) => f.imageId).filter((x): x is ID => !!x);
}

export function layoutParams(project: Project): LayoutParams {
  return {
    geometry: geometryFor(project),
    maxCropLoss: project.settings.maxCropLoss,
    minFrameMM: project.settings.minFrameMM,
    cropMode: project.settings.defaultCropMode === 'manual' ? 'face' : project.settings.defaultCropMode,
    weights: { ...WEIGHTS, ...project.settings.scoreWeights },
  };
}

export function relayoutAll(project: Project): void {
  for (const s of project.spreads) if (!s.layout.locked) layoutFresh(project, s, spreadImageIds(s));
}

export function photosFor(project: Project, imageIds: ID[]): LayoutPhoto[] {
  const assets = imageIds.map((id) => project.images[id]);
  const ranked = assets.map((a, k) => ({ a, k })).sort((x, y) => (x.a && y.a ? nameCompare(x.a, y.a) : x.k - y.k));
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
      locked: old?.locked ?? false,
    };
  });
  spread.frames = frames;
  spread.layout = { ...spread.layout, treeKey: cand.key, candidateIndex: meta.index, score: cand.score, relaxed: meta.relaxed };
}

export function candidatesFor(project: Project, spread: Spread, limit = 16): GenerateResult & { imageIds: ID[] } {
  const ids = spreadImageIds(spread);
  if (ids.length === 0) return { candidates: [], relaxed: false, imageIds: ids };
  return { ...generateCandidates(photosFor(project, ids), layoutParams(project), limit), imageIds: ids };
}

export function layoutFresh(project: Project, spread: Spread, imageIds: ID[], sortByName = true): void {
  const ids = imageIds.filter((id) => !!project.images[id]);
  if (sortByName) ids.sort((a, b) => nameCompare(project.images[a], project.images[b]));
  if (ids.length === 0) {
    spread.frames = [];
    spread.layout = { candidateIndex: 0, locked: spread.layout.locked };
    return;
  }
  const params = layoutParams(project);
  const { candidates, relaxed } = generateCandidates(photosFor(project, ids), params);
  if (candidates.length) applyCandidate(project, spread, candidates[0], ids, params.geometry, { index: 0, relaxed });
}

export function layoutWithKey(project: Project, spread: Spread, imageIds: ID[], key: string): void {
  const ids = imageIds.filter((id) => !!project.images[id]);
  if (ids.length === 0) {
    spread.frames = [];
    spread.layout = { candidateIndex: 0, locked: spread.layout.locked };
    return;
  }
  const params = layoutParams(project);
  const cand = resolveKey(key, photosFor(project, ids), params);
  if (cand) {
    applyCandidate(project, spread, cand, ids, params.geometry, { index: 0, relaxed: false });
    return;
  }
  layoutFresh(project, spread, ids, false);
}

export function reresolve(project: Project, spread: Spread): void {
  const ids = spreadImageIds(spread);
  if (ids.length === 0) {
    spread.frames = [];
    return;
  }
  const params = layoutParams(project);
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

export function reflowAll(project: Project): void {
  for (const s of project.spreads) if (!s.layout.locked) reresolve(project, s);
}

export function updateSettings(project: Project, patch: Partial<ProjectSettings>): void {
  Object.assign(project.settings, patch);
  reflowAll(project);
}

export function changeSpec(project: Project, spec: AlbumSpec): void {
  project.albumSpec = spec;
  reflowAll(project);
}

export function placeInFrame(project: Project, spread: Spread, frameId: ID, imageId: ID): void {
  const f = spread.frames.find((fr) => fr.id === frameId);
  if (!f || !project.images[imageId]) return;
  const other = spread.frames.find((fr) => fr.imageId === imageId && fr.id !== frameId);
  if (other) other.imageId = f.imageId;
  f.imageId = imageId;
  f.cropMode = project.settings.defaultCropMode === 'manual' ? 'face' : project.settings.defaultCropMode;
  reresolve(project, spread);
}

export function swapFrameImages(project: Project, spread: Spread, frameIdA: ID, frameIdB: ID): void {
  if (frameIdA === frameIdB) return;
  const fa = spread.frames.find((fr) => fr.id === frameIdA);
  const fb = spread.frames.find((fr) => fr.id === frameIdB);
  if (!fa || !fb) return;
  const tmp = fa.imageId;
  fa.imageId = fb.imageId;
  fb.imageId = tmp;
  const mode = project.settings.defaultCropMode === 'manual' ? 'face' : project.settings.defaultCropMode;
  fa.cropMode = mode;
  fb.cropMode = mode;
  reresolve(project, spread);
}

export function rotateSpreadPhotos(project: Project, spread: Spread): void {
  const ids = spreadImageIds(spread);
  if (ids.length < 2) return;
  const rotated = [...ids.slice(1), ids[0]];
  spread.frames.forEach((f, idx) => {
    if (rotated[idx]) {
      f.imageId = rotated[idx];
      f.cropMode = project.settings.defaultCropMode === 'manual' ? 'face' : project.settings.defaultCropMode;
    }
  });
  reresolve(project, spread);
}

export function flipSpreadHorizontal(project: Project, spread: Spread): void {
  if (!spread.frames.length) return;
  if (spread.layout.treeKey) {
    const parsed = parseKey(spread.layout.treeKey);
    if (parsed) {
      let nextStruct: Struct;
      if (parsed.struct.kind === 'pages') {
        nextStruct = {
          kind: 'pages',
          left: parsed.struct.right ? flipTreeHorizontal(parsed.struct.right) : null,
          right: parsed.struct.left ? flipTreeHorizontal(parsed.struct.left) : null,
        };
      } else {
        nextStruct = { kind: 'tree', tree: flipTreeHorizontal(parsed.struct.tree) };
      }
      const nextAlign = parsed.align === 'L' ? 'R' : parsed.align === 'R' ? 'L' : 'C';
      const nextKey = serializeKey(nextStruct, parsed.fill, nextAlign);
      const ids = spreadImageIds(spread);
      const cand = resolveKey(nextKey, photosFor(project, ids), layoutParams(project));
      if (cand) {
        applyCandidate(project, spread, cand, ids, geometryFor(project), {
          index: spread.layout.candidateIndex,
          relaxed: !!spread.layout.relaxed,
        });
        return;
      }
    }
  }
  for (const f of spread.frames) {
    f.rect.x = Math.max(0, Math.min(1 - f.rect.w, 1 - (f.rect.x + f.rect.w)));
  }
}

export function flipSpreadVertical(project: Project, spread: Spread): void {
  if (!spread.frames.length) return;
  if (spread.layout.treeKey) {
    const parsed = parseKey(spread.layout.treeKey);
    if (parsed) {
      const nextStruct: Struct =
        parsed.struct.kind === 'pages'
          ? {
              kind: 'pages',
              left: parsed.struct.left ? flipTreeVertical(parsed.struct.left) : null,
              right: parsed.struct.right ? flipTreeVertical(parsed.struct.right) : null,
            }
          : { kind: 'tree', tree: flipTreeVertical(parsed.struct.tree) };
      const nextKey = serializeKey(nextStruct, parsed.fill, parsed.align);
      const ids = spreadImageIds(spread);
      const cand = resolveKey(nextKey, photosFor(project, ids), layoutParams(project));
      if (cand) {
        applyCandidate(project, spread, cand, ids, geometryFor(project), {
          index: spread.layout.candidateIndex,
          relaxed: !!spread.layout.relaxed,
        });
        return;
      }
    }
  }
  for (const f of spread.frames) {
    f.rect.y = Math.max(0, Math.min(1 - f.rect.h, 1 - (f.rect.y + f.rect.h)));
  }
}

export function addImagesToSpread(project: Project, spread: Spread, imageIds: ID[]): void {
  const existing = spreadImageIds(spread);
  const merged = [...existing, ...imageIds.filter((id) => !existing.includes(id))];
  layoutFresh(project, spread, merged.slice(0, 12));
}

export function removeImageFromSpread(project: Project, spread: Spread, imageId: ID): void {
  const rest = spreadImageIds(spread).filter((id) => id !== imageId);
  layoutFresh(project, spread, rest);
}

export interface MoveImageResult {
  moved: boolean;
  targetIndex: number;
  removedEmptySource: boolean;
}

export function moveImageBetweenSpreads(
  project: Project,
  fromSpreadId: ID,
  toSpreadId: ID,
  imageId: ID,
): MoveImageResult {
  const fromIdx = project.spreads.findIndex((s) => s.id === fromSpreadId);
  const toIdx = project.spreads.findIndex((s) => s.id === toSpreadId);
  if (fromSpreadId === toSpreadId || fromIdx < 0 || toIdx < 0 || !project.images[imageId]) {
    return { moved: false, targetIndex: toIdx, removedEmptySource: false };
  }
  const fromSpread = project.spreads[fromIdx];
  const toSpread = project.spreads[toIdx];
  const fromIds = spreadImageIds(fromSpread);
  const toIds = spreadImageIds(toSpread);
  if (!fromIds.includes(imageId) || (toIds.length >= 12 && !toIds.includes(imageId))) {
    return { moved: false, targetIndex: toIdx, removedEmptySource: false };
  }

  addImagesToSpread(project, toSpread, [imageId]);
  removeImageFromSpread(project, fromSpread, imageId);

  let removedEmptySource = false;
  if (fromSpread.frames.length === 0) {
    const idxNow = project.spreads.findIndex((s) => s.id === fromSpreadId);
    if (idxNow >= 0) {
      project.spreads.splice(idxNow, 1);
      removedEmptySource = true;
    }
  }

  const targetIndex = project.spreads.findIndex((s) => s.id === toSpreadId);
  return { moved: true, targetIndex, removedEmptySource };
}

export function moveImageToNewSpreadAt(
  project: Project,
  fromSpreadId: ID,
  insertIndex: number,
  imageId: ID,
): MoveImageResult {
  const fromIdx = project.spreads.findIndex((s) => s.id === fromSpreadId);
  if (fromIdx < 0 || !project.images[imageId]) {
    return { moved: false, targetIndex: -1, removedEmptySource: false };
  }
  const fromSpread = project.spreads[fromIdx];
  if (!spreadImageIds(fromSpread).includes(imageId)) {
    return { moved: false, targetIndex: -1, removedEmptySource: false };
  }

  removeImageFromSpread(project, fromSpread, imageId);

  let removedEmptySource = false;
  let adjustedIndex = insertIndex;
  if (fromSpread.frames.length === 0) {
    project.spreads.splice(fromIdx, 1);
    removedEmptySource = true;
    if (fromIdx < adjustedIndex) {
      adjustedIndex -= 1;
    }
  }

  const clampedIndex = Math.max(0, Math.min(adjustedIndex, project.spreads.length));
  const inserted = insertSpread(project, clampedIndex, [imageId]);
  const insertedIdx = project.spreads.indexOf(inserted);
  return { moved: true, targetIndex: insertedIdx, removedEmptySource };
}

export function swapImagesAcrossSpreads(
  project: Project,
  spreadIdA: ID,
  frameIdA: ID,
  spreadIdB: ID,
  frameIdB: ID,
): boolean {
  const spreadA = project.spreads.find((s) => s.id === spreadIdA);
  const spreadB = project.spreads.find((s) => s.id === spreadIdB);
  if (!spreadA || !spreadB) return false;

  const fa = spreadA.frames.find((fr) => fr.id === frameIdA);
  const fb = spreadB.frames.find((fr) => fr.id === frameIdB);
  if (!fa || !fb) return false;

  if (spreadIdA === spreadIdB) {
    if (frameIdA === frameIdB) return false;
    swapFrameImages(project, spreadA, frameIdA, frameIdB);
    return true;
  }

  const tmp = fa.imageId;
  fa.imageId = fb.imageId;
  fb.imageId = tmp;
  const mode: CropMode = project.settings.defaultCropMode === 'manual' ? 'face' : project.settings.defaultCropMode;
  fa.cropMode = mode;
  fb.cropMode = mode;
  reresolve(project, spreadA);
  reresolve(project, spreadB);
  return true;
}

export function insertSpread(project: Project, index: number, imageIds: ID[], preferredKey?: string): Spread {
  const s = emptySpread();
  if (preferredKey) layoutWithKey(project, s, imageIds, preferredKey);
  else layoutFresh(project, s, imageIds);
  project.spreads.splice(Math.max(0, Math.min(index, project.spreads.length)), 0, s);
  return s;
}

export function removeSpread(project: Project, index: number): void {
  project.spreads.splice(index, 1);
}

export function moveSpread(project: Project, from: number, to: number): void {
  if (from === to || from < 0 || from >= project.spreads.length) return;
  const [s] = project.spreads.splice(from, 1);
  const target = to > from ? to - 1 : to;
  project.spreads.splice(Math.max(0, Math.min(target, project.spreads.length)), 0, s);
}

export function splitSpread(project: Project, index: number): boolean {
  const s = project.spreads[index];
  if (!s) return false;
  const ids = spreadImageIds(s);
  if (ids.length < 2) return false;
  const mid = Math.ceil(ids.length / 2);
  const firstIds = ids.slice(0, mid);
  const secondIds = ids.slice(mid);
  layoutFresh(project, s, firstIds);
  const s2 = emptySpread();
  layoutFresh(project, s2, secondIds);
  project.spreads.splice(index + 1, 0, s2);
  return true;
}

export function mergeSpreads(project: Project, indexA: number, indexB: number): boolean {
  const lo = Math.min(indexA, indexB);
  const hi = Math.max(indexA, indexB);
  if (lo < 0 || hi >= project.spreads.length || lo === hi) return false;
  const a = project.spreads[lo];
  const b = project.spreads[hi];
  const merged = [...spreadImageIds(a), ...spreadImageIds(b).filter((id) => !spreadImageIds(a).includes(id))];
  layoutFresh(project, a, merged.slice(0, 12));
  project.spreads.splice(hi, 1);
  return true;
}

export function computeUsage(project: Pick<Project, 'spreads'>): Map<ID, number[]> {
  const m = new Map<ID, number[]>();
  const add = (id: ID, idx: number) => {
    const arr = m.get(id);
    if (!arr) m.set(id, [idx]);
    else if (!arr.includes(idx)) arr.push(idx);
  };
  project.spreads.forEach((s, i) => s.frames.forEach((f) => f.imageId && add(f.imageId, i)));
  return m;
}

export const canvasLabel = (idx: number) => `lâmina ${idx + 1}`;

export function addImages(project: Project, assets: ImageAsset[]): { added: number; skipped: number } {
  const known = new Set(Object.values(project.images).map((a) => a.fingerprint));
  let added = 0;
  let skipped = 0;
  for (const a of [...assets].sort(nameCompare)) {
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
