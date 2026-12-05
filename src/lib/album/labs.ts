// ILLUSTRATIVE lab profiles — every value here is [VERIFICAR] (§0.7, §5.1).
// Generic lab names on purpose: never attach real lab names to unverified specs.
import type { AlbumSpec } from './types';

/** FNV-1a 32-bit, two seeds → 16 hex chars. Non-cryptographic content hash. */
export function hashString(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`;
}

export function computeSpecHash(spec: AlbumSpec): string {
  const rest: Partial<AlbumSpec> = { ...spec };
  delete rest.specHash;
  return hashString(stableStringify(rest));
}

const base = {
  dpi: 300,
  source: 'manual' as const,
  labApproved: false,
  lastValidated: null,
};

const RAW: AlbumSpec[] = [
  {
    ...base,
    id: 'example_flushmount_12x12',
    labName: 'Laboratório Exemplo (US)',
    productName: 'Flushmount 12×12"',
    region: 'US',
    page: { widthMM: 304.8, heightMM: 304.8 },
    bleedMM: 3,
    safeZoneMM: 6,
    pages: { min: 20, max: 80, step: 2 },
    binding: 'layflat',
    foldBandMM: 12,
    cover: {
      type: 'photo_wrap',
      boardWidthMM: 304.8,
      boardHeightMM: 304.8,
      spineTable: [
        [20, 8],
        [40, 14],
        [60, 18],
        [80, 24],
      ],
      wrapMM: 15,
      hingeMM: 3,
      imprint: { positions: ['spine'], maxChars: 40 },
    },
    export: { format: 'jpeg', jpegQuality: 95, iccProfile: 'sRGB', layout: 'spread', fileNameTemplate: '{album}_{index:02}_{kind}.{ext}' },
    source: 'public_spec',
  },
  {
    ...base,
    id: 'example_layflat_30x30_br',
    labName: 'Laboratório Exemplo A (BR)',
    productName: 'Lay-flat 30×30 cm',
    region: 'BR',
    page: { widthMM: 300, heightMM: 300 },
    bleedMM: 3,
    safeZoneMM: 8,
    pages: { min: 20, max: 60, step: 2 },
    binding: 'layflat',
    foldBandMM: 12,
    cover: {
      type: 'photo_wrap',
      boardWidthMM: 303,
      boardHeightMM: 303,
      spineTable: [
        [20, 9],
        [40, 15],
        [60, 21],
      ],
      wrapMM: 18,
      hingeMM: 4,
    },
    export: { format: 'jpeg', jpegQuality: 95, iccProfile: 'sRGB', layout: 'spread', fileNameTemplate: '{album}_{index:02}_{kind}.{ext}' },
  },
  {
    ...base,
    id: 'example_layflat_30x20_br',
    labName: 'Laboratório Exemplo A (BR)',
    productName: 'Lay-flat 30×20 cm (paisagem)',
    region: 'BR',
    page: { widthMM: 300, heightMM: 200 },
    bleedMM: 3,
    safeZoneMM: 8,
    pages: { min: 20, max: 50, step: 2 },
    binding: 'layflat',
    foldBandMM: 12,
    cover: {
      type: 'photo_wrap',
      boardWidthMM: 303,
      boardHeightMM: 203,
      spineTable: [
        [20, 9],
        [50, 17],
      ],
      wrapMM: 18,
      hingeMM: 4,
    },
    export: { format: 'jpeg', jpegQuality: 95, iccProfile: 'sRGB', layout: 'spread', fileNameTemplate: '{album}_{index:02}_{kind}.{ext}' },
  },
  {
    ...base,
    id: 'example_standard_20x25_br',
    labName: 'Laboratório Exemplo B (BR)',
    productName: 'Fotolivro 20×25 cm (retrato, encadernação comum)',
    region: 'BR',
    page: { widthMM: 200, heightMM: 250 },
    bleedMM: 5,
    safeZoneMM: 10,
    pages: { min: 24, max: 80, step: 4 },
    binding: 'standard',
    foldBandMM: 24,
    cover: { type: 'material', boardWidthMM: 205, boardHeightMM: 255, spineTable: [], wrapMM: 0, hingeMM: 0 },
    export: { format: 'jpeg', jpegQuality: 92, iccProfile: 'sRGB', layout: 'single_pages', fileNameTemplate: '{album}_p{index:03}.{ext}' },
  },
  {
    ...base,
    id: 'example_layflat_25x25_br',
    labName: 'Laboratório Exemplo C (BR)',
    productName: 'Lay-flat 25×25 cm',
    region: 'BR',
    page: { widthMM: 250, heightMM: 250 },
    bleedMM: 4,
    safeZoneMM: 8,
    pages: { min: 20, max: 80, step: 2 },
    binding: 'layflat',
    foldBandMM: 10,
    cover: {
      type: 'photo_wrap',
      boardWidthMM: 252,
      boardHeightMM: 252,
      spineTable: [
        [20, 8],
        [50, 15],
        [80, 22],
      ],
      wrapMM: 16,
      hingeMM: 3,
    },
    export: { format: 'tiff', iccProfile: 'AdobeRGB1998', layout: 'spread', fileNameTemplate: '{index:02}_{kind}.{ext}' },
  },
  {
    ...base,
    id: 'example_flushmount_10x10',
    labName: 'Laboratório Exemplo (US)',
    productName: 'Flushmount 10×10"',
    region: 'US',
    page: { widthMM: 254, heightMM: 254 },
    bleedMM: 3,
    safeZoneMM: 6,
    pages: { min: 20, max: 60, step: 2 },
    binding: 'layflat',
    foldBandMM: 12,
    cover: {
      type: 'photo_wrap',
      boardWidthMM: 254,
      boardHeightMM: 254,
      spineTable: [
        [20, 7],
        [40, 12],
        [60, 16],
      ],
      wrapMM: 15,
      hingeMM: 3,
    },
    export: { format: 'jpeg', jpegQuality: 95, iccProfile: 'sRGB', layout: 'spread', fileNameTemplate: '{album}_{index:02}_{kind}.{ext}' },
  },
];

export const DEFAULT_LAB_PROFILES: AlbumSpec[] = RAW.map((s) => ({ ...s, specHash: computeSpecHash(s) }));
export const DEFAULT_LAB_ID = 'example_layflat_30x30_br';
