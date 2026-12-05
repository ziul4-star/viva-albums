'use client';
import { useMemo, useRef, useState } from 'react';
import { VirtuosoGrid } from 'react-virtuoso';
import type { ImageAsset } from '@/lib/album/types';
import { DND_IMAGES, hasImageDrag, readDragIds } from '@/components/SpreadView';
import { currentSpread, findSpread, useEd, useEditorStore } from '@/lib/album/store';
import { imageSrc } from '@/lib/album/geometry';
import { addImages, addImagesToSpread, canvasLabel, chronoCompare, computeUsage, insertSpread, uid } from '@/lib/album/ops';
import { hashString } from '@/lib/album/labs';
import { cacheUploadedPreview, healServerPreviewFromElement } from '@/lib/album/export';

type Filter = 'all' | 'unused' | 'used';
type Sort = 'date' | 'name' | 'rating';

// ---------------------------------------------------------------- import pipeline (Fluxo F)

export async function fingerprintFile(file: File): Promise<string> {
  const MB = 1024 * 1024;
  try {
    const head = new Uint8Array(await file.slice(0, MB).arrayBuffer());
    const tail = file.size > MB ? new Uint8Array(await file.slice(Math.max(MB, file.size - MB)).arrayBuffer()) : new Uint8Array(0);
    const size = new TextEncoder().encode(String(file.size));
    const buf = new Uint8Array(size.length + head.length + tail.length);
    buf.set(size, 0);
    buf.set(head, size.length);
    buf.set(tail, size.length + head.length);
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return 'u' + Array.from(new Uint8Array(digest).slice(0, 20), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return 'u' + hashString(`${file.name}|${file.size}|${file.lastModified}`) + hashString(file.name);
  }
}

function toJpeg(bmp: ImageBitmap, long: number, q: number): Promise<Blob> {
  const scale = Math.min(1, long / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('no 2d context'));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/jpeg', q));
}

const pad = (n: number) => String(n).padStart(2, '0');
const wallClock = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

export async function relinkProjectFiles(
  files: FileList,
  assets: ImageAsset[],
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  const arr = Array.from(files).filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|avif)$/i.test(f.name));
  const byFp = new Map(assets.map((a) => [a.fingerprint, a]));
  const byName = new Map(assets.map((a) => [a.path.toLowerCase(), a]));
  let relinked = 0;
  let done = 0;
  for (const file of arr) {
    try {
      const fp = await fingerprintFile(file);
      const target = byFp.get(fp) ?? byName.get(file.name.toLowerCase());
      const targetFp = target?.fingerprint ?? fp;
      const bmp = await createImageBitmap(file);
      const [l0, l1, l2] = await Promise.all([toJpeg(bmp, 256, 0.75), toJpeg(bmp, 1024, 0.85), toJpeg(bmp, 2048, 0.88)]);
      bmp.close();
      await cacheUploadedPreview(targetFp, l2, l1, l0);
      const fd = new FormData();
      fd.set('fingerprint', targetFp);
      fd.set('l0', l0, 'l0.jpg');
      fd.set('l1', l1, 'l1.jpg');
      fd.set('l2', l2, 'l2.jpg');
      const res = await fetch('/api/previews', { method: 'POST', body: fd });
      if (res.ok && target) relinked++;
    } catch {
      // Skip unreadable file
    }
    done++;
    onProgress?.(done, arr.length);
  }
  return relinked;
}

async function importOne(file: File): Promise<ImageAsset> {
  const [fingerprint, bmp] = await Promise.all([fingerprintFile(file), createImageBitmap(file)]);
  let meta: Record<string, unknown> | null = null;
  try {
    const exifr = (await import('exifr')).default;
    meta = (await exifr.parse(file, { tiff: true, exif: true, xmp: true, gps: false, icc: false, iptc: false, jfif: false, ihdr: false })) ?? null;
  } catch {
    meta = null;
  }
  const [l0, l1, l2] = await Promise.all([toJpeg(bmp, 256, 0.75), toJpeg(bmp, 1024, 0.85), toJpeg(bmp, 2048, 0.88)]);
  await cacheUploadedPreview(fingerprint, l2, l1, l0);
  const fd = new FormData();
  fd.set('fingerprint', fingerprint);
  fd.set('l0', l0, 'l0.jpg');
  fd.set('l1', l1, 'l1.jpg');
  fd.set('l2', l2, 'l2.jpg');
  const res = await fetch('/api/previews', { method: 'POST', body: fd });
  if (!res.ok) throw new Error('upload');
  const dto = meta?.DateTimeOriginal instanceof Date ? meta.DateTimeOriginal : new Date(file.lastModified);
  const ratingRaw = typeof meta?.Rating === 'number' ? meta.Rating : 0;
  const rating = Math.max(0, Math.min(5, Math.round(ratingRaw))) as ImageAsset['rating'];
  const fnum = typeof meta?.FNumber === 'number' ? `f/${meta.FNumber}` : undefined;
  const exp = typeof meta?.ExposureTime === 'number' ? (meta.ExposureTime >= 1 ? `${meta.ExposureTime}s` : `1/${Math.round(1 / meta.ExposureTime)}`) : undefined;
  const asset: ImageAsset = {
    id: uid(),
    path: file.name,
    fingerprint,
    widthPx: bmp.width,
    heightPx: bmp.height,
    aspect: bmp.width / bmp.height,
    exif: {
      captureTime: wallClock(dto),
      camera: [meta?.Make, meta?.Model].filter((x) => typeof x === 'string').join(' ') || undefined,
      lens: typeof meta?.LensModel === 'string' ? meta.LensModel : undefined,
      iso: typeof meta?.ISO === 'number' ? meta.ISO : undefined,
      aperture: fnum,
      shutter: exp,
    },
    rating,
    isFavorite: rating === 5,
    status: 'ok',
    source: { kind: 'upload' },
  };
  bmp.close();
  return asset;
}

// ---------------------------------------------------------------- component

export function Tray({ onAutoBuild }: { onAutoBuild: () => void }) {
  const project = useEd((s) => s.project);
  const selection = useEd((s) => s.traySelection);
  const store = useEditorStore();
  const [bin, setBin] = useState<string>('all');
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('date');
  const [minRating, setMinRating] = useState(0);
  const [zoom, setZoom] = useState(112);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [binOver, setBinOver] = useState<string | null>(null);
  const [newBinName, setNewBinName] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const st = () => store.getState();

  const usage = useMemo(() => computeUsage(project), [project]);
  const images = project.images;
  const bins = project.bins;
  const favCount = useMemo(() => Object.values(images).filter((a) => a.isFavorite).length, [images]);

  const list = useMemo(() => {
    let arr = Object.values(images);
    if (bin === 'favs') arr = arr.filter((a) => a.isFavorite);
    else if (bin !== 'all') {
      const set = new Set(bins.find((b) => b.id === bin)?.imageIds ?? []);
      arr = arr.filter((a) => set.has(a.id));
    }
    if (filter === 'unused') arr = arr.filter((a) => !usage.has(a.id));
    else if (filter === 'used') arr = arr.filter((a) => usage.has(a.id));
    if (minRating > 0) arr = arr.filter((a) => a.rating >= minRating);
    const byName = (a: ImageAsset, b: ImageAsset) => a.path.localeCompare(b.path, undefined, { numeric: true });
    arr.sort(sort === 'name' ? byName : sort === 'rating' ? (a, b) => b.rating - a.rating || chronoCompare(a, b) : chronoCompare);
    return arr;
  }, [images, bins, bin, filter, sort, minRating, usage]);

  const onItemClick = (id: string, e: React.MouseEvent) => {
    const s = st();
    if (e.shiftKey && s.trayAnchor) {
      const a = list.findIndex((x) => x.id === s.trayAnchor);
      const b = list.findIndex((x) => x.id === id);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        s.set({ traySelection: list.slice(lo, hi + 1).map((x) => x.id) });
        return;
      }
    }
    if (e.metaKey || e.ctrlKey) {
      s.set({ traySelection: s.traySelection.includes(id) ? s.traySelection.filter((x) => x !== id) : [...s.traySelection, id], trayAnchor: id });
      return;
    }
    s.set({ traySelection: [id], trayAnchor: id });
  };

  const addToCurrent = (ids: string[]) => {
    const s = st();
    const sp = currentSpread(s);
    if (!sp || (sp.kind === 'cover' && s.project.spreads.length === 0)) {
      s.commit('Novo spread com fotos', (d) => void insertSpread(d, d.spreads.length, ids));
      s.setCurrent(s.project.spreads.length - 1);
      return;
    }
    s.commit('Adicionar fotos ao spread', (d) => {
      const target = findSpread(d, sp.id);
      if (target) addImagesToSpread(d, target, ids);
    });
  };

  const onImport = async (files: FileList | null) => {
    if (!files || !files.length) return;
    const arr = Array.from(files).filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|avif)$/i.test(f.name));
    let done = 0;
    let added = 0;
    let skipped = 0;
    let failed = 0;
    setProgress({ done: 0, total: arr.length });
    let batch: ImageAsset[] = [];
    const flush = () => {
      if (!batch.length) return;
      const b = batch;
      batch = [];
      let res = { added: 0, skipped: 0 };
      st().commit('Importar fotos', (d) => void (res = addImages(d, b)), 'import');
      added += res.added;
      skipped += res.skipped;
    };
    const queue = [...arr];
    const worker = async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        try {
          batch.push(await importOne(f));
          if (batch.length >= 6) flush();
        } catch {
          failed++;
        }
        done++;
        setProgress({ done, total: arr.length });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    flush();
    setProgress(null);
    st().toast(
      `${added} importada(s)${skipped ? `, ${skipped} duplicada(s) ignorada(s)` : ''}${failed ? `, ${failed} não suportada(s) (RAW exige o core nativo)` : ''}`,
      failed ? 'warn' : 'ok',
    );
  };

  const tabCls = (active: boolean, over: boolean) =>
    `whitespace-nowrap rounded px-2 py-1 text-xs ${over ? 'bg-sky-600 text-white' : active ? 'bg-neutral-700 text-white' : 'text-neutral-400 hover:text-white'}`;

  return (
    <section className="flex h-[clamp(190px,30vh,330px)] shrink-0 flex-col border-t border-neutral-800 bg-neutral-900/60">
      <div className="flex flex-wrap items-center gap-2 border-b border-neutral-800 px-3 py-1.5">
        <button onClick={() => fileRef.current?.click()} className="rounded bg-neutral-700 px-2.5 py-1 text-xs font-semibold hover:bg-neutral-600" disabled={!!progress}>
          {progress ? `Importando ${progress.done}/${progress.total}…` : 'Importar'}
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            void onImport(e.target.files);
            e.target.value = '';
          }}
        />
        <button onClick={onAutoBuild} className="rounded bg-violet-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-violet-500" title="Gera o álbum inteiro (§4.1)">
          ✦ Auto Build
        </button>
        <span className="mx-1 h-4 w-px bg-neutral-700" />
        <div className="flex items-center gap-1">
          <button className={tabCls(bin === 'all', false)} onClick={() => setBin('all')}>
            Todas ({Object.keys(images).length})
          </button>
          <button className={tabCls(bin === 'favs', false)} onClick={() => setBin('favs')}>
            ♥ Favoritas ({favCount})
          </button>
          {bins.map((b) => (
            <span key={b.id} className="group relative">
              <button
                className={tabCls(bin === b.id, binOver === b.id)}
                onClick={() => setBin(b.id)}
                onDragOver={(e) => {
                  if (!hasImageDrag(e)) return;
                  e.preventDefault();
                  setBinOver(b.id);
                }}
                onDragLeave={() => setBinOver(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setBinOver(null);
                  const ids = readDragIds(e);
                  st().commit(`Adicionar ao bin ${b.name}`, (d) => {
                    const target = d.bins.find((x) => x.id === b.id);
                    if (target) target.imageIds = Array.from(new Set([...target.imageIds, ...ids]));
                  });
                }}
                title="Solte fotos aqui para adicioná-las ao bin"
              >
                {b.name} ({b.imageIds.length})
              </button>
              <button
                className="absolute -right-1 -top-1 hidden h-4 w-4 rounded-full bg-neutral-600 text-[9px] leading-4 group-hover:block"
                onClick={() => {
                  st().commit('Remover bin', (d) => void (d.bins = d.bins.filter((x) => x.id !== b.id)));
                  if (bin === b.id) setBin('all');
                }}
              >
                ×
              </button>
            </span>
          ))}
          {newBinName !== null ? (
            <form
              className="flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = newBinName.trim();
                if (trimmed) {
                  const ids = st().traySelection;
                  st().commit('Criar bin', (d) => void d.bins.push({ id: uid(), name: trimmed.slice(0, 40), imageIds: ids, isSystem: false }));
                }
                setNewBinName(null);
              }}
            >
              <input
                autoFocus
                value={newBinName}
                onChange={(e) => setNewBinName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setNewBinName(null);
                }}
                placeholder="Nome do bin…"
                className="w-28 rounded border border-neutral-600 bg-neutral-950 px-2 py-0.5 text-xs text-white outline-none focus:border-amber-500"
              />
              <button type="submit" className="rounded bg-amber-500 px-2 py-0.5 text-xs font-semibold text-neutral-950 hover:bg-amber-400">
                Criar
              </button>
              <button type="button" onClick={() => setNewBinName(null)} className="rounded px-1.5 py-0.5 text-xs text-neutral-400 hover:text-white">
                ✕
              </button>
            </form>
          ) : (
            <button
              className="rounded px-1.5 py-0.5 text-sm text-neutral-400 hover:text-white"
              title="Novo bin com as fotos selecionadas"
              onClick={() => setNewBinName(`Bin ${bins.length + 1}`)}
            >
              +
            </button>
          )}
        </div>
        <div className="ml-auto flex items-center gap-2 text-xs text-neutral-400">
          <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="rounded bg-neutral-800 px-1.5 py-1">
            <option value="all">Todas</option>
            <option value="unused">Não usadas</option>
            <option value="used">Usadas</option>
          </select>
          <select value={minRating} onChange={(e) => setMinRating(Number(e.target.value))} className="rounded bg-neutral-800 px-1.5 py-1">
            <option value={0}>Qualquer ★</option>
            {[1, 2, 3, 4, 5].map((r) => (
              <option key={r} value={r}>
                ★ ≥ {r}
              </option>
            ))}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="rounded bg-neutral-800 px-1.5 py-1">
            <option value="date">Data</option>
            <option value="name">Nome</option>
            <option value="rating">Rating</option>
          </select>
          <input type="range" min={64} max={256} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="w-20 accent-amber-500" title="Tamanho das miniaturas" />
          {selection.length ? <span className="text-neutral-300">{selection.length} sel. · 0–5 = rating · arraste para o spread</span> : null}
        </div>
      </div>
      <div className="min-h-0 flex-1">
        {list.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-neutral-500">
            {Object.keys(images).length ? 'Nenhuma foto com estes filtros.' : 'Importe fotos (JPEG/PNG/WebP) para começar.'}
          </div>
        ) : (
          <VirtuosoGrid
            key={zoom}
            style={{ height: '100%' }}
            data={list}
            listClassName="flex flex-wrap gap-1.5 p-2"
            computeItemKey={(_i, img) => img.id}
            itemContent={(_i, img) => {
              const used = usage.get(img.id);
              const selected = selection.includes(img.id);
              return (
                <div
                  draggable
                  onDragStart={(e) => {
                    const ids = selected ? selection : [img.id];
                    e.dataTransfer.setData(DND_IMAGES, JSON.stringify(ids));
                    e.dataTransfer.effectAllowed = 'copy';
                    if (!selected) st().set({ traySelection: [img.id], trayAnchor: img.id });
                  }}
                  onClick={(e) => onItemClick(img.id, e)}
                  onDoubleClick={() => addToCurrent([img.id])}
                  title={`${img.path}\n${img.exif.captureTime?.replace('T', ' ') ?? ''}${img.moment ? ` · ${img.moment}` : ''}\n${img.widthPx}×${img.heightPx}px · ★${img.rating}${
                    used ? `\nUsada em: ${used.map(canvasLabel).join(', ')}` : ''
                  }${img.credit ? `\n${img.credit}` : ''}`}
                  className={`group relative cursor-grab overflow-hidden rounded bg-neutral-800 ${selected ? 'ring-2 ring-amber-400' : ''}`}
                  style={{ width: zoom, height: zoom }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={imageSrc(img, 0)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    onLoad={(e) => {
                      if (img.source.kind === 'upload') {
                        healServerPreviewFromElement(img.fingerprint, e.currentTarget);
                      }
                    }}
                    className="h-full w-full object-contain"
                  />
                  {used ? <div className="pointer-events-none absolute inset-0 bg-neutral-950/60" /> : null}
                  {used ? (
                    <span className="absolute bottom-1 right-1 rounded bg-emerald-600 px-1 text-[10px] font-bold text-white">✓{used.length > 1 ? used.length : ''}</span>
                  ) : null}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      st().commit(img.isFavorite ? 'Desfavoritar' : 'Favoritar', (d) => void (d.images[img.id].isFavorite = !d.images[img.id].isFavorite));
                    }}
                    className={`absolute right-1 top-1 text-sm drop-shadow ${img.isFavorite ? 'text-rose-500' : 'text-white/70 opacity-0 group-hover:opacity-100'}`}
                  >
                    ♥
                  </button>
                  {img.rating ? (
                    <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] text-amber-300">{'★'.repeat(img.rating)}</span>
                  ) : null}
                  {img.faces?.length ? <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[9px] text-yellow-200">☺{img.faces.length}</span> : null}
                </div>
              );
            }}
          />
        )}
      </div>
    </section>
  );
}
