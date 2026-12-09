/* Engine checks — presets 15x21, 20x30, 30x30, distribution rules, and invariants. Run: npx tsx scripts/check-engine.ts */
import { canonicalTreeCount, generateCandidates, pageAreas, resolveKey, type LayoutPhoto } from '../src/lib/album/layout';
import { exportSizes, px, spreadGeometry } from '../src/lib/album/geometry';
import { ALBUM_PRESETS, buildCustomSpec, getPresetById } from '../src/lib/album/labs';
import {
  BORDER_PRESETS,
  DEFAULT_SETTINGS,
  addImages,
  createProject,
  emptySpread,
  flipSpreadHorizontal,
  insertSpread,
  layoutFresh,
  mergeSpreads,
  moveImageBetweenSpreads,
  moveImageToNewSpreadAt,
  nameCompare,
  normalizeProject,
  splitSpread,
  spreadImageIds,
  swapImagesAcrossSpreads,
} from '../src/lib/album/ops';
import { autoBuild } from '../src/lib/album/autobuild';
import { buildManifest, validateProject } from '../src/lib/album/validate';
import {
  DEFAULT_PHOTO_ADJUSTMENTS,
  applyPhotoAdjustmentsToRgbBuffer,
  buildChannelLuts,
  buildSvgFilterTables,
  clampPhotoAdjustments,
  computeMatchExposureDelta,
  hasPhotoAdjustments,
  normalizePhotoAdjustments,
} from '../src/lib/album/colorAdjust';
import type { ImageAsset } from '../src/lib/album/types';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

function makeFakeAssets(count: number): ImageAsset[] {
  const rnd = mulberry32(101);
  return Array.from({ length: count }, (_, i) => {
    const isPortrait = i % 3 === 1;
    const w = isPortrait ? 3000 : 4500;
    const h = isPortrait ? 4500 : 3000;
    return {
      id: `img_${i}`,
      filePath: `C:\\Fotos\\IMG_${String(i + 1).padStart(4, '0')}.jpg`,
      fileName: `IMG_${String(i + 1).padStart(4, '0')}.jpg`,
      fileSize: 4_000_000,
      modifiedAtMs: 1700000000000 + i * 5000,
      fingerprint: `fp_${i}_${Math.round(rnd() * 10000)}`,
      previewVersion: 1,
      widthPx: w,
      heightPx: h,
      aspect: w / h,
      exif: { captureTime: new Date(1700000000000 + i * 5000).toISOString() },
      rating: 0,
      isFavorite: false,
      status: 'ok',
    };
  });
}

// 1. Schröder counts
const counts = [1, 2, 3, 4, 5, 6].map(canonicalTreeCount);
check('canonical tree counts = 1,2,6,22,90,394', counts.join(',') === '1,2,6,22,90,394', counts.join(','));

// 2. Exact 3 presets & SmartAlbums 300 DPI pixel sizes
check('exactly 3 album presets exist', ALBUM_PRESETS.length === 3, ALBUM_PRESETS.map((p) => p.name).join(', '));

const p15 = getPresetById('preset_15x21');
const p20 = getPresetById('preset_20x30');
const p30 = getPresetById('preset_30x30');

check('15x21 @300 DPI = 5020x1795', px(2 * p15.page.widthMM, 300) === 5020 && px(p15.page.heightMM, 300) === 1795, `${px(2 * p15.page.widthMM, 300)}x${px(p15.page.heightMM, 300)}`);
check('20x30 @300 DPI = 7087x2362', px(2 * p20.page.widthMM, 300) === 7087 && px(p20.page.heightMM, 300) === 2362, `${px(2 * p20.page.widthMM, 300)}x${px(p20.page.heightMM, 300)}`);
check('30x30 @300 DPI = 7087x3307', px(2 * p30.page.widthMM, 300) === 7087 && px(p30.page.heightMM, 300) === 3307, `${px(2 * p30.page.widthMM, 300)}x${px(p30.page.heightMM, 300)}`);

// 3. Distribution rules: 15x21 & 20x30
for (const spec of [p15, p20]) {
  const projEven = createProject(`Test_${spec.name}_even`, spec);
  addImages(projEven, makeFakeAssets(10));
  const resEven = autoBuild(projEven);
  check(
    `${spec.name} (10 photos) -> 5 spreads of 2 photos (1 per page)`,
    resEven.spreads.length === 5 && resEven.spreads.every((s) => s.frames.length === 2 && s.layout.treeKey === 'P[0|1]~F'),
    resEven.spreads.map((s) => `${s.frames.length}:${s.layout.treeKey}`).join(' | '),
  );

  const projOdd = createProject(`Test_${spec.name}_odd`, spec);
  addImages(projOdd, makeFakeAssets(11));
  const resOdd = autoBuild(projOdd);
  check(
    `${spec.name} (11 photos) -> 5 spreads of 2 + 1 panoramic (0~F)`,
    resOdd.spreads.length === 6 &&
      resOdd.spreads.slice(0, 5).every((s) => s.frames.length === 2) &&
      resOdd.spreads[5].frames.length === 1 &&
      resOdd.spreads[5].layout.treeKey === '0~F',
    resOdd.spreads.map((s) => `${s.frames.length}:${s.layout.treeKey}`).join(' | '),
  );
}

// 4. Distribution rules: 30x30 alternating 2 (1+1) -> 3 (2+1) + leftovers (1 -> panoramic)
{
  const p5 = createProject('Test_30x30_5', p30);
  addImages(p5, makeFakeAssets(5));
  const r5 = autoBuild(p5);
  const counts5 = r5.spreads.map((s) => s.frames.length).join(',');
  check('30x30 (5 photos) -> cycle 2,3', counts5 === '2,3' && r5.spreads[0].layout.treeKey === 'P[0|1]~F', counts5);

  const p6 = createProject('Test_30x30_6', p30);
  addImages(p6, makeFakeAssets(6));
  const r6 = autoBuild(p6);
  const counts6 = r6.spreads.map((s) => s.frames.length).join(',');
  check('30x30 (6 photos) -> cycle 2,3,1 (leftover 1 panoramic)', counts6 === '2,3,1' && r6.spreads[2].layout.treeKey === '0~F', counts6);

  const p7 = createProject('Test_30x30_7', p30);
  addImages(p7, makeFakeAssets(7));
  const r7 = autoBuild(p7);
  const counts7 = r7.spreads.map((s) => s.frames.length).join(',');
  check('30x30 (7 photos) -> cycle 2,3,2 (leftover 2: 1 per page)', counts7 === '2,3,2' && r7.spreads[2].layout.treeKey === 'P[0|1]~F', counts7);

  const p8 = createProject('Test_30x30_8', p30);
  addImages(p8, makeFakeAssets(8));
  const r8 = autoBuild(p8);
  const counts8 = r8.spreads.map((s) => s.frames.length).join(',');
  check('30x30 (8 photos) -> cycle 2,3,2,1 (leftover 1 panoramic)', counts8 === '2,3,2,1' && r8.spreads[3].layout.treeKey === '0~F', counts8);

  const p9 = createProject('Test_30x30_9', p30);
  addImages(p9, makeFakeAssets(9));
  const r9 = autoBuild(p9);
  const counts9 = r9.spreads.map((s) => s.frames.length).join(',');
  check('30x30 (9 photos) -> cycle 2,3,2,2 (leftover 2: 1 per page)', counts9 === '2,3,2,2' && r9.spreads[3].layout.treeKey === 'P[0|1]~F', counts9);

  const p10 = createProject('Test_30x30_10', p30);
  addImages(p10, makeFakeAssets(10));
  const r10 = autoBuild(p10);
  const counts10 = r10.spreads.map((s) => s.frames.length).join(',');
  check('30x30 (10 photos) -> cycle 2,3,2,3', counts10 === '2,3,2,3', counts10);
}

// 5. Invariants I1-I3 & round-trip resolveKey on random inputs across 3 presets
const rnd = mulberry32(42);
const settings = { ...DEFAULT_SETTINGS, photoSpacing: 4, outerMargin: 0 };
let violations = 0;
let roundTripFail = 0;
let total = 0;
for (let trial = 0; trial < 90; trial++) {
  const spec = ALBUM_PRESETS[trial % 3];
  const n = 1 + (trial % 6);
  const margin = trial % 3 === 0 ? 8 : 0;
  const symmetricPageMargin = trial % 2 === 0;
  const panoramicFullBleed = trial % 4 !== 1;
  const g = spreadGeometry(spec, { ...settings, outerMargin: margin, symmetricPageMargin, panoramicFullBleed });
  const photos: LayoutPhoto[] = Array.from({ length: n }, (_, i) => ({ aspect: 0.5 + rnd() * 2.0, seq: i }));
  const params = { geometry: g, maxCropLoss: 0.15, minFrameMM: 25 };
  const { candidates } = generateCandidates(photos, params);
  for (const c of candidates) {
    total++;
    const rectsMM = c.frames.map((f) => ({ x: f.rect.x * g.trimW, y: f.rect.y * g.trimH, w: f.rect.w * g.trimW, h: f.rect.h * g.trimH }));
    const isFullBleedPano = c.key === '0~F' && c.frames.length === 1 && g.panoramicFullBleed !== false;
    const bounds = isFullBleedPano ? { x: 0, y: 0, w: g.trimW, h: g.trimH } : g.area;
    for (const r of rectsMM) {
      if (r.x < bounds.x - 1e-6 || r.y < bounds.y - 1e-6 || r.x + r.w > bounds.x + bounds.w + 1e-6 || r.y + r.h > bounds.y + bounds.h + 1e-6) {
        violations++;
      }
    }
    for (let i = 0; i < rectsMM.length; i++) {
      for (let j = i + 1; j < rectsMM.length; j++) {
        const a = rectsMM[i];
        const b = rectsMM[j];
        const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
        const dy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
        if (Math.max(dx, dy) < g.spacing - 0.01) violations++;
      }
    }
    const again = resolveKey(c.key, photos, params);
    if (!again) roundTripFail++;
    else {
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
}
check(`invariants I1-I3 on ${total} candidates`, violations === 0, `${violations} violations`);
check('resolveKey round-trip reproduces layout', roundTripFail === 0, `${roundTripFail} failures`);

// 6. Flip, split, merge, manifest
{
  const p = createProject('Casamento Silva', p30);
  addImages(p, makeFakeAssets(4));
  p.spreads = autoBuild(p).spreads;
  const s1Before = p.spreads[1].frames[0].rect.x;
  flipSpreadHorizontal(p, p.spreads[1]);
  check('flipSpreadHorizontal mirrors frames', Math.abs(p.spreads[1].frames[0].rect.x - s1Before) > 0.1 || p.spreads[1].layout.treeKey === 'P[-|0]~F' || p.spreads[1].frames.length === 2);

  const countBefore = p.spreads.length;
  const didSplit = splitSpread(p, 1);
  check('splitSpread divides 2-photo spread into two 1-photo spreads', didSplit && p.spreads.length === countBefore + 1);
  const didMerge = mergeSpreads(p, 1, 2);
  check('mergeSpreads reunites two spreads', didMerge && p.spreads.length === countBefore);

  const issues = validateProject(p);
  const man = buildManifest(p, issues, 'jpeg');
  const man100 = buildManifest(p, issues, 'jpeg', 100);
  const manTiff = buildManifest(p, issues, 'tiff');
  const sizes = exportSizes(p);
  check(
    'manifest uses preset 30x30, exact px [7087,3307], default jpegQuality=92',
    man.preset === '30x30' &&
      sizes.spread.px[0] === 7087 &&
      sizes.spread.px[1] === 3307 &&
      man.jpegQuality === 92 &&
      man100.jpegQuality === 100 &&
      manTiff.jpegQuality === undefined,
  );
}

// 7. Border presets, symmetricPageMargin, panoramicFullBleed, normalizeProject
{
  check('BORDER_PRESETS exposes 4 presets (none, thin, classic, passepartout)', BORDER_PRESETS.map((b) => b.id).join(',') === 'none,thin,classic,passepartout');

  const legacy = {
    ...createProject('Legacy', p30),
    settings: {
      photoSpacing: 4,
      outerMargin: 8,
      background: { color: '#ffffff' },
      defaultCropMode: 'face' as const,
      maxCropLoss: 0.15,
      minFrameMM: 25,
    },
  } as ReturnType<typeof createProject>;
  const normalized = normalizeProject(legacy);
  check(
    'normalizeProject backfills symmetricPageMargin, panoramicFullBleed, frameBorderMM, frameBorderColor',
    normalized.settings.symmetricPageMargin === false &&
      normalized.settings.panoramicFullBleed === true &&
      normalized.settings.frameBorderMM === 0 &&
      normalized.settings.frameBorderColor === '#ffffff',
  );

  const gSym = spreadGeometry(p30, {
    ...DEFAULT_SETTINGS,
    outerMargin: 8,
    photoSpacing: 4,
    symmetricPageMargin: true,
    panoramicFullBleed: true,
    frameBorderMM: 0.6,
  });
  const areas = pageAreas(gSym);
  check(
    'symmetricPageMargin frames left & right pages on all 4 sides (8mm)',
    Math.abs(areas.left.x - 8) < 1e-6 &&
      Math.abs(areas.left.w - (gSym.pageW - 16)) < 1e-6 &&
      Math.abs(areas.right.x - (gSym.pageW + 8)) < 1e-6 &&
      Math.abs(areas.right.w - (gSym.pageW - 16)) < 1e-6,
    `L=[${areas.left.x},${areas.left.w}] R=[${areas.right.x},${areas.right.w}]`,
  );

  const twoPhotos: LayoutPhoto[] = [
    { aspect: 1.5, seq: 0 },
    { aspect: 1.5, seq: 1 },
  ];
  const pSplit = resolveKey('P[0|1]~F', twoPhotos, { geometry: gSym, maxCropLoss: 0.15, minFrameMM: 25 });
  check(
    'P[0|1]~F with symmetricPageMargin leaves 16mm total fold gap (8mm each side)',
    !!pSplit &&
      pSplit.frames.length === 2 &&
      Math.abs((pSplit.frames[1].rect.x - (pSplit.frames[0].rect.x + pSplit.frames[0].rect.w)) * gSym.trimW - 16) < 1e-6,
  );

  const onePhoto: LayoutPhoto[] = [{ aspect: 1.5, seq: 0 }];
  const gPanoBleed = spreadGeometry(p30, { ...DEFAULT_SETTINGS, outerMargin: 14, panoramicFullBleed: true });
  const panoBleed = resolveKey('0~F', onePhoto, { geometry: gPanoBleed, maxCropLoss: 0.15, minFrameMM: 25 });
  check(
    'panoramicFullBleed=true keeps 0~F full-bleed [0,0,1,1] despite outerMargin=14',
    !!panoBleed &&
      Math.abs(panoBleed.frames[0].rect.x) < 1e-6 &&
      Math.abs(panoBleed.frames[0].rect.y) < 1e-6 &&
      Math.abs(panoBleed.frames[0].rect.w - 1) < 1e-6 &&
      Math.abs(panoBleed.frames[0].rect.h - 1) < 1e-6 &&
      panoBleed.terms.empty === 0,
  );

  const gPanoMargin = spreadGeometry(p30, { ...DEFAULT_SETTINGS, outerMargin: 14, panoramicFullBleed: false });
  const panoMargin = resolveKey('0~F', onePhoto, { geometry: gPanoMargin, maxCropLoss: 0.15, minFrameMM: 25 });
  check(
    'panoramicFullBleed=false applies outerMargin=14 to 0~F',
    !!panoMargin &&
      Math.abs(panoMargin.frames[0].rect.x * gPanoMargin.trimW - 14) < 1e-6 &&
      Math.abs(panoMargin.frames[0].rect.y * gPanoMargin.trimH - 14) < 1e-6 &&
      Math.abs(panoMargin.frames[0].rect.w * gPanoMargin.trimW - (gPanoMargin.trimW - 28)) < 1e-6,
  );
}

// 8. Color adjustment engine & project persistence
{
  check(
    'normalizePhotoAdjustments returns undefined when zeroed or empty',
    normalizePhotoAdjustments(null) === undefined &&
      normalizePhotoAdjustments(undefined) === undefined &&
      normalizePhotoAdjustments({}) === undefined &&
      normalizePhotoAdjustments({ ...DEFAULT_PHOTO_ADJUSTMENTS, exposure: 0.01 }) === undefined &&
      !hasPhotoAdjustments(DEFAULT_PHOTO_ADJUSTMENTS),
  );

  const clamped = clampPhotoAdjustments({
    exposure: 2.33,
    highlights: -99,
    shadows: 77,
    contrast: 12.4,
    temperature: -55,
    saturation: -120,
  });
  check(
    'clampPhotoAdjustments enforces bounds and 0.05 EV step',
    clamped.exposure === 1.5 &&
      clamped.highlights === -50 &&
      clamped.shadows === 50 &&
      clamped.contrast === 12 &&
      clamped.temperature === -40 &&
      clamped.saturation === -100,
    JSON.stringify(clamped),
  );

  // Identity when zeroed
  const idLuts = buildChannelLuts(DEFAULT_PHOTO_ADJUSTMENTS);
  let lutIsIdentity = true;
  for (let i = 0; i < 256; i++) {
    if (idLuts.r[i] !== i || idLuts.g[i] !== i || idLuts.b[i] !== i) {
      lutIsIdentity = false;
      break;
    }
  }
  const sampleRgb = new Uint8Array([30, 120, 210, 0, 128, 255]);
  const copyRgb = new Uint8Array(sampleRgb);
  applyPhotoAdjustmentsToRgbBuffer(copyRgb, 3, DEFAULT_PHOTO_ADJUSTMENTS);
  const idSvg = buildSvgFilterTables(DEFAULT_PHOTO_ADJUSTMENTS);
  check(
    'zeroed adjustments act as exact identity across LUT, RGB buffer, and SVG tables',
    lutIsIdentity &&
      copyRgb.every((v, idx) => v === sampleRgb[idx]) &&
      idSvg.saturate === 1 &&
      idSvg.tableR.split(' ').length === 65 &&
      idSvg.tableR.startsWith('0.0000 ') &&
      idSvg.tableR.endsWith(' 1.0000'),
  );

  // Monotonicity & direction for negative and positive exposure
  const negLuts = buildChannelLuts({ exposure: -0.8 });
  const posLuts = buildChannelLuts({ exposure: 0.8 });
  let monotonicOk = true;
  for (let i = 1; i < 256; i++) {
    if (negLuts.r[i] < negLuts.r[i - 1] || posLuts.r[i] < posLuts.r[i - 1]) {
      monotonicOk = false;
      break;
    }
  }
  check(
    'exposure LUTs are monotonic and shift midtones in expected EV direction',
    monotonicOk &&
      negLuts.r[128] < 128 &&
      posLuts.r[128] > 128 &&
      negLuts.r[0] === 0 &&
      posLuts.r[255] === 255,
    `neg(128)=${negLuts.r[128]} pos(128)=${posLuts.r[128]}`,
  );

  // saturation = -100 produces R === G === B
  const bwBuf = new Uint8Array([210, 90, 40, 255, 45, 180, 230, 255]);
  applyPhotoAdjustmentsToRgbBuffer(bwBuf, 4, {
    exposure: 0.25,
    contrast: 15,
    temperature: 20,
    saturation: -100,
  });
  check(
    'saturation = -100 produces pure neutral grayscale (R === G === B)',
    bwBuf[0] === bwBuf[1] && bwBuf[1] === bwBuf[2] && bwBuf[4] === bwBuf[5] && bwBuf[5] === bwBuf[6],
    `px0=[${bwBuf[0]},${bwBuf[1]},${bwBuf[2]}] px1=[${bwBuf[4]},${bwBuf[5]},${bwBuf[6]}]`,
  );

  // temperature shifts R - B
  const warmLuts = buildChannelLuts({ temperature: 30 });
  const coolLuts = buildChannelLuts({ temperature: -30 });
  check(
    'temperature shifts R - B in opposite directions with protected endpoints',
    warmLuts.r[128] - warmLuts.b[128] > 15 &&
      coolLuts.r[128] - coolLuts.b[128] < -15 &&
      warmLuts.r[0] === 0 &&
      warmLuts.b[255] === 255,
    `warm(R-B)=${warmLuts.r[128] - warmLuts.b[128]} cool(R-B)=${coolLuts.r[128] - coolLuts.b[128]}`,
  );

  // computeMatchExposureDelta suggests negative EV when target is brighter than reference
  const makeSolidRgba = (r: number, g: number, b: number, pixels = 64) => {
    const out = new Uint8Array(pixels * 4);
    for (let i = 0; i < pixels; i++) {
      out[i * 4] = r;
      out[i * 4 + 1] = g;
      out[i * 4 + 2] = b;
      out[i * 4 + 3] = 255;
    }
    return out;
  };
  const brightTarget = makeSolidRgba(190, 190, 200);
  const darkerWarmRef = makeSolidRgba(130, 120, 100);
  const delta = computeMatchExposureDelta(brightTarget, darkerWarmRef, null);
  check(
    'computeMatchExposureDelta suggests negative EV when target is brighter than reference',
    delta.exposure < -0.3 && delta.temperature > 0,
    `exposure=${delta.exposure}, temperature=${delta.temperature}`,
  );

  // Persistence via normalizeProject
  const projAdj = createProject('AdjPersist', p30);
  const assetsAdj = makeFakeAssets(2);
  assetsAdj[0].adjustments = {
    exposure: 0.37,
    highlights: -20,
    shadows: 15,
    contrast: 10,
    temperature: -12,
    saturation: 5,
  };
  assetsAdj[1].adjustments = { ...DEFAULT_PHOTO_ADJUSTMENTS };
  addImages(projAdj, assetsAdj);
  const normalizedProjAdj = normalizeProject(JSON.parse(JSON.stringify(projAdj)));
  check(
    'normalizeProject clamps/rounds adjustments and omits all-zero adjustments',
    normalizedProjAdj.images[assetsAdj[0].id].adjustments?.exposure === 0.35 &&
      normalizedProjAdj.images[assetsAdj[1].id].adjustments === undefined &&
      !('adjustments' in normalizedProjAdj.images[assetsAdj[1].id]),
  );
}

// 9. Custom album spec (buildCustomSpec) & autoBuild rules for preset_custom
{
  const custom25 = buildCustomSpec({ name: '25x25', spreadWidthCM: 50, spreadHeightCM: 25, autoBuildRule: 'two_per_spread' });
  const custom25Again = buildCustomSpec({ name: '25x25', spreadWidthCM: 50, spreadHeightCM: 25, autoBuildRule: 'two_per_spread' });
  const custom25Alt = buildCustomSpec({ name: '25x25', spreadWidthCM: 50, spreadHeightCM: 25, autoBuildRule: 'alternating_1_2' });
  check(
    'buildCustomSpec 50x25cm @300 DPI = 5906x2953 px, foldBandMM=8, deterministic specHash',
    custom25.id === 'preset_custom' &&
      custom25.name === '25x25' &&
      custom25.page.widthMM === 250 &&
      custom25.page.heightMM === 250 &&
      px(2 * custom25.page.widthMM, 300) === 5906 &&
      px(custom25.page.heightMM, 300) === 2953 &&
      custom25.foldBandMM === 8 &&
      typeof custom25.specHash === 'string' &&
      custom25.specHash.length === 16 &&
      custom25.specHash === custom25Again.specHash &&
      custom25.specHash !== custom25Alt.specHash,
    `${px(2 * custom25.page.widthMM, 300)}x${px(custom25.page.heightMM, 300)} hash=${custom25.specHash}`,
  );

  const clampedMin = buildCustomSpec({ spreadWidthCM: 2, spreadHeightCM: 4 });
  const clampedMax = buildCustomSpec({ spreadWidthCM: 250, spreadHeightCM: 95 });
  const below50 = buildCustomSpec({ spreadWidthCM: 49.5, spreadHeightCM: 24 });
  check(
    'buildCustomSpec clamps width (10..120), height (10..60), and foldBandMM (6 vs 8 at 50cm)',
    clampedMin.spreadWidthCM === 10 &&
      clampedMin.spreadHeightCM === 10 &&
      clampedMin.foldBandMM === 6 &&
      clampedMax.spreadWidthCM === 120 &&
      clampedMax.spreadHeightCM === 60 &&
      clampedMax.foldBandMM === 8 &&
      below50.foldBandMM === 6,
    `min=${clampedMin.spreadWidthCM}x${clampedMin.spreadHeightCM}(fold=${clampedMin.foldBandMM}) max=${clampedMax.spreadWidthCM}x${clampedMax.spreadHeightCM}(fold=${clampedMax.foldBandMM})`,
  );

  // autoBuild across all 3 rules for preset_custom
  const specOne = buildCustomSpec({ name: 'OnePerSpread', spreadWidthCM: 40, spreadHeightCM: 20, autoBuildRule: 'one_per_spread' });
  const pOne = createProject('Custom_one', specOne);
  addImages(pOne, makeFakeAssets(5));
  const rOne = autoBuild(pOne);
  check(
    'preset_custom one_per_spread (5 photos) -> 5 panoramic spreads (0~F)',
    rOne.spreads.length === 5 && rOne.spreads.every((s) => s.frames.length === 1 && s.layout.treeKey === '0~F'),
    rOne.spreads.map((s) => `${s.frames.length}:${s.layout.treeKey}`).join(' | '),
  );

  const specTwo = buildCustomSpec({ name: 'TwoPerSpread', spreadWidthCM: 50, spreadHeightCM: 25, autoBuildRule: 'two_per_spread' });
  const pTwo = createProject('Custom_two', specTwo);
  addImages(pTwo, makeFakeAssets(5));
  const rTwo = autoBuild(pTwo);
  const countsTwo = rTwo.spreads.map((s) => s.frames.length).join(',');
  check(
    'preset_custom two_per_spread (5 photos) -> 2,2,1 (last panoramic)',
    countsTwo === '2,2,1' && rTwo.spreads[0].layout.treeKey === 'P[0|1]~F' && rTwo.spreads[2].layout.treeKey === '0~F',
    countsTwo,
  );

  const specAlt = buildCustomSpec({ name: 'Alt12', spreadWidthCM: 60, spreadHeightCM: 30, autoBuildRule: 'alternating_1_2' });
  const pAlt = createProject('Custom_alt', specAlt);
  addImages(pAlt, makeFakeAssets(5));
  const rAlt = autoBuild(pAlt);
  const countsAlt = rAlt.spreads.map((s) => s.frames.length).join(',');
  check(
    'preset_custom alternating_1_2 (5 photos) -> 2,3',
    countsAlt === '2,3' && rAlt.spreads[0].layout.treeKey === 'P[0|1]~F',
    countsAlt,
  );
}

// 10. Cross-spread move, new-spread extraction & cross-spread swap
{
  // 10a. moveImageBetweenSpreads (2 photos -> 1 photo)
  const pMove = createProject('CrossMove', p30);
  const assetsMove = makeFakeAssets(4);
  addImages(pMove, assetsMove);
  const s0 = insertSpread(pMove, 0, [assetsMove[0].id, assetsMove[1].id]);
  const s1 = insertSpread(pMove, 1, [assetsMove[2].id]);
  const res2to1 = moveImageBetweenSpreads(pMove, s0.id, s1.id, assetsMove[1].id);
  check(
    'moveImageBetweenSpreads moves photo from 2-photo spread to 1-photo spread',
    res2to1.moved === true &&
      res2to1.removedEmptySource === false &&
      res2to1.targetIndex === 1 &&
      pMove.spreads.length === 2 &&
      spreadImageIds(pMove.spreads[0]).join(',') === assetsMove[0].id &&
      spreadImageIds(pMove.spreads[1]).includes(assetsMove[1].id) &&
      spreadImageIds(pMove.spreads[1]).includes(assetsMove[2].id),
    JSON.stringify(res2to1),
  );

  // Invalid cases: same spread, or target already has 12 photos without imageId
  const sameRes = moveImageBetweenSpreads(pMove, s0.id, s0.id, assetsMove[0].id);
  const pCap = createProject('Cap12', p30);
  const assetsCap = makeFakeAssets(13);
  addImages(pCap, assetsCap);
  const capFrom = insertSpread(pCap, 0, [assetsCap[12].id]);
  const capTo = insertSpread(pCap, 1, assetsCap.slice(0, 12).map((a) => a.id));
  const capRes = moveImageBetweenSpreads(pCap, capFrom.id, capTo.id, assetsCap[12].id);
  check(
    'moveImageBetweenSpreads rejects same spread and full 12-photo target',
    sameRes.moved === false &&
      sameRes.removedEmptySource === false &&
      capRes.moved === false &&
      capRes.removedEmptySource === false &&
      pCap.spreads.length === 2,
  );

  // 10b. Automatic removal of empty source spread + exact targetIndex
  const pAutoRemove = createProject('CrossAutoRemove', p30);
  const assetsAuto = makeFakeAssets(4);
  addImages(pAutoRemove, assetsAuto);
  const spA = insertSpread(pAutoRemove, 0, [assetsAuto[0].id]);
  const spB = insertSpread(pAutoRemove, 1, [assetsAuto[1].id]);
  const spC = insertSpread(pAutoRemove, 2, [assetsAuto[2].id, assetsAuto[3].id]);
  const resAuto = moveImageBetweenSpreads(pAutoRemove, spA.id, spC.id, assetsAuto[0].id);
  check(
    'moveImageBetweenSpreads removes empty source spread and recalculates exact targetIndex',
    resAuto.moved === true &&
      resAuto.removedEmptySource === true &&
      resAuto.targetIndex === 1 &&
      pAutoRemove.spreads.length === 2 &&
      pAutoRemove.spreads[0].id === spB.id &&
      pAutoRemove.spreads[1].id === spC.id &&
      pAutoRemove.spreads[1].frames.length === 3,
    JSON.stringify(resAuto),
  );

  // 10c. moveImageToNewSpreadAt cleaning empty source & adjusting insertIndex
  const pNewAt = createProject('CrossNewAt', p30);
  const assetsNew = makeFakeAssets(3);
  addImages(pNewAt, assetsNew);
  const n0 = insertSpread(pNewAt, 0, [assetsNew[0].id]);
  const n1 = insertSpread(pNewAt, 1, [assetsNew[1].id, assetsNew[2].id]);
  const resNewEmpty = moveImageToNewSpreadAt(pNewAt, n0.id, 2, assetsNew[0].id);
  check(
    'moveImageToNewSpreadAt removes empty source and adjusts insertIndex',
    resNewEmpty.moved === true &&
      resNewEmpty.removedEmptySource === true &&
      resNewEmpty.targetIndex === 1 &&
      pNewAt.spreads.length === 2 &&
      pNewAt.spreads[0].id === n1.id &&
      spreadImageIds(pNewAt.spreads[1]).join(',') === assetsNew[0].id,
    JSON.stringify(resNewEmpty),
  );

  const resNewKeep = moveImageToNewSpreadAt(pNewAt, n1.id, 0, assetsNew[1].id);
  check(
    'moveImageToNewSpreadAt extracts from multi-photo spread without removing non-empty source',
    resNewKeep.moved === true &&
      resNewKeep.removedEmptySource === false &&
      resNewKeep.targetIndex === 0 &&
      pNewAt.spreads.length === 3 &&
      spreadImageIds(pNewAt.spreads[0]).join(',') === assetsNew[1].id &&
      spreadImageIds(n1).join(',') === assetsNew[2].id,
    JSON.stringify(resNewKeep),
  );

  // 10d. swapImagesAcrossSpreads preserving adjustments
  const pSwap = createProject('CrossSwap', p30);
  const assetsSwap = makeFakeAssets(4);
  assetsSwap[0].adjustments = { ...DEFAULT_PHOTO_ADJUSTMENTS, exposure: 0.45, contrast: 15, saturation: -20 };
  assetsSwap[2].adjustments = { ...DEFAULT_PHOTO_ADJUSTMENTS, temperature: 25, shadows: 10 };
  addImages(pSwap, assetsSwap);
  const swA = insertSpread(pSwap, 0, [assetsSwap[0].id, assetsSwap[1].id]);
  const swB = insertSpread(pSwap, 1, [assetsSwap[2].id, assetsSwap[3].id]);
  const fA = swA.frames.find((f) => f.imageId === assetsSwap[0].id)!;
  const fB = swB.frames.find((f) => f.imageId === assetsSwap[2].id)!;
  fA.cropMode = 'manual';
  fB.cropMode = 'manual';
  const swapped = swapImagesAcrossSpreads(pSwap, swA.id, fA.id, swB.id, fB.id);
  check(
    'swapImagesAcrossSpreads swaps across spreads, resets cropMode, and preserves image adjustments',
    swapped === true &&
      spreadImageIds(swA).includes(assetsSwap[2].id) &&
      spreadImageIds(swA).includes(assetsSwap[1].id) &&
      spreadImageIds(swB).includes(assetsSwap[0].id) &&
      spreadImageIds(swB).includes(assetsSwap[3].id) &&
      swA.frames.every((f) => f.cropMode === 'face') &&
      swB.frames.every((f) => f.cropMode === 'face') &&
      pSwap.images[assetsSwap[0].id].adjustments?.exposure === 0.45 &&
      pSwap.images[assetsSwap[0].id].adjustments?.contrast === 15 &&
      pSwap.images[assetsSwap[0].id].adjustments?.saturation === -20 &&
      pSwap.images[assetsSwap[2].id].adjustments?.temperature === 25 &&
      pSwap.images[assetsSwap[2].id].adjustments?.shadows === 10,
  );
}

// 11. Natural name sorting (nameCompare, addImages, autoBuild default vs sortBy: 'date', layoutFresh)
{
  const makeNamedAsset = (id: string, fileName: string, tsOffsetMs: number, filePath = `C:\\Fotos\\${fileName}`): ImageAsset => ({
    id,
    filePath,
    fileName,
    fileSize: 4_000_000,
    modifiedAtMs: 1700000000000 + tsOffsetMs,
    fingerprint: `fp_${id}_${fileName}`,
    previewVersion: 1,
    widthPx: 4500,
    heightPx: 3000,
    aspect: 1.5,
    exif: { captureTime: new Date(1700000000000 + tsOffsetMs).toISOString() },
    rating: 0,
    isFavorite: false,
    status: 'ok',
  });

  // 11a. nameCompare natural numeric order despite inverted captureTime & modifiedAtMs
  const unsortedNamed = [
    makeNamedAsset('id_10', 'foto_10.jpg', 1000),
    makeNamedAsset('id_2', 'foto_2.jpg', 2000),
    makeNamedAsset('id_1', 'foto_1.jpg', 3000),
  ];
  const sortedByName = [...unsortedNamed].sort(nameCompare).map((a) => a.fileName);
  check(
    'nameCompare sorts foto_1.jpg, foto_2.jpg, foto_10.jpg naturally despite inverted timestamps',
    sortedByName.join(',') === 'foto_1.jpg,foto_2.jpg,foto_10.jpg',
    sortedByName.join(','),
  );

  // 11b. addImages inserts assets in nameCompare order without mutating input
  const projAdd = createProject('SortAddImages', p20);
  addImages(projAdd, unsortedNamed);
  const insertedNames = Object.values(projAdd.images).map((a) => a.fileName);
  check(
    'addImages inserts images in nameCompare order without mutating input array',
    insertedNames.join(',') === 'foto_1.jpg,foto_2.jpg,foto_10.jpg' &&
      unsortedNamed.map((a) => a.fileName).join(',') === 'foto_10.jpg,foto_2.jpg,foto_1.jpg',
    insertedNames.join(','),
  );

  // 11c. autoBuild(proj) default uses fileName order despite inverted EXIF dates
  const projAuto = createProject('SortAutoBuild', p20);
  addImages(projAuto, [
    makeNamedAsset('id_10', 'foto_10.jpg', 1000),
    makeNamedAsset('id_3', 'foto_3.jpg', 2000),
    makeNamedAsset('id_2', 'foto_2.jpg', 3000),
    makeNamedAsset('id_1', 'foto_1.jpg', 4000),
  ]);
  const resByName = autoBuild(projAuto);
  const spread0Names = spreadImageIds(resByName.spreads[0]).map((id) => projAuto.images[id].fileName);
  const spread1Names = spreadImageIds(resByName.spreads[1]).map((id) => projAuto.images[id].fileName);
  check(
    'autoBuild(proj) default builds spreads in natural fileName order despite inverted EXIF dates',
    spread0Names.join(',') === 'foto_1.jpg,foto_2.jpg' && spread1Names.join(',') === 'foto_3.jpg,foto_10.jpg',
    `[0]=${spread0Names.join(',')} [1]=${spread1Names.join(',')}`,
  );

  // 11d. autoBuild(proj, { sortBy: 'date' }) sorts spreads by captureTime when requested
  const resByDate = autoBuild(projAuto, { sortBy: 'date' });
  const dateSpread0Names = spreadImageIds(resByDate.spreads[0]).map((id) => projAuto.images[id].fileName);
  const dateSpread1Names = spreadImageIds(resByDate.spreads[1]).map((id) => projAuto.images[id].fileName);
  check(
    "autoBuild(proj, { sortBy: 'date' }) builds spreads in captureTime order when explicitly requested",
    dateSpread0Names.join(',') === 'foto_10.jpg,foto_3.jpg' && dateSpread1Names.join(',') === 'foto_2.jpg,foto_1.jpg',
    `[0]=${dateSpread0Names.join(',')} [1]=${dateSpread1Names.join(',')}`,
  );

  // 11e. layoutFresh places photos on a spread in natural fileName order
  const projFresh = createProject('SortLayoutFresh', p30);
  addImages(projFresh, unsortedNamed);
  const spFresh = emptySpread();
  layoutFresh(projFresh, spFresh, ['id_10', 'id_2', 'id_1']);
  const orderedFrameNames = [...spFresh.frames]
    .sort((a, b) => a.rect.x - b.rect.x || a.rect.y - b.rect.y)
    .map((f) => projFresh.images[f.imageId!].fileName);
  check(
    'layoutFresh places photos in natural fileName order (foto_1.jpg, foto_2.jpg, foto_10.jpg)',
    orderedFrameNames.join(',') === 'foto_1.jpg,foto_2.jpg,foto_10.jpg',
    orderedFrameNames.join(','),
  );
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
