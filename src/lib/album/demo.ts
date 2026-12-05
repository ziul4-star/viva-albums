// Demo datasets. Stock photos: Pexels (Pexels license), loaded by URL.
import type { ImageAsset } from './types';
import { fixtureScene, mulberry32 } from './fixtures';
import { uid } from './ops';

interface StockPhoto {
  id: number;
  w: number;
  h: number;
  by: string;
  m: 0 | 1 | 2 | 3;
  hero?: boolean;
}

const MOMENTS = [
  { name: 'Making of', start: '2024-10-12T09:10:00', spanMin: 55 },
  { name: 'Cerimônia', start: '2024-10-12T16:00:00', spanMin: 35 },
  { name: 'Ensaio do casal', start: '2024-10-12T17:10:00', spanMin: 40 },
  { name: 'Festa', start: '2024-10-12T20:30:00', spanMin: 50 },
];

const STOCK: StockPhoto[] = [
  { id: 7556730, w: 5304, h: 7952, by: 'Voltaccess', m: 0 },
  { id: 28861511, w: 4160, h: 6240, by: 'Alexander Mass', m: 0 },
  { id: 35592337, w: 4000, h: 6000, by: 'Cansu Hangül', m: 0 },
  { id: 37472882, w: 4000, h: 6000, by: 'Alexander Mass', m: 0, hero: true },
  { id: 33826163, w: 4160, h: 6240, by: 'Alexander Mass', m: 0 },
  { id: 34584011, w: 4160, h: 6240, by: 'Alexander Mass', m: 0 },
  { id: 35759103, w: 4160, h: 6240, by: 'Alexander Mass', m: 0 },
  { id: 35599222, w: 4160, h: 6240, by: 'Alexander Mass', m: 0 },
  { id: 35599197, w: 4160, h: 6240, by: 'Alexander Mass', m: 0 },
  { id: 1805602, w: 3500, h: 2336, by: 'Dmitry Zvolskiy', m: 0 },
  { id: 6028474, w: 3648, h: 5472, by: 'HONG SON', m: 1 },
  { id: 34690549, w: 4256, h: 2832, by: 'Thang Nguyen', m: 1 },
  { id: 752805, w: 2832, h: 4176, by: 'Min An', m: 1 },
  { id: 17657612, w: 6720, h: 4480, by: 'CAMERA TREASURE', m: 1, hero: true },
  { id: 18322549, w: 5818, h: 3878, by: 'Breno Cardoso', m: 1 },
  { id: 39625024, w: 4032, h: 6048, by: 'Akshay Patil', m: 2, hero: true },
  { id: 28824204, w: 3648, h: 5472, by: 'İsmail Temiztürk', m: 2 },
  { id: 35069916, w: 4024, h: 6048, by: 'Ankush Chaure', m: 2 },
  { id: 32060316, w: 4672, h: 7008, by: 'Rina Islam', m: 2 },
  { id: 19609201, w: 3335, h: 4521, by: 'Fotographiya Wedding Photography', m: 2 },
  { id: 33088099, w: 4016, h: 6016, by: 'Fliqa India', m: 2 },
  { id: 33118018, w: 5760, h: 8640, by: 'What A Story', m: 2, hero: true },
  { id: 35366658, w: 2784, h: 4176, by: 'Ubay Dihyah Al Kalbi Mush’ab', m: 2 },
  { id: 33485961, w: 5760, h: 3840, by: 'The Visionary Vows', m: 3 },
  { id: 13434437, w: 5472, h: 3648, by: 'Jonathan Nenemann', m: 3 },
  { id: 20518725, w: 4256, h: 2832, by: 'Alax Matias', m: 3, hero: true },
  { id: 19796665, w: 6000, h: 4000, by: 'Анна Хазова', m: 3 },
  { id: 10408275, w: 4900, h: 3267, by: 'Diana Titenko', m: 3 },
  { id: 8485687, w: 8192, h: 5464, by: 'Engin Akyurt', m: 3 },
  { id: 15530657, w: 2592, h: 1728, by: 'Taha Samet Arslan', m: 3 },
];

function wallClock(startIso: string, offsetSec: number): string {
  const [d, t] = startIso.split('T');
  const [hh, mm, ss] = t.split(':').map(Number);
  const total = hh * 3600 + mm * 60 + ss + Math.round(offsetSec);
  const h = Math.floor(total / 3600) % 24;
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${d}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function cropDims(w: number, h: number, aspect: number): [number, number] {
  return w / h > aspect ? [Math.round(h * aspect), h] : [w, Math.round(w / aspect)];
}

type Rating = ImageAsset['rating'];
const toRating = (v: number): Rating => Math.max(0, Math.min(5, Math.round(v))) as Rating;

/** ~70 images: each stock photo + an alternative crop (Lightroom-style) + some bursts. */
export function buildStockDemo(): ImageAsset[] {
  const rnd = mulberry32(2024);
  const out: ImageAsset[] = [];
  const perMoment = [0, 0, 0, 0];
  const counts = [0, 0, 0, 0];
  STOCK.forEach((p) => counts[p.m]++);
  STOCK.forEach((p, idx) => {
    const mo = MOMENTS[p.m];
    const slot = perMoment[p.m]++;
    const t0 = (slot / Math.max(1, counts[p.m])) * mo.spanMin * 60 + rnd() * 40;
    const aspect = p.w / p.h;
    const r0 = p.hero ? 5 : 3 + (rnd() > 0.55 ? 1 : 0);
    const camera = p.m === 2 || idx % 5 === 0 ? 'Sony A7 IV (2ª câmera)' : 'Canon EOS R5';
    const common = { status: 'ok' as const, moment: mo.name, credit: `Foto: ${p.by} / Pexels` };
    out.push({
      id: uid(),
      path: `IMG_${String(1000 + idx * 3).padStart(4, '0')}.jpg`,
      fingerprint: `pexels-${p.id}-v0`,
      widthPx: p.w,
      heightPx: p.h,
      aspect,
      exif: { captureTime: wallClock(mo.start, t0), camera, iso: 400 + Math.round(rnd() * 8) * 100, aperture: 'f/2.0', shutter: '1/250' },
      rating: toRating(r0),
      isFavorite: r0 === 5 || (r0 === 4 && rnd() > 0.5),
      qualityScore: Math.round((0.6 + rnd() * 0.35) * 100) / 100,
      source: { kind: 'pexels', photoId: p.id },
      ...common,
    });
    const altAspect = aspect < 1 ? 0.8 : idx % 2 === 0 ? 16 / 9 : 1;
    const [aw, ah] = cropDims(p.w, p.h, altAspect);
    out.push({
      id: uid(),
      path: `IMG_${String(1000 + idx * 3).padStart(4, '0')}-recorte.jpg`,
      fingerprint: `pexels-${p.id}-v1`,
      widthPx: aw,
      heightPx: ah,
      aspect: aw / ah,
      exif: { captureTime: wallClock(mo.start, t0 + 4), camera },
      rating: toRating(r0 - 1),
      isFavorite: false,
      qualityScore: Math.round((0.55 + rnd() * 0.3) * 100) / 100,
      source: { kind: 'pexels', photoId: p.id, forceAspect: true },
      ...common,
    });
    if (idx % 2 === 1) {
      out.push({
        id: uid(),
        path: `IMG_${String(1001 + idx * 3).padStart(4, '0')}.jpg`,
        fingerprint: `pexels-${p.id}-v2`,
        widthPx: p.w,
        heightPx: p.h,
        aspect,
        exif: { captureTime: wallClock(mo.start, t0 + 9), camera },
        rating: toRating(r0 - 2),
        isFavorite: false,
        qualityScore: Math.round((0.4 + rnd() * 0.3) * 100) / 100,
        source: { kind: 'pexels', photoId: p.id },
        ...common,
      });
    }
  });
  return out;
}

const FIXTURE_ASPECTS = [1.5, 2 / 3, 1.5, 1, 2 / 3, 16 / 9, 1.5, 0.8, 2.4];

/** 36 synthetic photos with exact faces — exercises fold penalty, face crop and safe zone. */
export function buildFixtureDemo(): ImageAsset[] {
  const rnd = mulberry32(77);
  const out: ImageAsset[] = [];
  for (let seed = 1; seed <= 36; seed++) {
    const m = Math.floor((seed - 1) / 9);
    const mo = MOMENTS[m];
    const aspect = FIXTURE_ASPECTS[(seed - 1) % FIXTURE_ASPECTS.length];
    const scene = fixtureScene(seed, aspect);
    const long = seed % 11 === 0 ? 1800 : 6000;
    const w = aspect >= 1 ? long : Math.round(long * aspect);
    const h = aspect >= 1 ? Math.round(long / aspect) : long;
    const rating = toRating(2 + rnd() * 3.4);
    out.push({
      id: uid(),
      path: `fixture_${String(seed).padStart(2, '0')}.svg`,
      fingerprint: `fixture-${seed}`,
      widthPx: w,
      heightPx: h,
      aspect: w / h,
      exif: { captureTime: wallClock(mo.start, ((seed - 1) % 9) * 240 + rnd() * 60), camera: 'Fixture' },
      rating,
      isFavorite: rating >= 4 && rnd() > 0.4,
      faces: scene.faces,
      qualityScore: Math.round((0.55 + rnd() * 0.4) * 100) / 100,
      status: 'ok',
      source: { kind: 'fixture', seed },
      moment: mo.name,
      credit: 'Fixture sintética (rostos com posição conhecida)',
    });
  }
  return out;
}
