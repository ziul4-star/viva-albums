// Synthetic, deterministic test photos with KNOWN face positions (§4.7 reference dataset).
// The same function renders the SVG (API route) and yields the face rects (dataset builder).
import type { FaceRect } from './types';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PALETTES = [
  ['#f6d365', '#fda085', '#6b4f3a'],
  ['#a1c4fd', '#c2e9fb', '#3d5a40'],
  ['#fbc2eb', '#a6c1ee', '#4a4e69'],
  ['#ffecd2', '#fcb69f', '#5c4033'],
  ['#d4fc79', '#96e6a1', '#2d6a4f'],
  ['#e0c3fc', '#8ec5fc', '#22223b'],
];
const SKIN = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
const OUTFIT = ['#ffffff', '#1f2937', '#7c3aed', '#b91c1c', '#0f766e', '#f59e0b'];

export interface FixtureScene {
  width: number;
  height: number;
  faces: FaceRect[];
  svg: string;
}

const f1 = (v: number) => v.toFixed(1);

export function fixtureScene(seed: number, aspect: number): FixtureScene {
  const rnd = mulberry32(seed * 9973 + 17);
  const ar = Math.min(4, Math.max(0.25, aspect || 1.5));
  const W = ar >= 1 ? 1200 : Math.round(1200 * ar);
  const H = ar >= 1 ? Math.round(1200 / ar) : 1200;
  const minDim = Math.min(W, H);
  const pal = PALETTES[seed % PALETTES.length];
  const people = 1 + Math.floor(rnd() * 3);
  const faces: FaceRect[] = [];
  const parts: string[] = [];
  parts.push(
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pal[0]}"/><stop offset="1" stop-color="${pal[1]}"/></linearGradient></defs>`,
  );
  parts.push(`<rect width="${W}" height="${H}" fill="url(#g)"/>`);
  parts.push(`<circle cx="${f1((0.15 + rnd() * 0.7) * W)}" cy="${f1((0.12 + rnd() * 0.2) * H)}" r="${f1(0.06 * minDim)}" fill="#fff" opacity="0.55"/>`);
  const hy = H * (0.62 + rnd() * 0.12);
  parts.push(
    `<path d="M0 ${f1(hy)} Q ${f1(W * 0.3)} ${f1(hy - H * 0.12)} ${f1(W * 0.55)} ${f1(hy)} T ${W} ${f1(hy - H * 0.05)} V ${H} H 0 Z" fill="${pal[2]}" opacity="0.85"/>`,
  );
  for (let k = 0; k < people; k++) {
    const cx = people === 1 ? W * (0.35 + rnd() * 0.3) : W * (((k + 0.5) / people) * 0.7 + 0.15 + (rnd() - 0.5) * 0.05);
    const r = minDim * (0.045 + rnd() * 0.035);
    const cy = H * (0.32 + rnd() * 0.16);
    const skin = SKIN[Math.floor(rnd() * SKIN.length)];
    const outfit = OUTFIT[Math.floor(rnd() * OUTFIT.length)];
    parts.push(
      `<path d="M ${f1(cx - r * 1.6)} ${H} L ${f1(cx - r * 1.3)} ${f1(cy + r * 1.4)} Q ${f1(cx)} ${f1(cy + r * 0.9)} ${f1(cx + r * 1.3)} ${f1(cy + r * 1.4)} L ${f1(cx + r * 1.6)} ${H} Z" fill="${outfit}" stroke="#00000022"/>`,
    );
    parts.push(`<circle cx="${f1(cx)}" cy="${f1(cy)}" r="${f1(r)}" fill="${skin}"/>`);
    parts.push(
      `<path d="M ${f1(cx - r)} ${f1(cy - r * 0.1)} A ${f1(r)} ${f1(r)} 0 0 1 ${f1(cx + r)} ${f1(cy - r * 0.1)} Q ${f1(cx)} ${f1(cy - r * 0.6)} ${f1(cx - r)} ${f1(cy - r * 0.1)} Z" fill="#3b2f2f" opacity="0.9"/>`,
    );
    parts.push(
      `<circle cx="${f1(cx - r * 0.35)}" cy="${f1(cy + r * 0.05)}" r="${f1(r * 0.09)}" fill="#1f2937"/><circle cx="${f1(cx + r * 0.35)}" cy="${f1(cy + r * 0.05)}" r="${f1(r * 0.09)}" fill="#1f2937"/>`,
    );
    parts.push(
      `<path d="M ${f1(cx - r * 0.3)} ${f1(cy + r * 0.4)} Q ${f1(cx)} ${f1(cy + r * 0.6)} ${f1(cx + r * 0.3)} ${f1(cy + r * 0.4)}" stroke="#7f1d1d" stroke-width="${f1(r * 0.08)}" fill="none"/>`,
    );
    faces.push({
      x: (cx - r) / W,
      y: (cy - r) / H,
      w: (2 * r) / W,
      h: (2 * r) / H,
      confidence: Math.round((0.86 + rnd() * 0.13) * 100) / 100,
    });
  }
  parts.push(
    `<text x="${W - 16}" y="${H - 16}" text-anchor="end" font-family="monospace" font-size="${Math.round(minDim * 0.035)}" fill="#000" opacity="0.45">#${seed} · ${ar.toFixed(2)}</text>`,
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join('')}</svg>`;
  return { width: W, height: H, faces, svg };
}
