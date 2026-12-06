import type { AlbumPresetId, AlbumSpec, AutoBuildRule } from './types';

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

const RAW_PRESETS: AlbumSpec[] = [
  {
    id: 'preset_15x21',
    name: '15x21',
    label: '15x21 — 42,5 × 15,2 cm (300 DPI)',
    spreadWidthCM: 42.5,
    spreadHeightCM: 15.2,
    page: { widthMM: 212.5, heightMM: 152 },
    bleedMM: 0,
    safeZoneMM: 0,
    dpi: 300,
    binding: 'layflat',
    foldBandMM: 6,
    startsWith: 'full_spread',
    endsWith: 'full_spread',
    includeFullSpread: true,
    autoBuildRule: 'two_per_spread',
    export: {
      format: 'jpeg',
      jpegQuality: 92,
      iccProfile: 'sRGB',
      layout: 'spread',
      fileNameTemplate: '{album}_{index:02}.{ext}',
    },
  },
  {
    id: 'preset_20x30',
    name: '20x30',
    label: '20x30 — 60 × 20 cm (300 DPI)',
    spreadWidthCM: 60,
    spreadHeightCM: 20,
    page: { widthMM: 300, heightMM: 200 },
    bleedMM: 0,
    safeZoneMM: 0,
    dpi: 300,
    binding: 'layflat',
    foldBandMM: 8,
    startsWith: 'full_spread',
    endsWith: 'full_spread',
    includeFullSpread: true,
    autoBuildRule: 'two_per_spread',
    export: {
      format: 'jpeg',
      jpegQuality: 92,
      iccProfile: 'sRGB',
      layout: 'spread',
      fileNameTemplate: '{album}_{index:02}.{ext}',
    },
  },
  {
    id: 'preset_30x30',
    name: '30x30',
    label: '30x30 — 60 × 28 cm (300 DPI)',
    spreadWidthCM: 60,
    spreadHeightCM: 28,
    page: { widthMM: 300, heightMM: 280 },
    bleedMM: 0,
    safeZoneMM: 0,
    dpi: 300,
    binding: 'layflat',
    foldBandMM: 8,
    startsWith: 'full_spread',
    endsWith: 'full_spread',
    includeFullSpread: true,
    autoBuildRule: 'alternating_1_2',
    export: {
      format: 'jpeg',
      jpegQuality: 92,
      iccProfile: 'sRGB',
      layout: 'spread',
      fileNameTemplate: '{album}_{index:02}.{ext}',
    },
  },
];

export const ALBUM_PRESETS: AlbumSpec[] = RAW_PRESETS.map((s) => ({
  ...s,
  specHash: computeSpecHash(s),
}));

export const DEFAULT_PRESET_ID: AlbumPresetId = 'preset_30x30';

export function getPresetById(id: string | undefined | null): AlbumSpec {
  return ALBUM_PRESETS.find((p) => p.id === id) ?? ALBUM_PRESETS[2];
}

function clampDim(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return value < min ? min : value > max ? max : value;
}

export function buildCustomSpec(opts: {
  name?: string;
  spreadWidthCM: number;
  spreadHeightCM: number;
  autoBuildRule?: AutoBuildRule;
}): AlbumSpec {
  const spreadWidthCM = clampDim(opts.spreadWidthCM, 10, 120, 60);
  const spreadHeightCM = clampDim(opts.spreadHeightCM, 10, 60, 28);
  const fmtDim = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
  const name = opts.name?.trim() || `${fmtDim(spreadWidthCM)}×${fmtDim(spreadHeightCM)} cm`;
  const spec: AlbumSpec = {
    id: 'preset_custom',
    name,
    label: `${name} — ${fmtDim(spreadWidthCM)} × ${fmtDim(spreadHeightCM)} cm (300 DPI)`,
    spreadWidthCM,
    spreadHeightCM,
    page: {
      widthMM: (spreadWidthCM * 10) / 2,
      heightMM: spreadHeightCM * 10,
    },
    bleedMM: 0,
    safeZoneMM: 0,
    dpi: 300,
    binding: 'layflat',
    foldBandMM: spreadWidthCM >= 50 ? 8 : 6,
    startsWith: 'full_spread',
    endsWith: 'full_spread',
    includeFullSpread: true,
    autoBuildRule: opts.autoBuildRule ?? 'two_per_spread',
    export: {
      format: 'jpeg',
      jpegQuality: 92,
      iccProfile: 'sRGB',
      layout: 'spread',
      fileNameTemplate: '{album}_{index:02}.{ext}',
    },
  };
  return {
    ...spec,
    specHash: computeSpecHash(spec),
  };
}
