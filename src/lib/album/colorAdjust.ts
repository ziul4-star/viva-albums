import type { PhotoAdjustments } from './types';

export const DEFAULT_PHOTO_ADJUSTMENTS: Readonly<PhotoAdjustments> = Object.freeze({
  exposure: 0,
  highlights: 0,
  shadows: 0,
  contrast: 0,
  temperature: 0,
  saturation: 0,
});

function finiteOrZero(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function cleanZero(n: number): number {
  return n === 0 ? 0 : n;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function srgbToLinear(u: number): number {
  return u <= 0.04045 ? u / 12.92 : Math.pow((u + 0.055) / 1.055, 2.4);
}

function linearToSrgbUnclamped(lin: number): number {
  if (lin <= 0) return 0;
  return lin <= 0.0031308 ? lin * 12.92 : 1.055 * Math.pow(lin, 1 / 2.4) - 0.055;
}

/**
 * Clamps and rounds raw adjustment values to their valid ranges.
 */
export function clampPhotoAdjustments(raw?: Partial<PhotoAdjustments> | null): PhotoAdjustments {
  const exposure = cleanZero(
    Number((Math.round(clamp(finiteOrZero(raw?.exposure), -1.5, 1.5) * 20) / 20).toFixed(2)),
  );
  const highlights = cleanZero(Math.round(clamp(finiteOrZero(raw?.highlights), -50, 50)));
  const shadows = cleanZero(Math.round(clamp(finiteOrZero(raw?.shadows), -50, 50)));
  const contrast = cleanZero(Math.round(clamp(finiteOrZero(raw?.contrast), -50, 50)));
  const temperature = cleanZero(Math.round(clamp(finiteOrZero(raw?.temperature), -40, 40)));
  const saturation = cleanZero(Math.round(clamp(finiteOrZero(raw?.saturation), -100, 50)));
  return { exposure, highlights, shadows, contrast, temperature, saturation };
}

/**
 * Returns undefined when all 6 fields are 0 after clamping/rounding so .viva files stay clean.
 */
export function normalizePhotoAdjustments(
  raw?: Partial<PhotoAdjustments> | null,
): PhotoAdjustments | undefined {
  if (!raw) return undefined;
  const c = clampPhotoAdjustments(raw);
  if (
    c.exposure === 0 &&
    c.highlights === 0 &&
    c.shadows === 0 &&
    c.contrast === 0 &&
    c.temperature === 0 &&
    c.saturation === 0
  ) {
    return undefined;
  }
  return c;
}

export function hasPhotoAdjustments(adj?: Partial<PhotoAdjustments> | null): boolean {
  return normalizePhotoAdjustments(adj) !== undefined;
}

/**
 * Builds 256-entry sRGB LUTs (0..255) per RGB channel for tone & color temperature adjustments.
 */
export function buildChannelLuts(adj?: Partial<PhotoAdjustments> | null): {
  r: Uint8Array;
  g: Uint8Array;
  b: Uint8Array;
} {
  const r = new Uint8Array(256);
  const g = new Uint8Array(256);
  const b = new Uint8Array(256);

  const c = clampPhotoAdjustments(adj);
  const isIdentity =
    c.exposure === 0 &&
    c.highlights === 0 &&
    c.shadows === 0 &&
    c.contrast === 0 &&
    c.temperature === 0;

  if (isIdentity) {
    for (let i = 0; i < 256; i++) {
      r[i] = i;
      g[i] = i;
      b[i] = i;
    }
    return { r, g, b };
  }

  const expGain = c.exposure !== 0 ? Math.pow(2, c.exposure) : 1;
  const yMax = c.exposure > 0 ? linearToSrgbUnclamped(expGain) : 1;
  const rollThreshold = 0.85;
  const rollSlope = c.exposure > 0 ? (yMax - rollThreshold) / (1 - rollThreshold) : 1;

  const hNorm = c.highlights / 50;
  const sNorm = c.shadows / 50;
  const cNorm = c.contrast / 50;
  const contrastK = cNorm >= 0 ? cNorm * 0.7 : cNorm * 0.5;
  const tNorm = c.temperature / 40;

  for (let i = 0; i < 256; i++) {
    const u = i / 255;
    let v = u;

    // 1. Exposure with soft highlight roll-off above 0.85 to protect skies/dresses
    if (c.exposure > 0) {
      const yRaw = linearToSrgbUnclamped(srgbToLinear(u) * expGain);
      if (yRaw <= rollThreshold) {
        v = yRaw;
      } else {
        const x = clamp((yRaw - rollThreshold) / (yMax - rollThreshold), 0, 1);
        v = rollThreshold + (1 - rollThreshold) * ((rollSlope * x) / (1 + (rollSlope - 1) * x));
      }
    } else if (c.exposure < 0) {
      v = clamp(linearToSrgbUnclamped(srgbToLinear(u) * expGain), 0, 1);
    }

    // 2. Highlights recovery/boost using smoothstep(0.45, 1.0, v)
    if (hNorm !== 0) {
      v = clamp(v + hNorm * 0.24 * smoothstep(0.45, 1.0, v), 0, 1);
    }

    // 3. Shadows lift/deepen using (1 - smoothstep(0.0, 0.55, v)) while preserving pure black at 0
    if (sNorm !== 0) {
      const wShadow = 1 - smoothstep(0.0, 0.55, v);
      v = clamp(v + sNorm * 0.75 * v * wShadow, 0, 1);
    }

    // 4. Smooth S-curve contrast centered at 0.5
    if (contrastK !== 0) {
      const sDelta = v * (1 - v) * (2 * v - 1);
      v = clamp(v + contrastK * sDelta, 0, 1);
    }

    // 5. Color temperature shifting R and B oppositely with subtle G adjustment and endpoint protection
    let rv = v;
    let gv = v;
    let bv = v;
    if (tNorm !== 0) {
      const midProtection = 4 * v * (1 - v);
      rv = clamp(v + tNorm * 0.1 * midProtection, 0, 1);
      gv = clamp(v + tNorm * 0.02 * midProtection, 0, 1);
      bv = clamp(v - tNorm * 0.11 * midProtection, 0, 1);
    }

    r[i] = Math.round(rv * 255);
    g[i] = Math.round(gv * 255);
    b[i] = Math.round(bv * 255);
  }

  return { r, g, b };
}

function sampleLut65(lut: Uint8Array): string {
  const parts: string[] = new Array(65);
  for (let k = 0; k < 65; k++) {
    const pos = (k * 255) / 64;
    const lo = Math.floor(pos);
    const hi = Math.min(255, lo + 1);
    const frac = pos - lo;
    const val = lut[lo] * (1 - frac) + lut[hi] * frac;
    parts[k] = (val / 255).toFixed(4);
  }
  return parts.join(' ');
}

/**
 * Generates 65-point SVG <feFunc*> table strings and <feColorMatrix type="saturate"> value
 * for 60fps sRGB live preview filtering.
 */
export function buildSvgFilterTables(adj?: Partial<PhotoAdjustments> | null): {
  tableR: string;
  tableG: string;
  tableB: string;
  saturate: number;
} {
  const c = clampPhotoAdjustments(adj);
  const luts = buildChannelLuts(c);
  return {
    tableR: sampleLut65(luts.r),
    tableG: sampleLut65(luts.g),
    tableB: sampleLut65(luts.b),
    saturate: Math.max(0, 1 + c.saturation / 100),
  };
}

/**
 * Applies channel LUTs + W3C SVG feColorMatrix type="saturate" (weights 0.213, 0.715, 0.072)
 * in-place on an RGB or RGBA buffer.
 */
export function applyPhotoAdjustmentsToRgbBuffer(
  data: Uint8Array | Uint8ClampedArray,
  channels: 3 | 4,
  adj?: Partial<PhotoAdjustments> | null,
): void {
  const norm = normalizePhotoAdjustments(adj);
  if (!norm) return;

  const luts = buildChannelLuts(norm);
  const s = Math.max(0, 1 + norm.saturation / 100);
  const applySat = s !== 1;

  // W3C SVG feColorMatrix type="saturate" coefficients
  const m00 = 0.213 + 0.787 * s;
  const m01 = 0.715 - 0.715 * s;
  const m02 = 0.072 - 0.072 * s;
  const m10 = 0.213 - 0.213 * s;
  const m11 = 0.715 + 0.285 * s;
  const m12 = 0.072 - 0.072 * s;
  const m20 = 0.213 - 0.213 * s;
  const m21 = 0.715 - 0.715 * s;
  const m22 = 0.072 + 0.928 * s;

  const { r: lutR, g: lutG, b: lutB } = luts;
  const len = data.length;

  for (let i = 0; i + 2 < len; i += channels) {
    const r0 = lutR[data[i]];
    const g0 = lutG[data[i + 1]];
    const b0 = lutB[data[i + 2]];

    if (!applySat) {
      data[i] = r0;
      data[i + 1] = g0;
      data[i + 2] = b0;
    } else {
      const r1 = Math.round(clamp(m00 * r0 + m01 * g0 + m02 * b0, 0, 255));
      const g1 = Math.round(clamp(m10 * r0 + m11 * g0 + m12 * b0, 0, 255));
      const b1 = Math.round(clamp(m20 * r0 + m21 * g0 + m22 * b0, 0, 255));
      data[i] = r1;
      data[i + 1] = g1;
      data[i + 2] = b1;
    }
  }
}

interface TrimmedStats {
  luma: number;
  chroma: number;
}

function measureTrimmedStats(
  rgba: Uint8Array | Uint8ClampedArray,
  luts?: { r: Uint8Array; g: Uint8Array; b: Uint8Array },
): TrimmedStats {
  const pixelCount = Math.floor(rgba.length / 4);
  if (pixelCount <= 0) return { luma: 0, chroma: 0 };

  const lumas = new Float32Array(pixelCount);
  const chromas = new Float32Array(pixelCount);
  const indices = new Int32Array(pixelCount);

  let valid = 0;
  for (let p = 0; p < pixelCount; p++) {
    const off = p * 4;
    if (rgba[off + 3] === 0) continue;
    const r = luts ? luts.r[rgba[off]] : rgba[off];
    const g = luts ? luts.g[rgba[off + 1]] : rgba[off + 1];
    const b = luts ? luts.b[rgba[off + 2]] : rgba[off + 2];
    lumas[valid] = 0.213 * r + 0.715 * g + 0.072 * b;
    chromas[valid] = (r - b) / (r + g + b + 1);
    indices[valid] = valid;
    valid++;
  }

  if (valid === 0) return { luma: 0, chroma: 0 };

  const activeIndices = indices.subarray(0, valid);
  activeIndices.sort((a, b) => lumas[a] - lumas[b]);

  // Central 80% (trim darkest 10% and brightest 10%)
  let lo = Math.floor(valid * 0.1);
  let hi = Math.ceil(valid * 0.9);
  if (hi <= lo) {
    lo = 0;
    hi = valid;
  }

  let sumLuma = 0;
  let sumChroma = 0;
  const count = hi - lo;
  for (let k = lo; k < hi; k++) {
    const idx = activeIndices[k];
    sumLuma += lumas[idx];
    sumChroma += chromas[idx];
  }

  return {
    luma: sumLuma / count,
    chroma: sumChroma / count,
  };
}

/**
 * Estimates target { exposure, temperature } so targetRgba matches referenceRgba
 * (after applying referenceAdj to a copy of referenceRgba).
 */
export function computeMatchExposureDelta(
  targetRgba: Uint8Array | Uint8ClampedArray,
  referenceRgba: Uint8Array | Uint8ClampedArray,
  referenceAdj?: Partial<PhotoAdjustments> | null,
): { exposure: number; temperature: number } {
  if (targetRgba.length < 4 || referenceRgba.length < 4) {
    return { exposure: 0, temperature: 0 };
  }

  const refCopy = new Uint8Array(referenceRgba);
  applyPhotoAdjustmentsToRgbBuffer(refCopy, 4, referenceAdj);
  const refStats = measureTrimmedStats(refCopy);

  // Binary search exposure in [-1.25, +1.25] EV
  let lo = -1.25;
  let hi = 1.25;
  for (let iter = 0; iter < 18; iter++) {
    const mid = (lo + hi) / 2;
    const luts = buildChannelLuts({ exposure: mid });
    const stats = measureTrimmedStats(targetRgba, luts);
    if (stats.luma < refStats.luma) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const rawEv = (lo + hi) / 2;
  const exposure = cleanZero(
    Number((Math.round(clamp(rawEv, -1.25, 1.25) * 20) / 20).toFixed(2)),
  );

  // Measure target chromatic ratio after applying the resolved exposure
  const expLuts = buildChannelLuts({ exposure });
  const targetAfterExp = measureTrimmedStats(targetRgba, expLuts);
  const chromaDiff = refStats.chroma - targetAfterExp.chroma;
  const temperature = cleanZero(Math.round(clamp(chromaDiff * 140, -20, 20)));

  return { exposure, temperature };
}
