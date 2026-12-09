import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import exifr from 'exifr';
import type { ColorLabel, ExportFormat, ImageAsset, Project, Spread } from '../src/lib/album/types';
import { cropWindow, frameAspect, geometryFor, px, slugAlbum, formatFileName } from '../src/lib/album/geometry';
import { applyPhotoAdjustmentsToRgbBuffer, hasPhotoAdjustments } from '../src/lib/album/colorAdjust';
import type { Manifest } from '../src/lib/album/validate';

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff']);

export function isSupportedImagePath(p: string): boolean {
  return IMAGE_EXTS.has(path.extname(p).toLowerCase());
}

export async function collectImageFilesFromPaths(inputPaths: string[]): Promise<string[]> {
  const result: string[] = [];
  const seen = new Set<string>();

  async function walk(target: string) {
    try {
      const stat = await fs.stat(target);
      if (stat.isDirectory()) {
        const entries = await fs.readdir(target, { withFileTypes: true });
        entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
        for (const entry of entries) {
          await walk(path.join(target, entry.name));
        }
      } else if (stat.isFile() && isSupportedImagePath(target)) {
        const resolved = path.resolve(target);
        if (!seen.has(resolved.toLowerCase())) {
          seen.add(resolved.toLowerCase());
          result.push(resolved);
        }
      }
    } catch {
      // ignore inaccessible paths
    }
  }

  for (const p of inputPaths) {
    await walk(p);
  }
  return result;
}

export async function computeFileFingerprint(filePath: string): Promise<{ fingerprint: string; size: number; modifiedAtMs: number }> {
  const stat = await fs.stat(filePath);
  const size = stat.size;
  const modifiedAtMs = Math.round(stat.mtimeMs);
  const chunk = Math.min(size, 1024 * 1024);
  const fh = await fs.open(filePath, 'r');
  try {
    const hash = createHash('sha256');
    hash.update(String(size));
    const head = Buffer.alloc(chunk);
    await fh.read(head, 0, chunk, 0);
    hash.update(head);
    if (size > chunk) {
      const tailLen = Math.min(chunk, size - chunk);
      const tail = Buffer.alloc(tailLen);
      await fh.read(tail, 0, tailLen, size - tailLen);
      hash.update(tail);
    }
    const fingerprint = 'u' + hash.digest('hex').slice(0, 32);
    return { fingerprint, size, modifiedAtMs };
  } finally {
    await fh.close();
  }
}

function parseColorLabel(raw: unknown): ColorLabel | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.toLowerCase().trim();
  if (v === 'red' || v === 'vermelho') return 'red';
  if (v === 'yellow' || v === 'amarelo') return 'yellow';
  if (v === 'green' || v === 'verde') return 'green';
  if (v === 'blue' || v === 'azul') return 'blue';
  if (v === 'purple' || v === 'roxo') return 'purple';
  return undefined;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toLocalIso(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function previewPathsFor(previewDir: string, fingerprint: string): { l0: string; l1: string } {
  const clean = fingerprint.replace(/[^A-Za-z0-9_-]/g, '_');
  return {
    l0: path.join(previewDir, `${clean}_0.jpg`),
    l1: path.join(previewDir, `${clean}_1.jpg`),
  };
}

export async function importImageFile(
  filePath: string,
  previewDir: string,
  opts: { forceRegenerate?: boolean; existingId?: string; prevVersion?: number } = {},
): Promise<ImageAsset> {
  await fs.mkdir(previewDir, { recursive: true });
  const { fingerprint, size, modifiedAtMs } = await computeFileFingerprint(filePath);
  const { l0, l1 } = previewPathsFor(previewDir, fingerprint);

  // Use Sharp to obtain true post-EXIF-orientation dimensions
  const baseImg = sharp(filePath, { failOn: 'none', limitInputPixels: false }).rotate();
  const metaSharp = await baseImg.metadata();
  const orientedW = metaSharp.width ?? 1000;
  const orientedH = metaSharp.height ?? 1000;
  // Note: Sharp .metadata() reports raw dimensions before .rotate() unless orientation <= 4
  const needsSwap = (metaSharp.orientation ?? 1) >= 5;
  const widthPx = needsSwap ? orientedH : orientedW;
  const heightPx = needsSwap ? orientedW : orientedH;

  let exifMeta: Record<string, unknown> | null = null;
  try {
    // Read up to 256 KB into a Buffer with an explicitly closed FileHandle (avoids exifr FileHandle leaks in Node 26+)
    const exifFh = await fs.open(filePath, 'r');
    let exifBuf: Buffer;
    try {
      const readLen = Math.min(size, 256 * 1024);
      exifBuf = Buffer.alloc(readLen);
      await exifFh.read(exifBuf, 0, readLen, 0);
    } finally {
      await exifFh.close();
    }
    exifMeta =
      (await exifr.parse(exifBuf, {
        tiff: true,
        exif: true,
        xmp: true,
        gps: false,
        icc: false,
        iptc: false,
        jfif: false,
        ihdr: false,
      })) ?? null;
  } catch {
    exifMeta = null;
  }

  const l0Exists = !opts.forceRegenerate && (await fs.stat(l0).then(() => true).catch(() => false));
  const l1Exists = !opts.forceRegenerate && (await fs.stat(l1).then(() => true).catch(() => false));

  if (!l0Exists || !l1Exists) {
    // Generate level 0 (320px tray) and level 1 (1600px canvas) previews in parallel from original
    const pipeline = sharp(filePath, { failOn: 'none', limitInputPixels: false })
      .rotate()
      .toColorspace('srgb');

    await Promise.all([
      l0Exists
        ? Promise.resolve()
        : pipeline
            .clone()
            .resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality: 82, chromaSubsampling: '4:2:0' })
            .toFile(l0),
      l1Exists
        ? Promise.resolve()
        : pipeline
            .clone()
            .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
            .toFile(l1),
    ]);
  }

  const dto = exifMeta?.DateTimeOriginal instanceof Date ? exifMeta.DateTimeOriginal : new Date(modifiedAtMs);
  const ratingRaw = typeof exifMeta?.Rating === 'number' ? exifMeta.Rating : 0;
  const rating = Math.max(0, Math.min(5, Math.round(ratingRaw))) as ImageAsset['rating'];
  const fnum = typeof exifMeta?.FNumber === 'number' ? `f/${exifMeta.FNumber}` : undefined;
  const exp =
    typeof exifMeta?.ExposureTime === 'number'
      ? exifMeta.ExposureTime >= 1
        ? `${exifMeta.ExposureTime}s`
        : `1/${Math.round(1 / exifMeta.ExposureTime)}`
      : undefined;

  return {
    id: opts.existingId ?? createHash('sha1').update(`${filePath}|${fingerprint}`).digest('hex').slice(0, 16),
    filePath,
    fileName: path.basename(filePath),
    fileSize: size,
    modifiedAtMs,
    fingerprint,
    previewVersion: (opts.prevVersion ?? 0) + 1,
    widthPx,
    heightPx,
    aspect: widthPx / Math.max(1, heightPx),
    exif: {
      captureTime: toLocalIso(dto),
      camera: [exifMeta?.Make, exifMeta?.Model].filter((x) => typeof x === 'string').join(' ') || undefined,
      lens: typeof exifMeta?.LensModel === 'string' ? exifMeta.LensModel : undefined,
      iso: typeof exifMeta?.ISO === 'number' ? exifMeta.ISO : undefined,
      aperture: fnum,
      shutter: exp,
    },
    rating,
    colorLabel: parseColorLabel(exifMeta?.Label),
    isFavorite: rating === 5,
    status: 'ok',
  };
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return { r: 255, g: 255, b: 255 };
}

/**
 * Renders a single spread at print quality directly from original disk files:
 * - Exact 300 DPI pixel canvas (5020x1795, 7087x2362, or 7087x3307)
 * - Lanczos3 resampling, sRGB ICC embedded, 300 DPI metadata
 * - Optional inner frame border (filete) + configurable JPEG quality (60..100, default 92) OR lossless LZW TIFF
 */
export async function exportSpreadMaximumQuality(
  project: Project,
  spread: Spread,
  spreadIndex: number,
  outDir: string,
  format: ExportFormat,
  jpegQuality = 92,
  metaCache?: Map<string, Promise<{ origW: number; origH: number }>>,
): Promise<{ fileName: string; outPath: string; width: number; height: number }> {
  const spec = project.albumSpec;
  const g = geometryFor(project);
  const canvasW = px(2 * spec.page.widthMM, spec.dpi);
  const canvasH = px(spec.page.heightMM, spec.dpi);
  const bg = hexToRgb(spread.background?.color ?? project.settings.background.color ?? '#ffffff');
  const borderMM = project.settings.frameBorderMM ?? 0;
  const borderPx = borderMM > 0 ? Math.max(1, px(borderMM, spec.dpi)) : 0;
  const borderColor = hexToRgb(project.settings.frameBorderColor || '#ffffff');

  const ext = format === 'tiff' ? 'tif' : 'jpg';
  const fileName = formatFileName(spec.export.fileNameTemplate, {
    album: slugAlbum(project.name),
    index: spreadIndex + 1,
    ext,
  });
  const outPath = path.join(outDir, fileName);

  const validFrames = spread.frames.filter((frame): frame is typeof frame & { imageId: string } =>
    Boolean(frame.imageId && project.images[frame.imageId]),
  );

  const getOriginalDimensions = (
    filePath: string,
    fallbackW: number,
    fallbackH: number,
  ): Promise<{ origW: number; origH: number }> => {
    if (metaCache) {
      const cached = metaCache.get(filePath);
      if (cached) return cached;
    }
    const promise = sharp(filePath, { failOn: 'none', limitInputPixels: false })
      .metadata()
      .then((srcMeta) => {
        const needsSwap = (srcMeta.orientation ?? 1) >= 5;
        return {
          origW: (needsSwap ? srcMeta.height : srcMeta.width) ?? fallbackW,
          origH: (needsSwap ? srcMeta.width : srcMeta.height) ?? fallbackH,
        };
      })
      .catch((err) => {
        metaCache?.delete(filePath);
        throw err;
      });
    metaCache?.set(filePath, promise);
    return promise;
  };

  const finalizeAndWrite = async (pipeline: sharp.Sharp) => {
    let out = pipeline.toColorspace('srgb').withMetadata({ density: spec.dpi, icc: 'srgb' });
    if (format === 'tiff') {
      out = out.tiff({ compression: 'lzw', predictor: 'horizontal' });
    } else {
      const q = Math.max(60, Math.min(100, Math.round(jpegQuality ?? project.albumSpec.export.jpegQuality ?? 92)));
      out = out.jpeg({
        quality: q,
        chromaSubsampling: q >= 96 ? '4:4:4' : '4:2:0',
        mozjpeg: false,
        progressive: false,
        optimizeCoding: true,
      });
    }
    await out.toFile(outPath);
  };

  const prepareFrame = async (frame: (typeof validFrames)[number]) => {
    const asset = project.images[frame.imageId];

    await fs.access(asset.filePath).catch(() => {
      throw new Error(`Arquivo original não encontrado para "${asset.fileName}" (${asset.filePath}).`);
    });

    // Compute exact integer pixel box avoiding 1px rounding gaps between adjacent frames
    const leftPx = Math.round(frame.rect.x * canvasW);
    const topPx = Math.round(frame.rect.y * canvasH);
    const rightPx = Math.round((frame.rect.x + frame.rect.w) * canvasW);
    const bottomPx = Math.round((frame.rect.y + frame.rect.h) * canvasH);
    const fw = Math.max(1, rightPx - leftPx);
    const fh = Math.max(1, bottomPx - topPx);

    const aF = frameAspect(frame.rect, g);
    const win = cropWindow(frame.crop, asset.aspect, aF);

    // Load original file rotated by EXIF, convert to sRGB, extract exact crop region, resize with lanczos3
    const { origW, origH } = await getOriginalDimensions(asset.filePath, asset.widthPx, asset.heightPx);
    const cropLeft = Math.max(0, Math.min(origW - 1, Math.round(win.x * origW)));
    const cropTop = Math.max(0, Math.min(origH - 1, Math.round(win.y * origH)));
    const cropW = Math.max(1, Math.min(origW - cropLeft, Math.round(win.w * origW)));
    const cropH = Math.max(1, Math.min(origH - cropTop, Math.round(win.h * origH)));

    const isFullBleedPanoramic =
      spread.frames.length === 1 &&
      project.settings.panoramicFullBleed !== false &&
      frame.rect.x <= 1e-4 &&
      frame.rect.y <= 1e-4 &&
      frame.rect.w >= 1 - 2e-4 &&
      frame.rect.h >= 1 - 2e-4;
    const applyBorder = borderPx > 0 && !isFullBleedPanoramic && fw > 2 * borderPx + 4 && fh > 2 * borderPx + 4;
    const targetW = applyBorder ? fw - 2 * borderPx : fw;
    const targetH = applyBorder ? fh - 2 * borderPx : fh;

    const framePipeline = sharp(asset.filePath, { failOn: 'none', limitInputPixels: false })
      .rotate()
      .toColorspace('srgb')
      .extract({ left: cropLeft, top: cropTop, width: cropW, height: cropH })
      .resize(targetW, targetH, { fit: 'fill', kernel: sharp.kernel.lanczos3 });

    return { asset, leftPx, topPx, fw, fh, applyBorder, framePipeline };
  };

  const renderRawComposite = async (
    prepared: Awaited<ReturnType<typeof prepareFrame>>,
  ): Promise<sharp.OverlayOptions> => {
    let { data, info } = await prepared.framePipeline.removeAlpha().raw().toBuffer({ resolveWithObject: true });

    if (hasPhotoAdjustments(prepared.asset.adjustments)) {
      applyPhotoAdjustmentsToRgbBuffer(data, 3, prepared.asset.adjustments);
    }

    if (prepared.applyBorder) {
      const extended = await sharp(data, {
        raw: { width: info.width, height: info.height, channels: info.channels },
      })
        .extend({
          top: borderPx,
          bottom: borderPx,
          left: borderPx,
          right: borderPx,
          background: borderColor,
        })
        .raw()
        .toBuffer({ resolveWithObject: true });
      data = extended.data;
      info = extended.info;
    }

    return {
      input: data,
      raw: { width: info.width, height: info.height, channels: info.channels },
      left: prepared.leftPx,
      top: prepared.topPx,
    };
  };

  let composites: sharp.OverlayOptions[] = [];

  if (spread.frames.length === 1 && validFrames.length === 1) {
    const prepared = await prepareFrame(validFrames[0]);
    if (
      prepared.leftPx === 0 &&
      prepared.topPx === 0 &&
      prepared.fw === canvasW &&
      prepared.fh === canvasH &&
      !prepared.applyBorder
    ) {
      let directPipeline = prepared.framePipeline;
      if (hasPhotoAdjustments(prepared.asset.adjustments)) {
        const { data, info } = await directPipeline.removeAlpha().raw().toBuffer({ resolveWithObject: true });
        applyPhotoAdjustmentsToRgbBuffer(data, 3, prepared.asset.adjustments);
        directPipeline = sharp(data, {
          raw: { width: info.width, height: info.height, channels: 3 },
        });
      }
      await finalizeAndWrite(directPipeline);
      return { fileName, outPath, width: canvasW, height: canvasH };
    }
    composites = [await renderRawComposite(prepared)];
  } else if (validFrames.length > 0) {
    composites = await Promise.all(
      validFrames.map(async (frame) => {
        const prepared = await prepareFrame(frame);
        return renderRawComposite(prepared);
      }),
    );
  }

  let composer = sharp({
    create: {
      width: canvasW,
      height: canvasH,
      channels: 3,
      background: bg,
    },
  });
  if (composites.length > 0) {
    composer = composer.composite(composites);
  }

  await finalizeAndWrite(composer);
  return { fileName, outPath, width: canvasW, height: canvasH };
}

export async function writeExportManifestAndReadme(
  project: Project,
  manifest: Manifest,
  outDir: string,
): Promise<void> {
  const spec = project.albumSpec;
  const q = manifest.jpegQuality ?? spec.export.jpegQuality ?? 92;
  const subsampling = q >= 96 ? '4:4:4' : '4:2:0';
  const readme = [
    'VIVA ALBUMS — ARQUIVOS EXPORTADOS EM QUALIDADE MÁXIMA',
    '====================================================',
    `Álbum: ${project.name}`,
    `Tamanho: ${spec.name} (${spec.spreadWidthCM} x ${spec.spreadHeightCM} cm @ ${spec.dpi} DPI)`,
    `Lâminas: ${manifest.spreadCount} (${manifest.pageCount} páginas)`,
    `Formato: ${manifest.format.toUpperCase()} (${manifest.format === 'jpeg' ? `Qualidade ${q}%, ${subsampling}` : 'TIFF LZW sem perdas'})`,
    `Perfil de cor: ${manifest.iccProfile}`,
    `Gerado em: ${manifest.generatedAt}`,
    '',
    'ARQUIVOS:',
    ...manifest.files.map((f) => `  - ${f.name} (${f.px[0]}x${f.px[1]} px)`),
  ].join('\n');

  await Promise.all([
    fs.writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8'),
    fs.writeFile(path.join(outDir, 'README.txt'), readme, 'utf8'),
  ]);
}
