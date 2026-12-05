// Auto Build — §4.1 (v2) of docs/CONTEXTO_PROJETO.md.
import type { ID, ImageAsset, Project, Spread } from './types';
import { captureMs, chronoCompare, emptySpread, layoutFresh } from './ops';

export interface AutoBuildOptions {
  targetSpreads: number;
  onlyFavorites: boolean;
  minRating: number;
  density: number; // average photos per spread
  maxPerSpread?: number;
}

export interface AutoBuildReport {
  moments: number;
  pool: number;
  selected: number;
  heroes: number;
  newSpreads: number;
  lockedKept: number;
  warnings: string[];
}

export interface AutoBuildResult {
  spreads: Spread[];
  report: AutoBuildReport;
}

const TEN_MIN = 10 * 60 * 1000;

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Step 3: gap_i > max(10 min, 3 × median of gaps in window i±5) → new moment. */
export function segmentMoments(sorted: ImageAsset[]): ImageAsset[][] {
  if (!sorted.length) return [];
  const t = sorted.map(captureMs);
  const gaps = t.slice(1).map((v, i) => Math.max(0, v - t[i]));
  const moments: ImageAsset[][] = [[sorted[0]]];
  for (let i = 0; i < gaps.length; i++) {
    const local = median(gaps.slice(Math.max(0, i - 5), Math.min(gaps.length, i + 6)));
    if (gaps[i] > Math.max(TEN_MIN, 3 * local)) moments.push([sorted[i + 1]]);
    else moments[moments.length - 1].push(sorted[i + 1]);
  }
  return moments;
}

const qualityRank = (a: ImageAsset) => (a.isFavorite ? 2 : 0) + a.rating + 2 * (a.qualityScore ?? 0.5);

/** Largest remainder with lower/upper bounds; sums exactly to `total` when Σlb ≤ total ≤ Σub. */
export function boundedAllocation(total: number, weights: number[], lb: number[], ub: number[]): number[] {
  const W = weights.reduce((a, b) => a + b, 0) || 1;
  const q = weights.map((w) => (total * w) / W);
  const alloc = q.map((v, i) => Math.min(ub[i], Math.max(lb[i], Math.floor(v))));
  let sum = alloc.reduce((a, b) => a + b, 0);
  let guard = 0;
  while (sum < total && guard++ < 100000) {
    let best = -1;
    let bv = -Infinity;
    for (let i = 0; i < q.length; i++) if (alloc[i] < ub[i] && q[i] - alloc[i] > bv) (bv = q[i] - alloc[i]), (best = i);
    if (best < 0) break;
    alloc[best]++;
    sum++;
  }
  while (sum > total && guard++ < 200000) {
    let best = -1;
    let bv = Infinity;
    for (let i = 0; i < q.length; i++) if (alloc[i] > lb[i] && q[i] - alloc[i] < bv) (bv = q[i] - alloc[i]), (best = i);
    if (best < 0) break;
    alloc[best]--;
    sum--;
  }
  return alloc;
}

export function autoBuild(project: Project, opts: AutoBuildOptions): AutoBuildResult {
  const warnings: string[] = [];
  const maxPer = Math.max(1, opts.maxPerSpread ?? 6);
  const density = Math.min(maxPer, Math.max(1, opts.density));
  const lockedIdx = project.spreads.map((s, i) => (s.layout.locked ? i : -1)).filter((i) => i >= 0);
  const locked = lockedIdx.map((i) => project.spreads[i]);
  const lockedImages = new Set(locked.flatMap((s) => s.frames.map((f) => f.imageId).filter((x): x is ID => !!x)));
  let newSpreads = Math.max(0, Math.round(opts.targetSpreads) - locked.length);

  // 1–2. Pool, chronological.
  let pool = Object.values(project.images).filter((a) => a.status !== 'missing' && !lockedImages.has(a.id));
  if (opts.onlyFavorites) pool = pool.filter((a) => a.isFavorite || a.rating >= opts.minRating);
  pool.sort(chronoCompare);
  const poolSize = pool.length;
  const base: AutoBuildReport = { moments: 0, pool: poolSize, selected: 0, heroes: 0, newSpreads: 0, lockedKept: locked.length, warnings };

  if (newSpreads === 0 || poolSize === 0) {
    if (poolSize === 0) warnings.push('Nenhuma foto disponível com os filtros atuais.');
    return { spreads: [...locked], report: base };
  }
  if (poolSize < newSpreads) {
    warnings.push(`Só ${poolSize} fotos para ${newSpreads} spreads novos: usando ${poolSize} spreads.`);
    newSpreads = poolSize;
  }

  // 3. Moments.
  let moments = segmentMoments(pool);
  const momentCount = moments.length;

  // 4. Capacity selection (v2).
  const C = Math.max(newSpreads, Math.round(newSpreads * density));
  if (poolSize > C) {
    const lb = moments.map(() => (moments.length <= C ? 1 : 0));
    const quotas = boundedAllocation(C, moments.map((m) => m.length), lb, moments.map((m) => m.length));
    moments = moments
      .map((m, i) => [...m].sort((a, b) => qualityRank(b) - qualityRank(a) || chronoCompare(a, b)).slice(0, quotas[i]).sort(chronoCompare))
      .filter((m) => m.length > 0);
  }
  const selected = moments.reduce((s, m) => s + m.length, 0);

  // 5. Heroes, capped at 25% of the new spreads.
  const heroCap = Math.floor(newSpreads * 0.25);
  const heroCandidates = moments
    .flatMap((m) => m.filter((a) => a.rating === 5 || ((a.qualityScore ?? 0) >= 0.85 && a.aspect > 1.2) || m.length <= 2))
    .sort((a, b) => qualityRank(b) - qualityRank(a) || chronoCompare(a, b));
  const heroes = new Set(heroCandidates.slice(0, heroCap).map((a) => a.id));

  // 6. Exact allocation with bounds; merge adjacent moments while Σlb > newSpreads.
  const lbOf = (m: ImageAsset[]) => Math.max(1, Math.ceil(m.length / maxPer));
  const weightOf = (m: ImageAsset[]) => m.length + 2 * m.filter((a) => heroes.has(a.id)).length;
  const groups = moments.map((m) => [...m]);
  while (groups.length > 1 && groups.reduce((s, m) => s + lbOf(m), 0) > newSpreads) {
    let bi = 0;
    let bw = Infinity;
    for (let i = 0; i < groups.length - 1; i++) {
      const w = weightOf(groups[i]) + weightOf(groups[i + 1]);
      if (w < bw) (bw = w), (bi = i);
    }
    groups.splice(bi, 2, [...groups[bi], ...groups[bi + 1]]);
  }
  const alloc = boundedAllocation(newSpreads, groups.map(weightOf), groups.map(lbOf), groups.map((m) => m.length));
  if (alloc.reduce((a, b) => a + b, 0) !== newSpreads) warnings.push('Alocação não fechou exatamente; verifique a contagem de páginas.');

  // 7. Inside each moment.
  const planned: { ids: ID[]; t: number }[] = [];
  let heroCount = 0;
  groups.forEach((m, gi) => {
    const k = alloc[gi];
    if (k <= 0) return;
    const hs = m.filter((a) => heroes.has(a.id)).sort((a, b) => qualityRank(a) - qualityRank(b));
    const rest = m.filter((a) => !heroes.has(a.id));
    const need = (u: number) => (u > 0 ? Math.max(1, Math.ceil(u / maxPer)) : 0);
    while (hs.length > 0 && hs.length + need(rest.length) > k) rest.push(hs.shift() as ImageAsset);
    rest.sort(chronoCompare);
    const kRest = k - hs.length;
    const parts: ImageAsset[][] = [];
    if (kRest > 0) {
      const size = Math.floor(rest.length / kRest);
      const extra = rest.length % kRest;
      let pos = 0;
      for (let g = 0; g < kRest; g++) {
        const len = size + (g < extra ? 1 : 0);
        parts.push(rest.slice(pos, pos + len));
        pos += len;
      }
    }
    // Boundary fix: a portrait-only group absorbs one neighbouring landscape when it fits.
    for (let g = 0; g < parts.length - 1; g++) {
      const A = parts[g];
      const B = parts[g + 1];
      if (A.length >= 2 && A.length < maxPer && A.every((a) => a.aspect < 0.9) && B.length > 1 && B[0].aspect > 1.1) {
        A.push(B.shift() as ImageAsset);
      }
    }
    hs.forEach((h) => planned.push({ ids: [h.id], t: captureMs(h) }));
    heroCount += hs.length;
    parts.filter((p) => p.length).forEach((p) => planned.push({ ids: p.map((a) => a.id), t: median(p.map(captureMs)) }));
  });
  planned.sort((a, b) => a.t - b.t);

  // 8. Layout each spread with the best candidate.
  const built: Spread[] = planned.map((p) => {
    const s = emptySpread('spread');
    layoutFresh(project, s, p.ids);
    return s;
  });

  // 9. Re-insert locked spreads at their original positions.
  const result = [...built];
  lockedIdx.forEach((orig, j) => result.splice(Math.min(orig, result.length), 0, locked[j]));

  return {
    spreads: result,
    report: { ...base, moments: momentCount, selected, heroes: heroCount, newSpreads: built.length },
  };
}
