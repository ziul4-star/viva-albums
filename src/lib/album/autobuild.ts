import type { ID, ImageAsset, Project, Spread } from './types';
import { resolveKey } from './layout';
import { applyCandidate, captureMs, chronoCompare, emptySpread, layoutParams, layoutWithKey, nameCompare, photosFor } from './ops';

export type AutoBuildMode = 'preset_default' | 'two_per_spread' | 'one_per_spread';
export type AutoBuildSort = 'name' | 'date';

export interface AutoBuildOptions {
  mode?: AutoBuildMode;
  sortBy?: AutoBuildSort;
  onlyFavorites?: boolean;
  minRating?: number;
  imageIds?: ID[]; // optional explicit subset (e.g. a Bin)
}

export interface AutoBuildReport {
  mode: AutoBuildMode;
  pool: number;
  selected: number;
  panoramics: number;
  newSpreads: number;
  lockedKept: number;
  warnings: string[];
}

export interface AutoBuildResult {
  spreads: Spread[];
  report: AutoBuildReport;
}

/**
 * Picks the best 2+1 full-page layout for 3 photos in 30x30:
 * alternates preference between 2-left/1-right and 1-left/2-right,
 * choosing H (stacked) vs V (side-by-side) according to lowest crop loss + fold safety.
 */
function pickBestTrioCandidate(project: Project, trio: ImageAsset[], preferLeftTwo: boolean): { key: string } {
  const ids = trio.map((a) => a.id);
  const photos = photosFor(project, ids);
  const params = layoutParams(project);
  const primary = preferLeftTwo ? ['P[H(0,1)|2]~F', 'P[V(0,1)|2]~F'] : ['P[0|H(1,2)]~F', 'P[0|V(1,2)]~F'];
  const secondary = preferLeftTwo ? ['P[0|H(1,2)]~F', 'P[0|V(1,2)]~F'] : ['P[H(0,1)|2]~F', 'P[V(0,1)|2]~F'];

  let bestKey = primary[0];
  let bestScore = Infinity;

  for (const key of [...primary, ...secondary]) {
    const cand = resolveKey(key, photos, params);
    if (!cand) continue;
    const bonus = primary.includes(key) ? -0.15 : 0;
    if (cand.score + bonus < bestScore) {
      bestScore = cand.score + bonus;
      bestKey = key;
    }
  }
  return { key: bestKey };
}

function makePanoramicSpread(project: Project, img: ImageAsset): Spread {
  const s = emptySpread();
  layoutWithKey(project, s, [img.id], '0~F');
  return s;
}

function makeTwoPageSpread(project: Project, left: ImageAsset, right: ImageAsset): Spread {
  const s = emptySpread();
  layoutWithKey(project, s, [left.id, right.id], 'P[0|1]~F');
  return s;
}

function makeTrioSpread(project: Project, trio: ImageAsset[], preferLeftTwo: boolean): Spread {
  const s = emptySpread();
  const { key } = pickBestTrioCandidate(project, trio, preferLeftTwo);
  const ids = trio.map((a) => a.id);
  const params = layoutParams(project);
  const cand = resolveKey(key, photosFor(project, ids), params);
  if (cand) applyCandidate(project, s, cand, ids, params.geometry, { index: 0, relaxed: false });
  else layoutWithKey(project, s, ids, 'P[H(0,1)|2]~F');
  return s;
}

export function autoBuild(project: Project, opts: AutoBuildOptions = {}): AutoBuildResult {
  const warnings: string[] = [];
  const mode: AutoBuildMode = opts.mode ?? 'preset_default';
  const lockedIdx = project.spreads.map((s, i) => (s.layout.locked ? i : -1)).filter((i) => i >= 0);
  const locked = lockedIdx.map((i) => project.spreads[i]);
  const lockedImages = new Set(locked.flatMap((s) => s.frames.map((f) => f.imageId).filter((x): x is ID => !!x)));

  let pool = (opts.imageIds ? opts.imageIds.map((id) => project.images[id]).filter(Boolean) : Object.values(project.images)).filter(
    (a) => a.status !== 'missing' && !lockedImages.has(a.id),
  );
  if (opts.onlyFavorites) pool = pool.filter((a) => a.isFavorite || a.rating >= (opts.minRating ?? 1));
  else if ((opts.minRating ?? 0) > 0) pool = pool.filter((a) => a.rating >= (opts.minRating ?? 0));

  pool.sort(opts.sortBy === 'date' ? (a, b) => captureMs(a) - captureMs(b) || chronoCompare(a, b) : nameCompare);
  const poolSize = pool.length;

  if (poolSize === 0) {
    warnings.push('Nenhuma foto elegível disponível para montar as lâminas.');
    return {
      spreads: [...locked],
      report: { mode, pool: 0, selected: 0, panoramics: 0, newSpreads: 0, lockedKept: locked.length, warnings },
    };
  }

  const built: Spread[] = [];
  let panoramics = 0;

  const rule =
    project.albumSpec.autoBuildRule ??
    (project.albumSpec.id === 'preset_30x30' ? 'alternating_1_2' : 'two_per_spread');
  const ruleAsMode: AutoBuildMode =
    rule === 'one_per_spread'
      ? 'one_per_spread'
      : rule === 'alternating_1_2'
        ? 'preset_default'
        : 'two_per_spread';
  const effectiveMode: AutoBuildMode = mode === 'preset_default' ? ruleAsMode : mode;

  if (effectiveMode === 'one_per_spread') {
    for (const img of pool) {
      built.push(makePanoramicSpread(project, img));
      panoramics++;
    }
  } else if (effectiveMode === 'two_per_spread') {
    // 15x21 and 20x30: 1 photo on each page (2 photos per spread); odd leftover becomes panoramic
    let i = 0;
    while (i + 1 < pool.length) {
      built.push(makeTwoPageSpread(project, pool[i], pool[i + 1]));
      i += 2;
    }
    if (i < pool.length) {
      built.push(makePanoramicSpread(project, pool[i]));
      panoramics++;
    }
  } else {
    // 30x30 alternating cycle (no panoramic step inside the main cycle):
    // Step 0: 1 photo on each page (P[0|1]~F) — if 1 photo left -> panoramic (0~F)
    // Step 1: 2 photos on one page + 1 photo on the other — if 2 left -> P[0|1]~F; if 1 left -> panoramic (0~F)
    let i = 0;
    let step = 0;
    let trioParity = 0;
    while (i < pool.length) {
      const rem = pool.length - i;
      const phase = step % 2;
      if (phase === 0) {
        if (rem >= 2) {
          built.push(makeTwoPageSpread(project, pool[i], pool[i + 1]));
          i += 2;
        } else {
          built.push(makePanoramicSpread(project, pool[i]));
          panoramics++;
          i += 1;
        }
      } else {
        if (rem >= 3) {
          built.push(makeTrioSpread(project, [pool[i], pool[i + 1], pool[i + 2]], trioParity % 2 === 0));
          trioParity++;
          i += 3;
        } else if (rem === 2) {
          built.push(makeTwoPageSpread(project, pool[i], pool[i + 1]));
          i += 2;
        } else {
          built.push(makePanoramicSpread(project, pool[i]));
          panoramics++;
          i += 1;
        }
      }
      step++;
    }
  }

  const result = [...built];
  lockedIdx.forEach((orig, j) => result.splice(Math.min(orig, result.length), 0, locked[j]));

  return {
    spreads: result,
    report: {
      mode: effectiveMode,
      pool: poolSize,
      selected: poolSize,
      panoramics,
      newSpreads: built.length,
      lockedKept: locked.length,
      warnings,
    },
  };
}
