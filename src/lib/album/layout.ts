// Layout engine — guillotine trees + exact affine model + SmartAlbums full-spread/page presets (~F).
// Everything is computed in millimetres and normalized to the trim at the end.
import type { Crop, CropMode, FaceRect, Rect, ScoreWeights } from './types';
import {
  type Area,
  type CanvasGeometry,
  clamp,
  clampCrop,
  cropLossFor,
  cropWindow,
  projectFace,
  visibleSize,
} from './geometry';

export interface LayoutPhoto {
  aspect: number;
  faces?: FaceRect[];
  seq: number;
}

export interface LayoutParams {
  geometry: CanvasGeometry;
  maxCropLoss: number;
  minFrameMM: number;
  hero?: boolean;
  cropMode?: CropMode;
  weights?: ScoreWeights;
}

export type Tree = { t: 'L'; i: number } | { t: 'V' | 'H'; c: Tree[] };

export interface CandidateFrame {
  photo: number;
  rect: Rect;
  cropLoss: number;
  crop: Crop;
}

export interface ScoreTerms {
  crop: number;
  fold: number;
  variance: number;
  imbalance: number;
  empty: number;
  order: number;
  nearFold: number;
}

export interface LayoutCandidate {
  key: string;
  frames: CandidateFrame[];
  score: number;
  terms: ScoreTerms;
}

export interface GenerateResult {
  candidates: LayoutCandidate[];
  relaxed: boolean;
}

export type FillMode = 0 | 0.5 | 1 | 'F';

export const WEIGHTS: ScoreWeights = {
  fold: 10,
  crop: 3,
  empty: 1.5,
  imbalance: 1,
  nearFold: 1,
  variance: 0.5,
  order: 0.5,
};
const FILLS: readonly FillMode[] = ['F', 1, 0.5, 0];

// ---------------------------------------------------------------------------
// Trees: canonical n-ary guillotine trees with alternating orientation
// ---------------------------------------------------------------------------

const treeMemo = new Map<string, Tree[]>();

function canonicalTrees(lo: number, hi: number, forbid: 'V' | 'H' | null): Tree[] {
  if (hi - lo === 1) return [{ t: 'L', i: lo }];
  const memoKey = `${lo}:${hi}:${forbid ?? '-'}`;
  const hit = treeMemo.get(memoKey);
  if (hit) return hit;
  const res: Tree[] = [];
  const len = hi - lo;
  for (const T of ['V', 'H'] as const) {
    if (T === forbid) continue;
    for (let mask = 1; mask < 1 << (len - 1); mask++) {
      const parts: [number, number][] = [];
      let start = lo;
      for (let k = 0; k < len - 1; k++) {
        if (mask & (1 << k)) {
          parts.push([start, lo + k + 1]);
          start = lo + k + 1;
        }
      }
      parts.push([start, hi]);
      let combos: Tree[][] = [[]];
      for (const [a, b] of parts) {
        const opts = canonicalTrees(a, b, T);
        const next: Tree[][] = [];
        for (const c of combos) for (const o of opts) next.push([...c, o]);
        combos = next;
      }
      for (const c of combos) res.push({ t: T, c });
    }
  }
  treeMemo.set(memoKey, res);
  return res;
}

export function canonicalTreeCount(n: number): number {
  return canonicalTrees(0, n, null).length;
}

function range(a: number, b: number): number[] {
  const r: number[] = [];
  for (let i = a; i < b; i++) r.push(i);
  return r;
}

function compositionsInto(n: number, parts: number, max: number): number[][] {
  const out: number[][] = [];
  const rec = (left: number, k: number, acc: number[]) => {
    if (k === 1) {
      if (left >= 1 && left <= max) out.push([...acc, left]);
      return;
    }
    for (let v = 1; v <= Math.min(max, left - (k - 1)); v++) rec(left - v, k - 1, [...acc, v]);
  };
  rec(n, parts, []);
  return out;
}

function rowColTrees(n: number): Tree[] {
  const res: Tree[] = [];
  for (const [outer, inner] of [
    ['H', 'V'],
    ['V', 'H'],
  ] as const) {
    for (let R = 2; R <= 4; R++) {
      for (const parts of compositionsInto(n, R, 5)) {
        let pos = 0;
        const c: Tree[] = [];
        for (const k of parts) {
          if (k === 1) c.push({ t: 'L', i: pos });
          else c.push({ t: inner, c: range(pos, pos + k).map((i) => ({ t: 'L' as const, i })) });
          pos += k;
        }
        res.push({ t: outer, c });
      }
    }
  }
  if (res.length === 0) res.push(gridTree(n));
  return res;
}

function gridTree(n: number): Tree {
  const rows = Math.max(1, Math.round(Math.sqrt(n / 2.2)));
  const per = Math.ceil(n / rows);
  const c: Tree[] = [];
  for (let pos = 0; pos < n; pos += per) {
    const idx = range(pos, Math.min(n, pos + per));
    c.push(idx.length === 1 ? { t: 'L', i: idx[0] } : { t: 'V', c: idx.map((i) => ({ t: 'L' as const, i })) });
  }
  return c.length === 1 ? c[0] : { t: 'H', c };
}

function treesFor(n: number): Tree[] {
  return n <= 6 ? canonicalTrees(0, n, null) : rowColTrees(n);
}

function permutations(arr: number[]): number[][] {
  if (arr.length <= 1) return [arr.slice()];
  const out: number[][] = [];
  arr.forEach((v, i) => {
    const rest = [...arr.slice(0, i), ...arr.slice(i + 1)];
    for (const p of permutations(rest)) out.push([v, ...p]);
  });
  return out;
}

function allowedPerms(n: number): number[][] {
  const id = range(0, n);
  if (n <= 4) return permutations(id);
  if (n <= 6) {
    const res = [id];
    for (let k = 0; k < n - 1; k++) {
      const p = id.slice();
      [p[k], p[k + 1]] = [p[k + 1], p[k]];
      res.push(p);
    }
    return res;
  }
  return [id];
}

function relabel(t: Tree, map: number[]): Tree {
  return t.t === 'L' ? { t: 'L', i: map[t.i] } : { t: t.t, c: t.c.map((c) => relabel(c, map)) };
}

export function treeToString(t: Tree): string {
  return t.t === 'L' ? String(t.i) : `${t.t}(${t.c.map(treeToString).join(',')})`;
}

function leaves(t: Tree, out: number[] = []): number[] {
  if (t.t === 'L') out.push(t.i);
  else t.c.forEach((c) => leaves(c, out));
  return out;
}

export function flipTreeHorizontal(t: Tree): Tree {
  if (t.t === 'L') return t;
  const children = t.c.map(flipTreeHorizontal);
  return { t: t.t, c: t.t === 'V' ? children.reverse() : children };
}

export function flipTreeVertical(t: Tree): Tree {
  if (t.t === 'L') return t;
  const children = t.c.map(flipTreeVertical);
  return { t: t.t, c: t.t === 'H' ? children.reverse() : children };
}

// ---------------------------------------------------------------------------
// treeKey grammar
// ---------------------------------------------------------------------------

export type Align = 'C' | 'L' | 'R';
export type Struct = { kind: 'tree'; tree: Tree } | { kind: 'pages'; left: Tree | null; right: Tree | null };

export function parseKey(key: string): { struct: Struct; fill: FillMode; align: Align } | null {
  const [s, tail] = key.split('~');
  const [fillPart, alignPart] = (tail ?? '1').split('@');
  const fill: FillMode | null =
    fillPart === 'F'
      ? 'F'
      : fillPart === '0'
        ? 0
        : fillPart === '0.5'
          ? 0.5
          : fillPart === '1'
            ? 1
            : null;
  const align: Align = alignPart === 'L' ? 'L' : alignPart === 'R' ? 'R' : 'C';
  if (!s || fill === null) return null;
  let pos = 0;
  const parseTree = (): Tree | null => {
    const ch = s[pos];
    if (ch === 'V' || ch === 'H') {
      const t: 'V' | 'H' = ch === 'V' ? 'V' : 'H';
      pos++;
      if (s[pos] !== '(') return null;
      pos++;
      const c: Tree[] = [];
      for (;;) {
        const sub = parseTree();
        if (!sub) return null;
        c.push(sub);
        if (s[pos] === ',') {
          pos++;
          continue;
        }
        if (s[pos] === ')') {
          pos++;
          break;
        }
        return null;
      }
      return c.length >= 2 ? { t, c } : null;
    }
    let num = '';
    while (pos < s.length && s[pos] >= '0' && s[pos] <= '9') num += s[pos++];
    return num ? { t: 'L', i: Number(num) } : null;
  };
  if (s.startsWith('P[')) {
    pos = 2;
    let left: Tree | null = null;
    let right: Tree | null = null;
    if (s[pos] === '-') pos++;
    else if (!(left = parseTree())) return null;
    if (s[pos] !== '|') return null;
    pos++;
    if (s[pos] === '-') pos++;
    else if (!(right = parseTree())) return null;
    if (s[pos] !== ']' || pos + 1 !== s.length) return null;
    return { struct: { kind: 'pages', left, right }, fill, align: 'C' };
  }
  const tree = parseTree();
  if (!tree || pos !== s.length) return null;
  return { struct: { kind: 'tree', tree }, fill, align };
}

export function serializeKey(struct: Struct, fill: FillMode, align: Align = 'C'): string {
  const fStr = fill === 'F' ? 'F' : fill === 0 ? '0' : fill === 1 ? '1' : '0.5';
  if (struct.kind === 'pages') {
    const l = struct.left ? treeToString(struct.left) : '-';
    const r = struct.right ? treeToString(struct.right) : '-';
    return `P[${l}|${r}]~${fStr}`;
  }
  return `${treeToString(struct.tree)}~${fStr}${align === 'C' ? '' : `@${align}`}`;
}

function fillStr(f: FillMode): string {
  return f === 'F' ? 'F' : f === 0 ? '0' : f === 1 ? '1' : '0.5';
}

// ---------------------------------------------------------------------------
// Affine model + controlled fill + full-area fill (~F)
// ---------------------------------------------------------------------------

interface Aff {
  a: number;
  b: number;
}

function affine(t: Tree, asp: number[], s: number): Aff {
  if (t.t === 'L') return { a: asp[t.i], b: 0 };
  const m = t.c.length;
  if (t.t === 'V') {
    let a = 0;
    let b = 0;
    for (const c of t.c) {
      const f = affine(c, asp, s);
      a += f.a;
      b += f.b;
    }
    return { a, b: b + s * (m - 1) };
  }
  let inv = 0;
  let sb = 0;
  for (const c of t.c) {
    const f = affine(c, asp, s);
    inv += 1 / f.a;
    sb += f.b / f.a;
  }
  const a = 1 / inv;
  return { a, b: a * (sb - s * (m - 1)) };
}

interface Box {
  i: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

function solveTree(t: Tree, x: number, y: number, w: number, h: number, asp: number[], s: number, out: Box[]): boolean {
  if (t.t === 'L') {
    if (!(w > 0 && h > 0)) return false;
    out.push({ i: t.i, x, y, w, h });
    return true;
  }
  const m = t.c.length;
  const ch = t.c.map((c) => affine(c, asp, s));
  if (t.t === 'V') {
    const avail = w - s * (m - 1);
    if (!(avail > 0)) return false;
    const nat = ch.map((f) => f.a * h + f.b);
    let tot = 0;
    for (const v of nat) {
      if (!(v > 0)) return false;
      tot += v;
    }
    let cx = x;
    for (let k = 0; k < m; k++) {
      const wk = (avail * nat[k]) / tot;
      if (!solveTree(t.c[k], cx, y, wk, h, asp, s, out)) return false;
      cx += wk + s;
    }
    return true;
  }
  const avail = h - s * (m - 1);
  if (!(avail > 0)) return false;
  const nat = ch.map((f) => (w - f.b) / f.a);
  let tot = 0;
  for (const v of nat) {
    if (!(v > 0)) return false;
    tot += v;
  }
  let cy = y;
  for (let k = 0; k < m; k++) {
    const hk = (avail * nat[k]) / tot;
    if (!solveTree(t.c[k], x, cy, w, hk, asp, s, out)) return false;
    cy += hk + s;
  }
  return true;
}

function solveInArea(t: Tree, area: Area, fill: number, asp: number[], s: number, align: Align = 'C', fullArea = false): Box[] | null {
  if (area.w <= 0 || area.h <= 0) return null;
  if (fullArea) {
    const out: Box[] = [];
    if (!solveTree(t, area.x, area.y, area.w, area.h, asp, s, out)) return null;
    return out;
  }
  const { a, b } = affine(t, asp, s);
  if (!(a > 0)) return null;
  let w0: number;
  let h0: number;
  if (a * area.h + b <= area.w) {
    h0 = area.h;
    w0 = a * area.h + b;
  } else {
    w0 = area.w;
    h0 = (area.w - b) / a;
  }
  if (!(w0 > 0 && h0 > 0)) return null;
  const w = w0 + fill * (area.w - w0);
  const h = h0 + fill * (area.h - h0);
  const x = align === 'L' ? area.x : align === 'R' ? area.x + area.w - w : area.x + (area.w - w) / 2;
  const out: Box[] = [];
  if (!solveTree(t, x, area.y + (area.h - h) / 2, w, h, asp, s, out)) return null;
  return out;
}

function maxCrop(boxes: Box[], asp: number[]): number {
  let m = 0;
  for (const b of boxes) m = Math.max(m, cropLossFor(asp[b.i], b.w / b.h));
  return m;
}

function findTStar(t: Tree, area: Area, asp: number[], s: number, maxCL: number): number {
  const full = solveInArea(t, area, 1, asp, s);
  if (full && maxCrop(full, asp) <= maxCL + 1e-9) return 1;
  let lo = 0;
  let hi = 1;
  for (let it = 0; it < 8; it++) {
    const mid = (lo + hi) / 2;
    const b = solveInArea(t, area, mid, asp, s);
    if (b && maxCrop(b, asp) <= maxCL + 1e-9) lo = mid;
    else hi = mid;
  }
  return lo;
}

export function pageAreas(g: CanvasGeometry): { left: Area; right: Area } {
  const innerGapHalf =
    g.symmetricPageMargin && (g.outerMargin ?? 0) > 0 ? Math.max(g.spacing / 2, g.outerMargin ?? 0) : g.spacing / 2;
  const leftW = Math.max(10, g.pageW - innerGapHalf - g.area.x);
  const rightX = g.pageW + innerGapHalf;
  return {
    left: { x: g.area.x, y: g.area.y, w: leftW, h: g.area.h },
    right: { x: rightX, y: g.area.y, w: Math.max(10, g.area.x + g.area.w - rightX), h: g.area.h },
  };
}

// ---------------------------------------------------------------------------
// Auto crop
// ---------------------------------------------------------------------------

export function autoCrop(
  p: { aspect: number; faces?: FaceRect[] },
  aF: number,
  rect: Rect,
  g: CanvasGeometry,
  mode: CropMode,
): Crop {
  const centered = clampCrop({ cx: 0.5, cy: 0.5, zoom: 1 }, p.aspect, aF);
  const faces = (p.faces ?? []).filter((f) => f.confidence >= 0.5);
  if (mode === 'center' || faces.length === 0) return centered;
  const { vw, vh } = visibleSize(p.aspect, aF, 1);
  let x0 = Math.min(...faces.map((f) => f.x));
  let y0 = Math.min(...faces.map((f) => f.y));
  let x1 = Math.max(...faces.map((f) => f.x + f.w));
  let y1 = Math.max(...faces.map((f) => f.y + f.h));
  if (x1 - x0 > vw || y1 - y0 > vh) {
    const best = faces.reduce((a, b) => (b.confidence > a.confidence ? b : a));
    x0 = best.x;
    y0 = best.y;
    x1 = best.x + best.w;
    y1 = best.y + best.h;
  }
  const tx = (x0 + x1) / 2;
  const ty = (y0 + y1) / 2 + 0.12 * vh;
  let crop = clampCrop({ cx: tx, cy: ty, zoom: 1 }, p.aspect, aF);
  const crosses = g.kind === 'spread' && rect.x < g.foldX && rect.x + rect.w > g.foldX;
  if (crosses && vw < 0.999) {
    const band = g.foldBandMM / g.trimW;
    const f0 = g.foldX - band / 2;
    const f1 = g.foldX + band / 2;
    const lo = vw / 2;
    const hi = 1 - vw / 2;
    let bestCost = Infinity;
    let best = crop;
    for (let k = 0; k <= 12; k++) {
      const c = clampCrop({ cx: lo + ((hi - lo) * k) / 12, cy: crop.cy, zoom: 1 }, p.aspect, aF);
      const win = cropWindow(c, p.aspect, aF);
      let cost = Math.abs(c.cx - tx) / Math.max(1e-6, 1 - vw);
      for (const f of faces) {
        const r = projectFace(f, rect, win);
        if (!r) {
          cost += 2 * f.confidence;
          continue;
        }
        const ov = Math.max(0, Math.min(r.x + r.w, f1) - Math.max(r.x, f0));
        cost += (4 * f.confidence * ov) / r.w;
      }
      if (cost < bestCost - 1e-12) {
        bestCost = cost;
        best = c;
      }
    }
    crop = best;
  }
  return crop;
}

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

function aspectOf(rect: Rect, g: CanvasGeometry) {
  return (rect.w * g.trimW) / (rect.h * g.trimH);
}

export function scoreFrames(
  frames: CandidateFrame[],
  photos: LayoutPhoto[],
  g: CanvasGeometry,
  hero = false,
  W: ScoreWeights = WEIGHTS,
): { score: number; terms: ScoreTerms } {
  const n = frames.length;
  const areas = frames.map((f) => f.rect.w * f.rect.h);
  const sumA = areas.reduce((a, b) => a + b, 0);
  const crop = sumA > 0 ? frames.reduce((acc, f, k) => acc + areas[k] * f.cropLoss, 0) / sumA : 0;

  let fold = 0;
  let imbalance = 0;
  let nearFold = 0;
  if (g.kind === 'spread' && n > 0) {
    const band = g.foldBandMM / g.trimW;
    const f0 = g.foldX - band / 2;
    const f1 = g.foldX + band / 2;
    let L = 0;
    let R = 0;
    let pen = 0;
    const foldMM = g.foldX * g.trimW;
    const halfBand = g.foldBandMM / 2;
    for (const f of frames) {
      const { x, w, h } = f.rect;
      const crosses = x < g.foldX && x + w > g.foldX;
      if (crosses) {
        const p = photos[f.photo];
        if (p?.faces?.length) {
          const win = cropWindow(f.crop, p.aspect, aspectOf(f.rect, g));
          for (const face of p.faces) {
            const r = projectFace(face, f.rect, win);
            if (!r) continue;
            const inside = Math.max(0, Math.min(r.x + r.w, f1) - Math.max(r.x, f0));
            fold += (face.confidence * inside) / r.w;
          }
        }
      }
      L += Math.max(0, Math.min(x + w, g.foldX) - x) * h;
      R += Math.max(0, x + w - Math.max(x, g.foldX)) * h;
      const x0 = x * g.trimW;
      const x1 = (x + w) * g.trimW;
      if (crosses) {
        const sliver = Math.min(foldMM - x0, x1 - foldMM);
        if (sliver < halfBand) pen += 1 - sliver / halfBand;
      } else {
        const d = x1 <= foldMM + 1e-9 ? foldMM - x1 : x0 - foldMM;
        if (Math.abs(d - g.spacing / 2) > 0.75 && d < halfBand) pen += 1 - Math.max(0, d) / halfBand;
      }
    }
    fold = Math.min(2, fold) * g.foldSeverity;
    imbalance = L + R > 0 ? Math.abs(L - R) / (L + R) : 0;
    nearFold = Math.min(1, pen / n);
  }

  let variance = 0;
  if (n > 1 && !hero) {
    const mean = sumA / n;
    const sd = Math.sqrt(areas.reduce((acc, a) => acc + (a - mean) ** 2, 0) / n);
    variance = Math.min(1, sd / Math.max(1e-12, mean));
  }

  const A = g.area;
  let covered = 0;
  let gaps = 0;
  for (const f of frames) {
    const xm = f.rect.x * g.trimW;
    const ym = f.rect.y * g.trimH;
    const wm = f.rect.w * g.trimW;
    const hm = f.rect.h * g.trimH;
    covered += wm * hm;
    let touch = 0;
    if (Math.abs(xm - A.x) < 0.5) touch += hm;
    if (Math.abs(xm + wm - (A.x + A.w)) < 0.5) touch += hm;
    if (Math.abs(ym - A.y) < 0.5) touch += wm;
    if (Math.abs(ym + hm - (A.y + A.h)) < 0.5) touch += wm;
    gaps += 0.5 * g.spacing * Math.max(0, 2 * (wm + hm) - touch);
  }
  const empty = clamp(1 - (covered + gaps) / Math.max(1e-9, A.w * A.h), 0, 1);

  const sorted = frames.slice().sort((a, b) => {
    const pa = g.kind === 'spread' && a.rect.x + a.rect.w / 2 >= g.foldX ? 1 : 0;
    const pb = g.kind === 'spread' && b.rect.x + b.rect.w / 2 >= g.foldX ? 1 : 0;
    if (pa !== pb) return pa - pb;
    if (Math.abs(a.rect.y - b.rect.y) > 0.05) return a.rect.y - b.rect.y;
    return a.rect.x - b.rect.x;
  });
  const seqs = sorted.map((f) => photos[f.photo]?.seq ?? f.photo);
  let inv = 0;
  for (let i = 0; i < seqs.length; i++) for (let j = i + 1; j < seqs.length; j++) if (seqs[i] > seqs[j]) inv++;
  const order = n > 1 ? inv / ((n * (n - 1)) / 2) : 0;

  const terms: ScoreTerms = { crop, fold, variance, imbalance, empty, order, nearFold };
  return { score: weightedScore(terms, W), terms };
}

export function weightedScore(t: ScoreTerms, W: ScoreWeights = WEIGHTS): number {
  return (
    W.fold * t.fold +
    W.crop * t.crop +
    W.empty * t.empty +
    W.imbalance * t.imbalance +
    W.nearFold * t.nearFold +
    W.variance * t.variance +
    W.order * t.order
  );
}

// ---------------------------------------------------------------------------
// Candidate construction
// ---------------------------------------------------------------------------

function framesFromBoxes(
  boxes: Box[],
  photos: LayoutPhoto[],
  params: LayoutParams,
  enforce: boolean,
  maxCL: number,
): CandidateFrame[] | null {
  const g = params.geometry;
  const out: CandidateFrame[] = [];
  for (const b of boxes) {
    if (enforce && (b.w < params.minFrameMM - 1e-6 || b.h < params.minFrameMM - 1e-6)) return null;
    const p = photos[b.i];
    const aF = b.w / b.h;
    const cl = cropLossFor(p.aspect, aF);
    if (enforce && cl > maxCL + 1e-9) return null;
    const rect: Rect = { x: b.x / g.trimW, y: b.y / g.trimH, w: b.w / g.trimW, h: b.h / g.trimH };
    out.push({ photo: b.i, rect, cropLoss: cl, crop: autoCrop(p, aF, rect, g, params.cropMode ?? 'face') });
  }
  out.sort((a, b) => a.photo - b.photo);
  return out;
}

function faceFullyInFold(frames: CandidateFrame[], photos: LayoutPhoto[], g: CanvasGeometry): boolean {
  if (g.kind !== 'spread') return false;
  const band = g.foldBandMM / g.trimW;
  const f0 = g.foldX - band / 2;
  const f1 = g.foldX + band / 2;
  for (const f of frames) {
    if (!(f.rect.x < g.foldX && f.rect.x + f.rect.w > g.foldX)) continue;
    const p = photos[f.photo];
    if (!p?.faces?.length) continue;
    const win = cropWindow(f.crop, p.aspect, aspectOf(f.rect, g));
    for (const face of p.faces) {
      if (face.confidence < 0.8) continue;
      const r = projectFace(face, f.rect, win);
      if (r && r.x >= f0 - 1e-9 && r.x + r.w <= f1 + 1e-9) return true;
    }
  }
  return false;
}

interface Component {
  tree: Tree;
  area: Area;
  tStar: number;
  align?: Align;
}

function buildCandidate(
  comps: Component[],
  key: string,
  fill: FillMode,
  photos: LayoutPhoto[],
  params: LayoutParams,
  enforce: boolean,
  maxCL: number,
): LayoutCandidate | null {
  const asp = photos.map((p) => p.aspect);
  const s = params.geometry.spacing;
  const isFullArea = fill === 'F';
  const numFill = isFullArea ? 1 : fill;
  const boxes: Box[] = [];
  for (const c of comps) {
    const b = solveInArea(c.tree, c.area, numFill * c.tStar, asp, s, c.align ?? 'C', isFullArea);
    if (!b) return null;
    boxes.push(...b);
  }
  // For full-area (~F) templates, we only enforce minFrameMM (cropping to fill the spread/page is expected)
  const effectiveEnforceCrop = isFullArea ? false : enforce;
  const frames = framesFromBoxes(boxes, photos, params, effectiveEnforceCrop, maxCL);
  if (!frames) return null;
  if (isFullArea) {
    for (const b of boxes) {
      if (b.w < params.minFrameMM - 1e-6 || b.h < params.minFrameMM - 1e-6) return null;
    }
  }
  if (effectiveEnforceCrop && faceFullyInFold(frames, photos, params.geometry)) return null;
  const { score, terms } = scoreFrames(frames, photos, params.geometry, params.hero, params.weights ?? WEIGHTS);
  return { key, frames, score, terms };
}

function sameLayout(a: LayoutCandidate, b: LayoutCandidate): boolean {
  if (a.frames.length !== b.frames.length) return false;
  for (let k = 0; k < a.frames.length; k++) {
    const r1 = a.frames[k].rect;
    const r2 = b.frames[k].rect;
    if (a.frames[k].photo !== b.frames[k].photo) return false;
    if (Math.abs(r1.x - r2.x) > 0.01 || Math.abs(r1.y - r2.y) > 0.01) return false;
    if (Math.abs(r1.w - r2.w) > 0.01 || Math.abs(r1.h - r2.h) > 0.01) return false;
  }
  return true;
}

function enumerate(photos: LayoutPhoto[], params: LayoutParams, maxCL: number, enforce: boolean): LayoutCandidate[] {
  const n = photos.length;
  const g = params.geometry;
  const s = g.spacing;
  const asp = photos.map((p) => p.aspect);
  const out: LayoutCandidate[] = [];
  const push = (c: LayoutCandidate | null) => {
    if (c) out.push(c);
  };

  // Strategy A+B: whole-spread trees
  const trees = treesFor(n);
  const perms = allowedPerms(n);
  for (const base of trees) {
    for (const perm of perms) {
      const tree = relabel(base, perm);
      const tStar = findTStar(tree, g.area, asp, s, maxCL);
      const str = treeToString(tree);
      const fills: FillMode[] = tStar < 1e-3 ? ['F', 0] : [...FILLS];
      const aligns: Align[] = n <= 3 ? ['C', 'L', 'R'] : ['C'];
      for (const f of fills) {
        const useAligns = f === 'F' ? (['C'] as Align[]) : aligns;
        const area =
          f === 'F' && n === 1 && tree.t === 'L' && g.panoramicFullBleed !== false
            ? { x: 0, y: 0, w: g.trimW, h: g.trimH }
            : g.area;
        for (const al of useAligns) {
          push(
            buildCandidate(
              [{ tree, area, tStar, align: al }],
              `${str}~${fillStr(f)}${al === 'C' ? '' : `@${al}`}`,
              f,
              photos,
              params,
              enforce,
              maxCL,
            ),
          );
        }
      }
    }
  }

  // Strategy C: page split (left | right)
  const { left, right } = pageAreas(g);
  if (left.w > params.minFrameMM && right.w > params.minFrameMM) {
    if (n === 1) {
      const tree: Tree = { t: 'L', i: 0 };
      const tl = findTStar(tree, left, asp, s, maxCL);
      const tr = findTStar(tree, right, asp, s, maxCL);
      for (const f of FILLS) {
        push(buildCandidate([{ tree, area: left, tStar: tl }], `P[0|-]~${fillStr(f)}`, f, photos, params, enforce, maxCL));
        push(buildCandidate([{ tree, area: right, tStar: tr }], `P[-|0]~${fillStr(f)}`, f, photos, params, enforce, maxCL));
      }
    } else {
      const ks = n >= 7 ? range(Math.max(1, Math.floor(n / 2) - 1), Math.min(n - 1, Math.ceil(n / 2) + 1) + 1) : range(1, n);
      for (const k of ks) {
        const leftOpts = sideOptions(range(0, k), left, photos, params, maxCL);
        const rightOpts = sideOptions(range(k, n), right, photos, params, maxCL);
        for (const lo of leftOpts) {
          for (const ro of rightOpts) {
            const keyBase = `P[${treeToString(lo.tree)}|${treeToString(ro.tree)}]`;
            for (const f of FILLS) {
              push(
                buildCandidate(
                  [
                    { tree: lo.tree, area: left, tStar: lo.tStar },
                    { tree: ro.tree, area: right, tStar: ro.tStar },
                  ],
                  `${keyBase}~${fillStr(f)}`,
                  f,
                  photos,
                  params,
                  enforce,
                  maxCL,
                ),
              );
            }
          }
        }
      }

      // Explicit SmartAlbums page-split swap for n = 2 (P[1|0]~F) & 2+1 full-page templates for n = 3
      if (n === 2) {
        const t0: Tree = { t: 'L', i: 0 };
        const t1: Tree = { t: 'L', i: 1 };
        push(
          buildCandidate(
            [
              { tree: t1, area: left, tStar: 1 },
              { tree: t0, area: right, tStar: 1 },
            ],
            'P[1|0]~F',
            'F',
            photos,
            params,
            enforce,
            maxCL,
          ),
        );
      } else if (n === 3) {
        const keys3 = ['P[H(0,1)|2]~F', 'P[V(0,1)|2]~F', 'P[0|H(1,2)]~F', 'P[0|V(1,2)]~F', 'P[H(1,2)|0]~F', 'P[2|H(0,1)]~F'];
        for (const k3 of keys3) {
          const cand = resolveKey(k3, photos, params);
          push(cand);
        }
      }
    }
  }
  return out;
}

function sideOptions(indices: number[], area: Area, photos: LayoutPhoto[], params: LayoutParams, maxCL: number): Component[] {
  const m = indices.length;
  const asp = photos.map((p) => p.aspect);
  const s = params.geometry.spacing;
  const perms = m <= 3 ? permutations(range(0, m)) : [range(0, m)];
  const scored: { c: Component; local: number }[] = [];
  for (const base of treesFor(m)) {
    for (const perm of perms) {
      const tree = relabel(base, perm.map((p) => indices[p]));
      const tStar = findTStar(tree, area, asp, s, maxCL);
      const boxes = solveInArea(tree, area, tStar, asp, s);
      if (!boxes) continue;
      if (boxes.some((b) => b.w < params.minFrameMM || b.h < params.minFrameMM)) continue;
      let cov = 0;
      let cl = 0;
      for (const b of boxes) {
        cov += b.w * b.h;
        cl += b.w * b.h * cropLossFor(asp[b.i], b.w / b.h);
      }
      const W = params.weights ?? WEIGHTS;
      const local = W.crop * (cl / cov) + W.empty * (1 - cov / (area.w * area.h));
      scored.push({ c: { tree, area, tStar }, local });
    }
  }
  scored.sort((a, b) => a.local - b.local);
  return scored.slice(0, 4).map((x) => x.c);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

const cache = new Map<string, GenerateResult>();
const CACHE_MAX = 128;

function signature(photos: LayoutPhoto[], params: LayoutParams, limit: number): string {
  const g = params.geometry;
  const geo = [
    g.kind,
    g.trimW,
    g.trimH,
    g.area.x,
    g.area.y,
    g.area.w,
    g.area.h,
    g.pageW,
    g.spacing,
    g.foldBandMM,
    g.foldSeverity,
    g.outerMargin ?? 0,
    g.symmetricPageMargin ? 1 : 0,
    g.panoramicFullBleed !== false ? 1 : 0,
  ]
    .map((v) => (typeof v === 'number' ? v.toFixed(3) : v))
    .join(',');
  const ph = photos
    .map(
      (p) =>
        `${p.aspect.toFixed(4)}:${p.seq}:${(p.faces ?? [])
          .map((f) => `${f.x.toFixed(3)},${f.y.toFixed(3)},${f.w.toFixed(3)},${f.h.toFixed(3)},${f.confidence.toFixed(2)}`)
          .join('/')}`,
    )
    .join(';');
  const w = params.weights ?? WEIGHTS;
  const ws = [w.fold, w.crop, w.empty, w.imbalance, w.nearFold, w.variance, w.order].join(',');
  return `${geo}|${params.maxCropLoss}|${params.minFrameMM}|${params.hero ? 1 : 0}|${params.cropMode ?? 'face'}|${limit}|${ws}|${ph}`;
}

export function generateCandidates(photos: LayoutPhoto[], params: LayoutParams, limit = 16): GenerateResult {
  if (photos.length === 0) return { candidates: [], relaxed: false };
  const sig = signature(photos, params, limit);
  const hit = cache.get(sig);
  if (hit) {
    cache.delete(sig);
    cache.set(sig, hit);
    return hit;
  }
  let relaxed = false;
  let all = enumerate(photos, params, params.maxCropLoss, true);
  if (all.length === 0) {
    relaxed = true;
    all = enumerate(photos, params, Math.max(0.5, params.maxCropLoss), true);
  }
  if (all.length === 0) {
    const tree = gridTree(photos.length);
    const area =
      photos.length === 1 && tree.t === 'L' && params.geometry.panoramicFullBleed !== false
        ? { x: 0, y: 0, w: params.geometry.trimW, h: params.geometry.trimH }
        : params.geometry.area;
    const c = buildCandidate(
      [{ tree, area, tStar: 1 }],
      `${treeToString(tree)}~F`,
      'F',
      photos,
      params,
      false,
      1,
    );
    all = c ? [c] : [];
  }
  all.sort((a, b) => a.score - b.score || (a.key < b.key ? -1 : 1));
  const kept: LayoutCandidate[] = [];
  for (const c of all) {
    if (kept.some((k) => sameLayout(k, c))) continue;
    kept.push(c);
    if (kept.length >= limit) break;
  }
  const res = { candidates: kept, relaxed };
  cache.set(sig, res);
  if (cache.size > CACHE_MAX) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  return res;
}

export function resolveKey(key: string, photos: LayoutPhoto[], params: LayoutParams): LayoutCandidate | null {
  const parsed = parseKey(key);
  if (!parsed) return null;
  const n = photos.length;
  const g = params.geometry;
  const asp = photos.map((p) => p.aspect);
  const s = g.spacing;
  const { struct, fill, align } = parsed;
  const trees = struct.kind === 'tree' ? [struct.tree] : [struct.left, struct.right].filter((t): t is Tree => !!t);
  const ids = trees.flatMap((t) => leaves(t)).sort((a, b) => a - b);
  if (ids.length !== n || ids.some((v, k) => v !== k)) return null;
  const maxCL = params.maxCropLoss;
  if (struct.kind === 'tree') {
    const useFullBleed = fill === 'F' && n === 1 && struct.tree.t === 'L' && g.panoramicFullBleed !== false;
    const area = useFullBleed ? { x: 0, y: 0, w: g.trimW, h: g.trimH } : g.area;
    const tStar = fill === 'F' ? 1 : findTStar(struct.tree, area, asp, s, maxCL);
    return buildCandidate([{ tree: struct.tree, area, tStar, align }], key, fill, photos, params, true, maxCL);
  }
  const { left, right } = pageAreas(g);
  const comps: Component[] = [];
  if (struct.left) comps.push({ tree: struct.left, area: left, tStar: fill === 'F' ? 1 : findTStar(struct.left, left, asp, s, maxCL) });
  if (struct.right) comps.push({ tree: struct.right, area: right, tStar: fill === 'F' ? 1 : findTStar(struct.right, right, asp, s, maxCL) });
  return buildCandidate(comps, key, fill, photos, params, true, maxCL);
}

export function describeKey(key: string): string {
  const parsed = parseKey(key);
  if (!parsed) return key;
  const fill =
    parsed.fill === 'F'
      ? 'página cheia'
      : parsed.fill === 0
        ? 'encaixe exato'
        : parsed.fill === 1
          ? 'preenchido'
          : 'equilibrado';
  if (parsed.struct.kind === 'pages') return `Por página · ${fill}`;
  const t = parsed.struct.tree;
  const shape = t.t === 'L' ? 'Panorâmica' : t.t === 'V' ? 'Colunas' : 'Linhas';
  const al = parsed.align === 'L' ? ' · à esquerda' : parsed.align === 'R' ? ' · à direita' : '';
  return `${shape} · ${fill}${al}`;
}
