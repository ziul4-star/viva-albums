/* Engine checks — §4.7 of docs/CONTEXTO_PROJETO.md. Run: npx tsx scripts/check-engine.ts */
import { canonicalTreeCount, generateCandidates, resolveKey, type LayoutPhoto } from '../src/lib/album/layout';
import { coverGeometry, exportSizes, px, spineMM, spreadGeometry } from '../src/lib/album/geometry';
import { DEFAULT_LAB_PROFILES } from '../src/lib/album/labs';
import { DEFAULT_SETTINGS, createProject, addImages, autoCover, emptySpread } from '../src/lib/album/ops';
import { autoBuild } from '../src/lib/album/autobuild';
import { buildFixtureDemo, buildStockDemo } from '../src/lib/album/demo';
import { buildManifest, validateProject } from '../src/lib/album/validate';
import { mulberry32 } from '../src/lib/album/fixtures';
import {
  resolveExportFrameRectMM,
  resolveExportCanvasDimensions,
  buildZipArchive,
  crc32,
  buildExportReadme,
} from '../src/lib/album/export';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

// 1. Schröder counts
const counts = [1, 2, 3, 4, 5, 6].map(canonicalTreeCount);
check('canonical tree counts = 1,2,6,22,90,394', counts.join(',') === '1,2,6,22,90,394', counts.join(','));

// 2. Prepress numbers from §5.2
const spec12 = DEFAULT_LAB_PROFILES.find((s) => s.id === 'example_flushmount_12x12')!;
check('px(615.6 mm) = 7271', px(615.6, 300) === 7271, String(px(615.6, 300)));
check('px(310.8 mm) = 3671', px(310.8, 300) === 3671, String(px(310.8, 300)));
check('px(304.8 mm) = 3600 (epsilon)', px(304.8, 300) === 3600, String(px(304.8, 300)));
check('spine(70) = 21', Math.abs(spineMM(spec12, 70).mm - 21) < 1e-9);
check('spine(30) = 11', Math.abs(spineMM(spec12, 30).mm - 11) < 1e-9);
check('spine(90) out of table', spineMM(spec12, 90).outOfTable);

// 3. Properties on random inputs
const rnd = mulberry32(42);
const settings = { ...DEFAULT_SETTINGS, photoSpacing: 4, outerMargin: 0 };
let violations = 0;
let roundTripFail = 0;
let cropFail = 0;
let total = 0;
const t0 = Date.now();
for (let trial = 0; trial < 120; trial++) {
  const n = 1 + (trial % 8);
  const margin = trial % 3 === 0 ? 10 : 0;
  const g = spreadGeometry(spec12, { ...settings, outerMargin: margin });
  const photos: LayoutPhoto[] = Array.from({ length: n }, (_, i) => ({ aspect: 0.4 + rnd() * 2.6, seq: i }));
  const params = { geometry: g, maxCropLoss: 0.15, minFrameMM: 25 };
  const { candidates, relaxed } = generateCandidates(photos, params);
  for (const c of candidates) {
    total++;
    const rectsMM = c.frames.map((f) => ({ x: f.rect.x * g.trimW, y: f.rect.y * g.trimH, w: f.rect.w * g.trimW, h: f.rect.h * g.trimH }));
    for (const r of rectsMM) {
      if (r.x < g.area.x - 1e-6 || r.y < g.area.y - 1e-6 || r.x + r.w > g.area.x + g.area.w + 1e-6 || r.y + r.h > g.area.y + g.area.h + 1e-6) violations++;
    }
    for (let i = 0; i < rectsMM.length; i++)
      for (let j = i + 1; j < rectsMM.length; j++) {
        const a = rectsMM[i];
        const b = rectsMM[j];
        const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
        const dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
        if (Math.max(dx, dy) < g.spacing - 0.01) violations++;
      }
    if (!relaxed && c.frames.some((f) => f.cropLoss > 0.15 + 1e-9)) cropFail++;
    const again = resolveKey(c.key, photos, params);
    if (!again) roundTripFail++;
    else
      for (let k = 0; k < c.frames.length; k++) {
        const r1 = c.frames[k].rect;
        const r2 = again.frames[k].rect;
        if (Math.abs(r1.x - r2.x) + Math.abs(r1.y - r2.y) + Math.abs(r1.w - r2.w) + Math.abs(r1.h - r2.h) > 1e-9) {
          roundTripFail++;
          break;
        }
      }
  }
}
check(`invariants I1–I3 on ${total} candidates`, violations === 0, `${violations} violations`);
check('cropLoss ≤ maxCropLoss (non-relaxed)', cropFail === 0, `${cropFail} failures`);
check('resolve(treeKey) reproduces layout', roundTripFail === 0, `${roundTripFail} failures`);
console.log(`      generation time for 120 trials: ${Date.now() - t0} ms`);

// Determinism + timing for n = 6
const g6 = spreadGeometry(spec12, settings);
const p6: LayoutPhoto[] = [1.5, 0.667, 1.5, 1, 0.667, 1.5].map((aspect, i) => ({ aspect, seq: i }));
const ta = Date.now();
const a = generateCandidates(p6, { geometry: g6, maxCropLoss: 0.15, minFrameMM: 25 }, 11);
const dt = Date.now() - ta;
const b = generateCandidates(p6, { geometry: g6, maxCropLoss: 0.15, minFrameMM: 25 }, 10);
check('determinism (same input → same ranking)', a.candidates.slice(0, 10).map((c) => c.key).join() === b.candidates.map((c) => c.key).join());
check(`n=6 generation < 400 ms (cold)`, dt < 400, `${dt} ms`);

// Face-aware: a centered single face must not end up inside the fold band.
const faceG = spreadGeometry(spec12, settings);
const facePhoto: LayoutPhoto[] = [{ aspect: 1.5, seq: 0, faces: [{ x: 0.47, y: 0.3, w: 0.06, h: 0.09, confidence: 0.95 }] }];
const fc = generateCandidates(facePhoto, { geometry: faceG, maxCropLoss: 0.15, minFrameMM: 25 });
check('fold term = 0 for best single-face layout', (fc.candidates[0]?.terms.fold ?? 1) < 1e-9, fc.candidates[0]?.key);

// 4. Auto Build exactness on both demo datasets
for (const [name, imgs] of [
  ['stock', buildStockDemo()],
  ['fixture', buildFixtureDemo()],
] as const) {
  const p = createProject('Demo', DEFAULT_LAB_PROFILES[1]);
  addImages(p, imgs);
  const res = autoBuild(p, { targetSpreads: 12, onlyFavorites: false, minRating: 0, density: 3.5 });
  const used = res.spreads.flatMap((s) => s.frames.map((f) => f.imageId));
  check(`autoBuild(${name}) → exactly 12 spreads`, res.spreads.length === 12, `${res.spreads.length} spreads, ${used.length} photos, moments=${res.report.moments}, heroes=${res.report.heroes}`);
  check(`autoBuild(${name}) uses each photo once`, new Set(used).size === used.length);
  p.spreads = res.spreads;
  autoCover(p);
  const issues = validateProject(p);
  console.log(`      ${name}: ${issues.filter((i) => i.severity === 'error').length} errors, ${issues.filter((i) => i.severity === 'warning').length} warnings; cover frames=${p.cover.frames.length}`);
}

// 5. Manifest example (§12 v2): 60 pages → spine 18 mm, cover 7838×3955, names from template
const pm = createProject('Silva Santos 2024', spec12);
pm.spreads = Array.from({ length: 30 }, () => emptySpread('spread'));
const man = buildManifest(pm, validateProject(pm));
const cover = man.files[0];
check('manifest cover px = [7838, 3955]', cover.px[0] === 7838 && cover.px[1] === 3955, JSON.stringify(cover.px));
check('manifest spineMM = 18', cover.spineMM === 18, String(cover.spineMM));
check('manifest names follow template', cover.name === 'Silva_Santos_2024_00_cover.jpg' && man.files[1].name === 'Silva_Santos_2024_01_spread.jpg', `${cover.name}, ${man.files[1].name}`);
check('manifest spread px = [7271, 3671]', man.files[1].px.join() === '7271,3671');
const sizes30 = exportSizes({ ...pm, spreads: pm.spreads.slice(0, 15) });
check('30 pages → cover 7756 px (v1 errata)', sizes30.cover?.px[0] === 7756, String(sizes30.cover?.px[0]));
const cg = coverGeometry(spec12, DEFAULT_SETTINGS, 60);
check('cover trim = 2·board + spine + 2·hinge', Math.abs(cg.trimW - (609.6 + 18 + 6)) < 1e-9);

// 6. Export geometry (§0.4 bleed extension), resolution modes & ZIP archive builder
const gExp = spreadGeometry(spec12, { ...DEFAULT_SETTINGS, outerMargin: 0 });
const fullBleedRect = resolveExportFrameRectMM({ x: 0, y: 0, w: 1, h: 1 }, gExp);
check(
  'full-bleed frame [0,0,1,1] extends to [0, 0, 615.6, 310.8]',
  Math.abs(fullBleedRect.xMM) < 1e-9 &&
    Math.abs(fullBleedRect.yMM) < 1e-9 &&
    Math.abs(fullBleedRect.wMM - 615.6) < 1e-9 &&
    Math.abs(fullBleedRect.hMM - 310.8) < 1e-9 &&
    Math.abs(fullBleedRect.wMM - fullBleedRect.exportWMM) < 1e-9 &&
    Math.abs(fullBleedRect.hMM - fullBleedRect.exportHMM) < 1e-9 &&
    fullBleedRect.edges.left &&
    fullBleedRect.edges.right &&
    fullBleedRect.edges.top &&
    fullBleedRect.edges.bottom,
  JSON.stringify(fullBleedRect),
);

const insetRect = resolveExportFrameRectMM({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, gExp);
check(
  'inset frame [0.1,0.1,0.8,0.8] does not extend to bleed',
  !insetRect.edges.left &&
    !insetRect.edges.right &&
    !insetRect.edges.top &&
    !insetRect.edges.bottom &&
    Math.abs(insetRect.xMM - (gExp.bleed + 0.1 * gExp.trimW)) < 1e-9 &&
    Math.abs(insetRect.wMM - 0.8 * gExp.trimW) < 1e-9,
);

const printDims = resolveExportCanvasDimensions([7271, 3671], 'print');
const hdDims = resolveExportCanvasDimensions([7271, 3671], 'hd');
check('resolveExportCanvasDimensions(print) = 7271×3671', printDims[0] === 7271 && printDims[1] === 3671, printDims.join('×'));
check('resolveExportCanvasDimensions(hd) caps max side to 2560 px', hdDims[0] === 2560 && hdDims[1] === 1292, hdDims.join('×'));

const helloBytes = new TextEncoder().encode('123456789');
check('crc32("123456789") = 0xCBF43926', crc32(helloBytes) === 0xcbf43926, `0x${crc32(helloBytes).toString(16)}`);

const zipData = buildZipArchive([
  { name: 'manifest.json', data: new TextEncoder().encode(JSON.stringify(man)) },
  { name: 'README.txt', data: new TextEncoder().encode(buildExportReadme(pm, man, 'print')) },
]);
check(
  'buildZipArchive produces valid PK\\x03\\x04 header and EOCD PK\\x05\\x06 signature',
  zipData[0] === 0x50 &&
    zipData[1] === 0x4b &&
    zipData[2] === 0x03 &&
    zipData[3] === 0x04 &&
    zipData[zipData.length - 22] === 0x50 &&
    zipData[zipData.length - 21] === 0x4b &&
    zipData[zipData.length - 20] === 0x05 &&
    zipData[zipData.length - 19] === 0x06,
  `${zipData.length} bytes`,
);

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
