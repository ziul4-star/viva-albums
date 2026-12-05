// JPEG export pipeline, bleed extension math (§0.4, §5.2, §8.4, §12) and ZIP packager.
import type { ImageAsset, MM, Project, Rect, Spread } from './types';
import { bleedEdges, cropWindow, geometryFor, imageSrc } from './geometry';
import type { Manifest, ManifestFile } from './validate';

export type ExportResolutionMode = 'print' | 'hd';

export interface ExtendedFrameMM {
  xMM: MM;
  yMM: MM;
  wMM: MM;
  hMM: MM;
  exportWMM: MM;
  exportHMM: MM;
  aspect: number;
  edges: { left: boolean; top: boolean; right: boolean; bottom: boolean };
}

/**
 * §0.4 — Maps a trim-normalized frame rect (0..1) into export-canvas millimetres
 * (including bleed/wrap on all 4 sides) and extends any edge touching the trim boundary
 * all the way to the outer bleed edge.
 */
export function resolveExportFrameRectMM(
  rect: Rect,
  g: { trimW: MM; trimH: MM; bleed: MM },
): ExtendedFrameMM {
  const exportWMM = g.trimW + 2 * g.bleed;
  const exportHMM = g.trimH + 2 * g.bleed;
  const edges = bleedEdges(rect);
  const x0 = edges.left ? 0 : g.bleed + rect.x * g.trimW;
  const y0 = edges.top ? 0 : g.bleed + rect.y * g.trimH;
  const x1 = edges.right ? exportWMM : g.bleed + (rect.x + rect.w) * g.trimW;
  const y1 = edges.bottom ? exportHMM : g.bleed + (rect.y + rect.h) * g.trimH;
  const wMM = Math.max(1e-6, x1 - x0);
  const hMM = Math.max(1e-6, y1 - y0);
  return {
    xMM: x0,
    yMM: y0,
    wMM,
    hMM,
    exportWMM,
    exportHMM,
    aspect: wMM / hMM,
    edges,
  };
}

/**
 * Computes the pixel dimensions for export rendering.
 * - 'print': full lab resolution (e.g. 300 DPI -> 7271×3671 px)
 * - 'hd': high-definition proof/fast export capped at 2560 px on the longest side
 */
export function resolveExportCanvasDimensions(
  targetPx: [number, number],
  mode: ExportResolutionMode,
): [number, number] {
  const [w, h] = targetPx;
  if (mode === 'print') {
    return [Math.max(1, Math.round(w)), Math.max(1, Math.round(h))];
  }
  const maxSide = 2560;
  const longest = Math.max(w, h, 1);
  const scale = Math.min(1, maxSide / longest);
  return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
}

// ------------------------------------------------------------------ SHA-256 & ZIP

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/**
 * Pure TypeScript ZIP builder (STORE mode, since JPEGs are already compressed).
 * Compatible with macOS Archive Utility, Windows Explorer, and Linux unzip.
 */
export function buildZipArchive(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const prepared = entries.map((e) => {
    const nameBytes = encoder.encode(e.name);
    const crc = crc32(e.data);
    return { nameBytes, data: e.data, crc };
  });

  let localSize = 0;
  let centralSize = 0;
  for (const p of prepared) {
    localSize += 30 + p.nameBytes.length + p.data.length;
    centralSize += 46 + p.nameBytes.length;
  }
  const totalSize = localSize + centralSize + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  let offset = 0;
  const localOffsets: number[] = [];

  for (const p of prepared) {
    localOffsets.push(offset);
    view.setUint32(offset, 0x04034b50, true); // Local file header signature
    view.setUint16(offset + 4, 20, true); // Version needed to extract (2.0)
    view.setUint16(offset + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(offset + 8, 0, true); // Compression method: 0 (STORE)
    view.setUint16(offset + 10, 0, true); // Last mod file time
    view.setUint16(offset + 12, 0x5421, true); // Last mod file date
    view.setUint32(offset + 14, p.crc, true); // CRC-32
    view.setUint32(offset + 18, p.data.length, true); // Compressed size
    view.setUint32(offset + 22, p.data.length, true); // Uncompressed size
    view.setUint16(offset + 26, p.nameBytes.length, true); // File name length
    view.setUint16(offset + 28, 0, true); // Extra field length
    out.set(p.nameBytes, offset + 30);
    out.set(p.data, offset + 30 + p.nameBytes.length);
    offset += 30 + p.nameBytes.length + p.data.length;
  }

  const centralStart = offset;
  for (let i = 0; i < prepared.length; i++) {
    const p = prepared[i];
    view.setUint32(offset, 0x02014b50, true); // Central directory file header signature
    view.setUint16(offset + 4, 20, true); // Version made by
    view.setUint16(offset + 6, 20, true); // Version needed to extract
    view.setUint16(offset + 8, 0x0800, true); // UTF-8 filename flag
    view.setUint16(offset + 10, 0, true); // Compression method: 0 (STORE)
    view.setUint16(offset + 12, 0, true); // Last mod file time
    view.setUint16(offset + 14, 0x5421, true); // Last mod file date
    view.setUint32(offset + 16, p.crc, true); // CRC-32
    view.setUint32(offset + 20, p.data.length, true); // Compressed size
    view.setUint32(offset + 24, p.data.length, true); // Uncompressed size
    view.setUint16(offset + 28, p.nameBytes.length, true); // File name length
    view.setUint16(offset + 30, 0, true); // Extra field length
    view.setUint16(offset + 32, 0, true); // File comment length
    view.setUint16(offset + 34, 0, true); // Disk number start
    view.setUint16(offset + 36, 0, true); // Internal file attributes
    view.setUint32(offset + 38, 0, true); // External file attributes
    view.setUint32(offset + 42, localOffsets[i], true); // Relative offset of local header
    out.set(p.nameBytes, offset + 46);
    offset += 46 + p.nameBytes.length;
  }

  const centralLength = offset - centralStart;
  view.setUint32(offset, 0x06054b50, true); // End of central directory signature
  view.setUint16(offset + 4, 0, true); // Number of this disk
  view.setUint16(offset + 6, 0, true); // Disk where central directory starts
  view.setUint16(offset + 8, prepared.length, true); // Number of central directory records on this disk
  view.setUint16(offset + 10, prepared.length, true); // Total number of central directory records
  view.setUint32(offset + 12, centralLength, true); // Size of central directory
  view.setUint32(offset + 16, centralStart, true); // Offset of start of central directory
  view.setUint16(offset + 20, 0, true); // Comment length

  return out;
}

export function buildExportReadme(project: Project, manifest: Manifest, mode: ExportResolutionMode): string {
  const spec = project.albumSpec;
  const lines = [
    `LÂMINA — PACOTE DE EXPORTAÇÃO PARA LABORATÓRIO`,
    `==============================================`,
    ``,
    `Álbum: ${project.name} (${manifest.album})`,
    `Gerado em: ${manifest.generatedAt}`,
    `Perfil: ${spec.productName} — ${spec.labName} (${spec.region})`,
    `Encadernação: ${spec.binding === 'layflat' ? 'Lay-flat' : 'Standard'}`,
    `Páginas: ${manifest.pageCount} (${manifest.spreadCount} spreads)`,
    `Sangria (bleed): ${spec.bleedMM} mm | Safe zone: ${spec.safeZoneMM} mm`,
    `Perfil de cor (alvo): ${spec.export.iccProfile}`,
    `Modo de resolução renderizado: ${mode === 'print' ? `Impressão Final (${spec.dpi} DPI)` : 'Alta Definição Rápida (máx. 2560 px)'}`,
    `Qualidade JPEG: ${spec.export.jpegQuality ?? 95}`,
    ``,
    `ARQUIVOS (${manifest.files.length}):`,
    ...manifest.files.map(
      (f) =>
        `  - ${f.name} | ${f.px[0]}×${f.px[1]} px${f.spineMM !== undefined ? ` | lombada ${f.spineMM} mm` : ''}${f.sha256 ? ` | sha256: ${f.sha256}` : ''}`,
    ),
    ``,
    `VALIDAÇÃO:`,
    `  Erros: ${manifest.validation.errors} | Avisos: ${manifest.validation.warnings}`,
    ...(manifest.overrides.length ? [`  Overrides reconhecidos pelo autor: ${manifest.overrides.join(', ')}`] : []),
    ``,
  ];
  return lines.join('\n');
}

// ------------------------------------------------------------------ Browser Canvas Renderer & Cache Recovery

const CACHE_NAME = 'lamina-previews-v1';
const sessionUploadBlobs = new Map<string, Blob>();
const healedMaxWidths = new Map<string, number>();

export async function cacheUploadedPreview(fingerprint: string, fullOrL2: Blob, l1?: Blob, l0?: Blob): Promise<void> {
  sessionUploadBlobs.set(fingerprint, fullOrL2);
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cache = await window.caches.open(CACHE_NAME);
    const fp = encodeURIComponent(fingerprint);
    await cache.put(`/api/previews/${fp}/2`, new Response(fullOrL2, { headers: { 'Content-Type': fullOrL2.type || 'image/jpeg' } }));
    if (l1) await cache.put(`/api/previews/${fp}/1`, new Response(l1, { headers: { 'Content-Type': l1.type || 'image/jpeg' } }));
    if (l0) await cache.put(`/api/previews/${fp}/0`, new Response(l0, { headers: { 'Content-Type': l0.type || 'image/jpeg' } }));
  } catch {
    // Ignore CacheStorage quota or security errors
  }
}

function loadImgFromUrl(url: string, useCors: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    if (useCors) el.crossOrigin = 'anonymous';
    el.onload = () => {
      if (el.naturalWidth > 0 && el.naturalHeight > 0) resolve(el);
      else reject(new Error(`Imagem vazia: ${url}`));
    };
    el.onerror = () => reject(new Error(`Falha ao carregar: ${url}`));
    el.src = url;
  });
}

async function loadImgFromBlob(blob: Blob): Promise<HTMLImageElement> {
  const objUrl = URL.createObjectURL(blob);
  try {
    return await loadImgFromUrl(objUrl, false);
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

function findLoadedDomImage(fingerprint: string): HTMLImageElement | null {
  if (typeof document === 'undefined') return null;
  const token = `/api/previews/${encodeURIComponent(fingerprint)}/`;
  const imgs = Array.from(document.querySelectorAll('img'));
  let best: HTMLImageElement | null = null;
  for (const img of imgs) {
    if (img.src.includes(token) && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      if (!best || img.naturalWidth > best.naturalWidth) {
        best = img;
      }
    }
  }
  return best;
}

/**
 * When a preview is available in the browser's HTTP cache or DOM (levels 0/1/2),
 * sync it to /api/previews if a higher resolution is found so the server's disk store is healed.
 */
export function healServerPreviewFromElement(fingerprint: string, el: HTMLImageElement): void {
  if (typeof document === 'undefined' || !el.naturalWidth || !el.naturalHeight) return;
  const prevW = healedMaxWidths.get(fingerprint) ?? 0;
  if (el.naturalWidth <= prevW) return;
  healedMaxWidths.set(fingerprint, el.naturalWidth);
  void (async () => {
    try {
      const c = document.createElement('canvas');
      c.width = el.naturalWidth;
      c.height = el.naturalHeight;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(el, 0, 0);
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.9));
      if (!blob) return;
      await cacheUploadedPreview(fingerprint, blob);
      const fd = new FormData();
      fd.set('fingerprint', fingerprint);
      fd.set('l0', blob, 'l0.jpg');
      fd.set('l1', blob, 'l1.jpg');
      fd.set('l2', blob, 'l2.jpg');
      await fetch('/api/previews', { method: 'POST', body: fd });
    } catch {
      healedMaxWidths.set(fingerprint, prevW);
    }
  })();
}

export async function loadDrawableImage(img: ImageAsset): Promise<HTMLImageElement> {
  // 1. Check in-memory session blob first
  const memBlob = sessionUploadBlobs.get(img.fingerprint);
  if (memBlob) {
    try {
      return await loadImgFromBlob(memBlob);
    } catch {
      // Continue to next source
    }
  }

  // 2. Check browser CacheStorage
  if (typeof window !== 'undefined' && 'caches' in window && img.source.kind === 'upload') {
    try {
      const cache = await window.caches.open(CACHE_NAME);
      const fp = encodeURIComponent(img.fingerprint);
      for (const lv of [2, 1, 0]) {
        const hit = await cache.match(`/api/previews/${fp}/${lv}`);
        if (hit) {
          const blob = await hit.blob();
          if (blob.size > 0) return await loadImgFromBlob(blob);
        }
      }
    } catch {
      // Continue to network/HTTP cache
    }
  }

  // 3. Handle Pexels stock photos via same-origin CORS-safe proxy
  if (img.source.kind === 'pexels') {
    for (const lv of [2, 1, 0] as const) {
      const raw = imageSrc(img, lv);
      try {
        return await loadImgFromUrl(`/api/image-proxy?url=${encodeURIComponent(raw)}`, false);
      } catch {
        // Try next level or direct URL
      }
    }
    return await loadImgFromUrl(imageSrc(img, 2), true);
  }

  // 4. Handle synthetic SVG fixtures (same-origin)
  if (img.source.kind === 'fixture') {
    return await loadImgFromUrl(imageSrc(img, 2), false);
  }

  // 5. Handle uploaded photos:
  //    CRITICAL: Do NOT set crossOrigin='anonymous' on same-origin /api/previews/* URLs!
  //    Same-origin images never taint Canvas 2D, and omitting crossOrigin allows the browser
  //    to reuse the immutable HTTP cache entries already loaded by <img> in SpreadView & Tray.
  const domImg = findLoadedDomImage(img.fingerprint);
  for (const lv of [2, 1, 0] as const) {
    try {
      const el = await loadImgFromUrl(imageSrc(img, lv), false);
      if (lv < 2) {
        healServerPreviewFromElement(img.fingerprint, el);
      }
      return el;
    } catch {
      // Try next level (1 -> 0) which may be in the browser HTTP cache
    }
  }

  // 6. Final fallback: if an <img> for this fingerprint is already decoded in the live DOM, use it!
  if (domImg) {
    healServerPreviewFromElement(img.fingerprint, domImg);
    return domImg;
  }

  throw new Error(`Falha ao carregar imagem: ${img.path}`);
}

/**
 * Checks whether all images placed in the project (cover + spreads) can be loaded for export.
 * Returns the list of ImageAssets whose previews could not be found in server or browser cache.
 */
export async function checkMissingProjectImages(project: Project): Promise<ImageAsset[]> {
  const usedIds = new Set<string>();
  for (const f of project.cover.frames) if (f.imageId) usedIds.add(f.imageId);
  for (const s of project.spreads) for (const f of s.frames) if (f.imageId) usedIds.add(f.imageId);

  const missing: ImageAsset[] = [];
  await Promise.all(
    Array.from(usedIds).map(async (id) => {
      const asset = project.images[id];
      if (!asset) return;
      try {
        await loadDrawableImage(asset);
      } catch {
        missing.push(asset);
      }
    }),
  );
  return missing;
}

/**
 * Renders a full spread (or cover) onto an HTMLCanvasElement including 4-sided bleed extension.
 */
export async function renderSpreadToCanvas(
  project: Project,
  spread: Spread,
  fullPx: [number, number],
  mode: ExportResolutionMode,
): Promise<HTMLCanvasElement> {
  const [canvasW, canvasH] = resolveExportCanvasDimensions(fullPx, mode);
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto Canvas 2D indisponível neste navegador.');

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const bg = spread.background?.color ?? project.settings.background.color ?? '#ffffff';
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvasW, canvasH);

  const g = geometryFor(project, spread);
  const exportWMM = g.trimW + 2 * g.bleed;
  const exportHMM = g.trimH + 2 * g.bleed;

  // Load all required images in parallel
  const loaded = new Map<string, HTMLImageElement>();
  const missingNames: string[] = [];
  await Promise.all(
    spread.frames.map(async (f) => {
      if (!f.imageId) return;
      const asset = project.images[f.imageId];
      if (!asset || loaded.has(asset.id)) return;
      try {
        const el = await loadDrawableImage(asset);
        loaded.set(asset.id, el);
      } catch {
        missingNames.push(asset.path);
      }
    }),
  );
  if (missingNames.length > 0) {
    throw new Error(
      `Prévia ausente para ${missingNames.slice(0, 3).join(', ')}${missingNames.length > 3 ? ` (+${missingNames.length - 3})` : ''}. Clique em "Religar arquivos das fotos" acima para restaurar as imagens antes de exportar.`,
    );
  }

  for (const frame of spread.frames) {
    const ext = resolveExportFrameRectMM(frame.rect, g);
    const fx = (ext.xMM / exportWMM) * canvasW;
    const fy = (ext.yMM / exportHMM) * canvasH;
    const fw = (ext.wMM / exportWMM) * canvasW;
    const fh = (ext.hMM / exportHMM) * canvasH;

    ctx.save();
    ctx.beginPath();
    ctx.rect(fx, fy, fw, fh);
    ctx.clip();

    const asset = frame.imageId ? project.images[frame.imageId] : undefined;
    const drawable = asset ? loaded.get(asset.id) : undefined;

    if (asset && drawable) {
      const win = cropWindow(frame.crop, asset.aspect, ext.aspect);
      const drawW = fw / Math.max(1e-9, win.w);
      const drawH = fh / Math.max(1e-9, win.h);
      const drawX = fx - (win.x / Math.max(1e-9, win.w)) * fw;
      const drawY = fy - (win.y / Math.max(1e-9, win.h)) * fh;
      ctx.drawImage(drawable, drawX, drawY, drawW, drawH);
    } else {
      ctx.fillStyle = '#e5e5e5';
      ctx.fillRect(fx, fy, fw, fh);
    }

    ctx.restore();
  }

  return canvas;
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const q = Math.max(0.5, Math.min(1, quality / 100));
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Falha ao codificar JPEG no navegador.'))),
      'image/jpeg',
      q,
    );
  });
}

export interface RenderedExportFile {
  name: string;
  blob: Blob;
  bytes: Uint8Array;
  sha256: string;
  px: [number, number];
}

/**
 * Renders a single ManifestFile ('cover', 'spread', or single 'page') to JPEG bytes + SHA-256.
 */
export async function renderManifestFileToJpeg(
  project: Project,
  file: ManifestFile,
  mode: ExportResolutionMode,
): Promise<RenderedExportFile> {
  const spec = project.albumSpec;
  const quality = spec.export.jpegQuality ?? 95;

  if (file.kind === 'cover') {
    const canvas = await renderSpreadToCanvas(project, project.cover, file.px, mode);
    const blob = await canvasToJpegBlob(canvas, quality);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const sha256 = await sha256Hex(bytes);
    return { name: file.name, blob, bytes, sha256, px: [canvas.width, canvas.height] };
  }

  if (file.kind === 'spread') {
    const idx = Math.max(0, (file.index ?? 1) - 1);
    const spread = project.spreads[idx];
    if (!spread) throw new Error(`Spread ${idx + 1} não encontrado.`);
    const canvas = await renderSpreadToCanvas(project, spread, file.px, mode);
    const blob = await canvasToJpegBlob(canvas, quality);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const sha256 = await sha256Hex(bytes);
    return { name: file.name, blob, bytes, sha256, px: [canvas.width, canvas.height] };
  }

  // file.kind === 'page' (single_pages layout: left or right page extracted with 4-sided bleed)
  const pageIndex = Math.max(1, file.index ?? 1);
  const spreadIdx = Math.floor((pageIndex - 1) / 2);
  const isRight = (pageIndex - 1) % 2 === 1;
  const spread = project.spreads[spreadIdx];
  if (!spread) throw new Error(`Spread para página ${pageIndex} não encontrado.`);

  const spreadWMM = 2 * spec.page.widthMM + 2 * spec.bleedMM;
  const pageWMM = spec.page.widthMM + 2 * spec.bleedMM;
  const [pageCanvasW, pageCanvasH] = resolveExportCanvasDimensions(file.px, mode);
  const fullSpreadW = Math.max(1, Math.round((pageCanvasW * spreadWMM) / pageWMM));
  const spreadCanvas = await renderSpreadToCanvas(project, spread, [fullSpreadW, pageCanvasH], 'print');

  const pageCanvas = document.createElement('canvas');
  pageCanvas.width = pageCanvasW;
  pageCanvas.height = pageCanvasH;
  const pctx = pageCanvas.getContext('2d');
  if (!pctx) throw new Error('Contexto Canvas 2D indisponível.');

  const srcX = isRight ? spreadCanvas.width - pageCanvasW : 0;
  pctx.drawImage(spreadCanvas, srcX, 0, pageCanvasW, pageCanvasH, 0, 0, pageCanvasW, pageCanvasH);

  const blob = await canvasToJpegBlob(pageCanvas, quality);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const sha256 = await sha256Hex(bytes);
  return { name: file.name, blob, bytes, sha256, px: [pageCanvas.width, pageCanvas.height] };
}
