import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { ALBUM_PRESETS, getPresetById } from '../src/lib/album/labs';
import { addImages, createProject, emptySpread, layoutWithKey, updateSettings } from '../src/lib/album/ops';
import { autoBuild } from '../src/lib/album/autobuild';
import { buildManifest } from '../src/lib/album/validate';
import {
  collectImageFilesFromPaths,
  exportSpreadMaximumQuality,
  importImageFile,
  writeExportManifestAndReadme,
} from '../electron/imagePipeline';

async function createTexturedJpeg(outPath: string, width: number, height: number, seed: number) {
  const buf = Buffer.allocUnsafe(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      const n = ((x * 37 + y * 17 + seed * 97) ^ ((x >> 2) * (y >> 2))) & 0x3f;
      buf[idx] = Math.min(255, ((x * 180) / width + n) | 0);
      buf[idx + 1] = Math.min(255, ((y * 160) / height + ((n * 3) & 0x3f)) | 0);
      buf[idx + 2] = Math.min(255, (120 + seed * 25 + ((x + y) & 0x3f)) | 0);
    }
  }
  await sharp(buf, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 98, chromaSubsampling: '4:4:4' })
    .withMetadata({ density: 300, icc: 'srgb' })
    .toFile(outPath);
}

async function main() {
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'viva-export-test-'));
  const previewDir = path.join(tmpBase, 'previews');
  const srcDir = path.join(tmpBase, 'photos');
  await fs.mkdir(srcDir, { recursive: true });

  // Generate 3 textured high-res test JPEG files (4500x3000 and 3000x4500)
  const photoPaths: string[] = [];
  for (let i = 0; i < 3; i++) {
    const w = i === 1 ? 3000 : 4500;
    const h = i === 1 ? 4500 : 3000;
    const p = path.join(srcDir, `sample_${i + 1}.jpg`);
    await createTexturedJpeg(p, w, h, i + 1);
    photoPaths.push(p);
  }

  const assets = await Promise.all(photoPaths.map((p) => importImageFile(p, previewDir)));

  const expected: Record<string, [number, number]> = {
    preset_15x21: [5020, 1795],
    preset_20x30: [7087, 2362],
    preset_30x30: [7087, 3307],
  };

  let failed = 0;
  const record = (ok: boolean, label: string) => {
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  };

  // 1. Default export (q=92) across all 3 presets
  for (const spec of ALBUM_PRESETS) {
    const proj = createProject(`Teste_${spec.name}`, spec);
    addImages(proj, assets);
    proj.spreads = autoBuild(proj).spreads;

    const outDir = path.join(tmpBase, `out_${spec.name}`);
    await fs.mkdir(outDir, { recursive: true });
    const res = await exportSpreadMaximumQuality(proj, proj.spreads[0], 0, outDir, 'jpeg');
    const meta = await sharp(res.outPath).metadata();
    const [expW, expH] = expected[spec.id];

    const ok =
      meta.width === expW &&
      meta.height === expH &&
      meta.density === 300 &&
      meta.chromaSubsampling === '4:2:0' &&
      meta.hasProfile === true;

    record(
      ok,
      `Export ${spec.name} (q=92): ${meta.width}x${meta.height} px, density=${meta.density}, chroma=${meta.chromaSubsampling}, icc=${meta.hasProfile}`,
    );
  }

  // 2. Compare JPEG q=92 vs q=100 (DPI 300 + sRGB ICC + smaller file size)
  {
    const p30 = getPresetById('preset_30x30');
    const proj = createProject('Teste_Qualidade', p30);
    addImages(proj, assets);
    proj.spreads = autoBuild(proj).spreads;

    const dir92 = path.join(tmpBase, 'out_q92');
    const dir100 = path.join(tmpBase, 'out_q100');
    await fs.mkdir(dir92, { recursive: true });
    await fs.mkdir(dir100, { recursive: true });

    const r92 = await exportSpreadMaximumQuality(proj, proj.spreads[0], 0, dir92, 'jpeg', 92);
    const r100 = await exportSpreadMaximumQuality(proj, proj.spreads[0], 0, dir100, 'jpeg', 100);
    const [meta92, meta100, st92, st100] = await Promise.all([
      sharp(r92.outPath).metadata(),
      sharp(r100.outPath).metadata(),
      fs.stat(r92.outPath),
      fs.stat(r100.outPath),
    ]);

    record(
      meta92.density === 300 &&
        meta92.hasProfile === true &&
        meta92.chromaSubsampling === '4:2:0' &&
        meta100.density === 300 &&
        meta100.hasProfile === true &&
        meta100.chromaSubsampling === '4:4:4' &&
        st92.size < st100.size,
      `q=92 (${(st92.size / 1024).toFixed(1)} KB, ${meta92.chromaSubsampling}) < q=100 (${(st100.size / 1024).toFixed(1)} KB, ${meta100.chromaSubsampling}) @ 300 DPI sRGB`,
    );

    const manifest = buildManifest(proj, [], 'jpeg', 92);
    await writeExportManifestAndReadme(proj, manifest, dir92);
    const readme = await fs.readFile(path.join(dir92, 'README.txt'), 'utf8');
    const manifestDisk = JSON.parse(await fs.readFile(path.join(dir92, 'manifest.json'), 'utf8'));
    record(
      manifestDisk.jpegQuality === 92 && readme.includes('Qualidade 92%, 4:2:0'),
      `Manifest & README record jpegQuality=92`,
    );
  }

  // 3. symmetricPageMargin + frameBorderMM + panoramicFullBleed
  {
    const p30 = getPresetById('preset_30x30');
    const proj = createProject('Teste_Bordas', p30);
    addImages(proj, assets);
    proj.spreads = autoBuild(proj).spreads;
    updateSettings(proj, {
      outerMargin: 14,
      photoSpacing: 6,
      symmetricPageMargin: true,
      panoramicFullBleed: true,
      frameBorderMM: 2,
      frameBorderColor: '#102030',
      background: { color: '#f8f5f0' },
    });

    const outDir = path.join(tmpBase, 'out_borders');
    await fs.mkdir(outDir, { recursive: true });

    const panoSpreadIdx = proj.spreads.findIndex((s) => s.frames.length === 1);
    const splitSpreadIdx = proj.spreads.findIndex((s) => s.frames.length === 2);
    const panoSpread = proj.spreads[panoSpreadIdx];
    const splitSpread = proj.spreads[splitSpreadIdx];

    // 1-photo panoramic (0~F) -> panoramicFullBleed keeps it full bleed without border
    const panoRes = await exportSpreadMaximumQuality(proj, panoSpread, panoSpreadIdx, outDir, 'jpeg', 96);
    const panoCorner = await sharp(panoRes.outPath)
      .extract({ left: 2, top: 2, width: 1, height: 1 })
      .raw()
      .toBuffer();
    const isBgAtCorner =
      Math.abs(panoCorner[0] - 0xf8) < 6 && Math.abs(panoCorner[1] - 0xf5) < 6 && Math.abs(panoCorner[2] - 0xf0) < 6;
    record(!isBgAtCorner, `Panoramic 0~F exports full-bleed without outer margin or filete`);

    // 2-photo page-split (P[0|1]~F) -> outer margin + fold margin + #102030 filete
    const splitRes = await exportSpreadMaximumQuality(proj, splitSpread, splitSpreadIdx, outDir, 'jpeg', 96);
    const splitImg = sharp(splitRes.outPath);
    const splitMeta = await splitImg.metadata();
    const w = splitMeta.width!;
    const h = splitMeta.height!;
    const f0 = splitSpread.frames[0];
    const f0LeftPx = Math.round(f0.rect.x * w);
    const f0TopPx = Math.round(f0.rect.y * h);

    const [outerPx, foldPx, borderPxSample] = await Promise.all([
      splitImg.clone().extract({ left: 4, top: 4, width: 1, height: 1 }).raw().toBuffer(),
      splitImg.clone().extract({ left: Math.round(w / 2), top: Math.round(h / 2), width: 1, height: 1 }).raw().toBuffer(),
      splitImg.clone().extract({ left: f0LeftPx + 4, top: f0TopPx + 4, width: 1, height: 1 }).raw().toBuffer(),
    ]);

    const outerOk =
      Math.abs(outerPx[0] - 0xf8) <= 4 && Math.abs(outerPx[1] - 0xf5) <= 4 && Math.abs(outerPx[2] - 0xf0) <= 4;
    const foldOk =
      Math.abs(foldPx[0] - 0xf8) <= 4 && Math.abs(foldPx[1] - 0xf5) <= 4 && Math.abs(foldPx[2] - 0xf0) <= 4;
    const fileteOk =
      Math.abs(borderPxSample[0] - 0x10) <= 6 &&
      Math.abs(borderPxSample[1] - 0x20) <= 6 &&
      Math.abs(borderPxSample[2] - 0x30) <= 6;

    record(
      outerOk && foldOk && fileteOk,
      `symmetricPageMargin + frameBorderMM=2mm (#102030) rendered cleanly (outer=${outerOk}, fold=${foldOk}, filete=${fileteOk})`,
    );
  }

  // 4. Non-destructive PhotoAdjustments export (photo 1 unadjusted, photo 2 darkened + B&W, white 2mm filete preserved)
  {
    const p30 = getPresetById('preset_30x30');
    const twoAssets = [
      { ...assets[0], exif: { ...assets[0].exif } },
      { ...assets[1], exif: { ...assets[1].exif } },
    ];
    const projUnadj = createProject('Teste_Color_Unadj', p30);
    addImages(projUnadj, twoAssets);
    projUnadj.spreads = autoBuild(projUnadj).spreads;
    updateSettings(projUnadj, {
      outerMargin: 8,
      photoSpacing: 6,
      symmetricPageMargin: true,
      frameBorderMM: 2,
      frameBorderColor: '#ffffff',
      background: { color: '#202020' },
    });

    const dirUnadj = path.join(tmpBase, 'out_color_unadj');
    const dirAdj = path.join(tmpBase, 'out_color_adj');
    await fs.mkdir(dirUnadj, { recursive: true });
    await fs.mkdir(dirAdj, { recursive: true });

    const spreadUnadj = projUnadj.spreads[0];
    const resUnadj = await exportSpreadMaximumQuality(projUnadj, spreadUnadj, 0, dirUnadj, 'jpeg', 96);

    const photo2 = twoAssets[1];
    const origBytesBefore = await fs.readFile(photo2.filePath);

    const projAdj = createProject('Teste_Color_Adj', p30);
    addImages(projAdj, [
      { ...twoAssets[0], exif: { ...twoAssets[0].exif } },
      {
        ...photo2,
        exif: { ...photo2.exif },
        adjustments: {
          exposure: -0.6,
          highlights: -20,
          shadows: 10,
          contrast: 15,
          temperature: -18,
          saturation: -100,
        },
      },
    ]);
    projAdj.spreads = structuredClone(projUnadj.spreads);
    projAdj.settings = structuredClone(projUnadj.settings);

    const spreadAdj = projAdj.spreads[0];
    const resAdj = await exportSpreadMaximumQuality(projAdj, spreadAdj, 0, dirAdj, 'jpeg', 96);

    const origBytesAfter = await fs.readFile(photo2.filePath);
    const diskIntact = origBytesBefore.length === origBytesAfter.length && origBytesBefore.equals(origBytesAfter);

    const f2 = spreadAdj.frames.find((fr) => fr.imageId === photo2.id)!;
    const imgUnadj = sharp(resUnadj.outPath);
    const imgAdj = sharp(resAdj.outPath);
    const metaAdj = await imgAdj.metadata();
    const w = metaAdj.width!;
    const h = metaAdj.height!;

    const f2LeftPx = Math.round(f2.rect.x * w);
    const f2TopPx = Math.round(f2.rect.y * h);
    const f2CenterX = Math.round((f2.rect.x + f2.rect.w / 2) * w);
    const f2CenterY = Math.round((f2.rect.y + f2.rect.h / 2) * h);

    const [unadjCenter, adjCenter, borderSample] = await Promise.all([
      imgUnadj.clone().extract({ left: f2CenterX, top: f2CenterY, width: 1, height: 1 }).raw().toBuffer(),
      imgAdj.clone().extract({ left: f2CenterX, top: f2CenterY, width: 1, height: 1 }).raw().toBuffer(),
      imgAdj.clone().extract({ left: f2LeftPx + 4, top: f2TopPx + 4, width: 1, height: 1 }).raw().toBuffer(),
    ]);

    const pureGray =
      Math.abs(adjCenter[0] - adjCenter[1]) <= 3 && Math.abs(adjCenter[1] - adjCenter[2]) <= 3;
    const lumaUnadj = 0.213 * unadjCenter[0] + 0.715 * unadjCenter[1] + 0.072 * unadjCenter[2];
    const lumaAdj = 0.213 * adjCenter[0] + 0.715 * adjCenter[1] + 0.072 * adjCenter[2];
    const visiblyDarker = lumaAdj < lumaUnadj - 15;
    const whiteBorderOk =
      Math.abs(borderSample[0] - 255) <= 3 &&
      Math.abs(borderSample[1] - 255) <= 3 &&
      Math.abs(borderSample[2] - 255) <= 3;

    record(
      pureGray && visiblyDarker && whiteBorderOk && diskIntact,
      `ColorAdjust export: photo2 gray=${pureGray} (${adjCenter[0]},${adjCenter[1]},${adjCenter[2]}), darker=${visiblyDarker} (luma ${lumaAdj.toFixed(1)} < ${lumaUnadj.toFixed(1)}), whiteBorder=${whiteBorderOk}, diskIntact=${diskIntact}`,
    );
  }

  // 9. Natural filename ordering in collectImageFilesFromPaths + fast 20x30 (2 photos) & 30x30 (3 photos) export timings
  {
    const naturalDir = path.join(tmpBase, 'natural_order');
    await fs.mkdir(naturalDir, { recursive: true });
    // Create out of order: foto_10, foto_2, foto_1
    await Promise.all([
      fs.writeFile(path.join(naturalDir, 'foto_10.jpg'), 'stub'),
      fs.writeFile(path.join(naturalDir, 'foto_2.jpg'), 'stub'),
      fs.writeFile(path.join(naturalDir, 'foto_1.jpg'), 'stub'),
    ]);
    const scanned = await collectImageFilesFromPaths([naturalDir]);
    const scannedNames = scanned.map((p) => path.basename(p));
    const naturalOrderOk =
      scannedNames.length === 3 &&
      scannedNames[0] === 'foto_1.jpg' &&
      scannedNames[1] === 'foto_2.jpg' &&
      scannedNames[2] === 'foto_10.jpg';

    const perfOutDir = path.join(tmpBase, 'out_perf');
    await fs.mkdir(perfOutDir, { recursive: true });
    const metaCache = new Map<string, Promise<{ origW: number; origH: number }>>();

    const p20 = getPresetById('preset_20x30');
    const proj20 = createProject('Teste_Perf_20x30', p20);
    addImages(proj20, [assets[0], assets[1]]);
    const spread20 = emptySpread();
    layoutWithKey(proj20, spread20, [assets[0].id, assets[1].id], 'P[0|1]~F');
    proj20.spreads = [spread20];

    const t0_20 = performance.now();
    const res20 = await exportSpreadMaximumQuality(proj20, spread20, 0, perfOutDir, 'jpeg', 92, metaCache);
    const ms20 = performance.now() - t0_20;

    const p30 = getPresetById('preset_30x30');
    const proj30 = createProject('Teste_Perf_30x30', p30);
    addImages(proj30, assets);
    const spread30 = emptySpread();
    layoutWithKey(proj30, spread30, [assets[0].id, assets[1].id, assets[2].id], 'P[H(0,1)|2]~F');
    proj30.spreads = [spread30];

    const t0_30 = performance.now();
    const res30 = await exportSpreadMaximumQuality(proj30, spread30, 0, perfOutDir, 'jpeg', 92, metaCache);
    const ms30 = performance.now() - t0_30;

    const perfOk =
      res20.width === 7087 &&
      res20.height === 2362 &&
      res30.width === 7087 &&
      res30.height === 3307 &&
      ms20 < 4000 &&
      ms30 < 4000;

    record(
      naturalOrderOk && perfOk,
      `Natural order [${scannedNames.join(', ')}] & fast export: 20x30 (2 fotos)=${ms20.toFixed(1)} ms, 30x30 (3 fotos)=${ms30.toFixed(1)} ms`,
    );
  }

  await fs.rm(tmpBase, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}

void main();
