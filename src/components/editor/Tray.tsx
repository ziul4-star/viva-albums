import { useMemo, useState } from 'react';
import { VirtuosoGrid } from 'react-virtuoso';
import { FolderOpen, ImagePlus, Search, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { ImageAsset } from '@/lib/album/types';
import { hasPhotoAdjustments } from '@/lib/album/colorAdjust';
import { DND_IMAGES, hasImageDrag, readDragIds } from '@/components/SpreadView';
import { currentSpread, findSpread, useEd, useEditorStore } from '@/lib/album/store';
import { imageSrc } from '@/lib/album/geometry';
import { addImages, addImagesToSpread, canvasLabel, chronoCompare, computeUsage, insertSpread, uid } from '@/lib/album/ops';
import { getDesktop } from '@/lib/electronApi';
import type { ContextMenuState } from './ContextMenu';

type Filter = 'all' | 'unused' | 'used';
type Orientation = 'all' | 'landscape' | 'portrait' | 'square';
type Sort = 'date' | 'name' | 'rating';

interface TrayProps {
  heightPx: number;
  onAutoBuild: () => void;
  onOpenContextMenu: (menu: ContextMenuState) => void;
  onOpenLightbox: (img: ImageAsset) => void;
}

export function Tray({ heightPx, onAutoBuild, onOpenContextMenu, onOpenLightbox }: TrayProps) {
  const project = useEd((s) => s.project);
  const selection = useEd((s) => s.traySelection);
  const store = useEditorStore();
  const [bin, setBin] = useState<string>('all');
  const [filter, setFilter] = useState<Filter>('all');
  const [orientation, setOrientation] = useState<Orientation>('all');
  const [sort, setSort] = useState<Sort>('date');
  const [minRating, setMinRating] = useState(0);
  const [search, setSearch] = useState('');
  const [zoom, setZoom] = useState(112);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [binOver, setBinOver] = useState<string | null>(null);
  const [newBinName, setNewBinName] = useState<string | null>(null);
  const [dropFilesOver, setDropFilesOver] = useState(false);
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
    if (orientation === 'landscape') arr = arr.filter((a) => a.aspect > 1.05);
    else if (orientation === 'portrait') arr = arr.filter((a) => a.aspect < 0.95);
    else if (orientation === 'square') arr = arr.filter((a) => a.aspect >= 0.95 && a.aspect <= 1.05);
    if (minRating > 0) arr = arr.filter((a) => a.rating >= minRating);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      arr = arr.filter((a) => a.fileName.toLowerCase().includes(q));
    }
    const byName = (a: ImageAsset, b: ImageAsset) => a.fileName.localeCompare(b.fileName, undefined, { numeric: true });
    arr.sort(sort === 'name' ? byName : sort === 'rating' ? (a, b) => b.rating - a.rating || chronoCompare(a, b) : chronoCompare);
    return arr;
  }, [images, bins, bin, filter, orientation, sort, minRating, search, usage]);

  const runImportPaths = async (filePaths: string[]) => {
    if (!filePaths.length || progress) return;
    setProgress({ done: 0, total: filePaths.length });
    const desktop = getDesktop();
    const unsub = desktop.onImportProgress((p) => setProgress({ done: p.done, total: p.total }));
    try {
      const results = await desktop.importImages(filePaths);
      const assets = results.map((r) => r.asset).filter((a): a is ImageAsset => !!a);
      const failed = results.filter((r) => r.error).length;
      let stats = { added: 0, skipped: 0 };
      if (assets.length) {
        st().commit('Importar fotos', (d) => void (stats = addImages(d, assets)), 'import');
        void desktop.watchProjectFiles(Object.values(st().project.images));
      }
      st().toast(
        `${stats.added} foto(s) importada(s)${stats.skipped ? `, ${stats.skipped} duplicada(s)` : ''}${failed ? `, ${failed} falha(s)` : ''}`,
        failed ? 'warn' : 'ok',
      );
    } finally {
      unsub();
      setProgress(null);
    }
  };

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
      s.set({
        traySelection: s.traySelection.includes(id)
          ? s.traySelection.filter((x) => x !== id)
          : [...s.traySelection, id],
        trayAnchor: id,
      });
      return;
    }
    s.set({ traySelection: [id], trayAnchor: id });
  };

  const addToCurrent = (ids: string[]) => {
    const s = st();
    if (s.project.spreads.length === 0) {
      s.commit('Nova lâmina com fotos', (d) => void insertSpread(d, 0, ids));
      s.setCurrent(0);
      return;
    }
    const sp = currentSpread(s);
    if (!sp) return;
    s.commit('Adicionar fotos à lâmina', (d) => {
      const target = findSpread(d, sp.id);
      if (target) addImagesToSpread(d, target, ids);
    });
  };

  const tabCls = (active: boolean, over: boolean) =>
    `whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium transition ${
      over
        ? 'bg-sky-600 text-white'
        : active
          ? 'bg-[#252936] text-white ring-1 ring-white/10'
          : 'text-neutral-400 hover:bg-white/5 hover:text-white'
    }`;

  return (
    <section
      style={{ height: heightPx }}
      className={`flex shrink-0 flex-col border-t border-white/10 bg-[#14161b] ${dropFilesOver ? 'ring-2 ring-inset ring-sky-400' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.files?.length) {
          e.preventDefault();
          setDropFilesOver(true);
        }
      }}
      onDragLeave={() => setDropFilesOver(false)}
      onDrop={async (e) => {
        if (!e.dataTransfer.files?.length) return;
        e.preventDefault();
        setDropFilesOver(false);
        const desktop = getDesktop();
        const rawPaths = Array.from(e.dataTransfer.files)
          .map((f) => desktop.getPathForFile(f))
          .filter(Boolean);
        if (!rawPaths.length) return;
        const imagePaths = await desktop.scanPathsForImages(rawPaths);
        await runImportPaths(imagePaths);
      }}
    >
      {/* Tray toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-[#16181f] px-3 py-1.5">
        <button
          onClick={async () => {
            const files = await getDesktop().pickImageFiles();
            await runImportPaths(files);
          }}
          disabled={!!progress}
          className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#222631] px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-[#2b303e] disabled:opacity-50"
        >
          <ImagePlus className="h-3.5 w-3.5" />
          {progress ? `Importando ${progress.done}/${progress.total}…` : 'Importar Fotos'}
        </button>

        <button
          onClick={async () => {
            const files = await getDesktop().pickImageFolder();
            await runImportPaths(files);
          }}
          disabled={!!progress}
          className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#1c1f27] px-2.5 py-1 text-xs font-medium text-neutral-200 transition hover:bg-[#252936] disabled:opacity-50"
          title="Importar todas as fotos de uma pasta"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          Pasta
        </button>

        <button
          onClick={onAutoBuild}
          className="flex items-center gap-1.5 rounded-lg bg-violet-600 px-2.5 py-1 text-xs font-semibold text-white shadow-sm transition hover:bg-violet-500"
          title="Distribuir fotos automaticamente conforme o tamanho do álbum"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Montar Álbum
        </button>

        <span className="mx-0.5 h-4 w-px bg-white/10" />

        {/* Bins */}
        <div className="flex items-center gap-1">
          <button className={tabCls(bin === 'all', false)} onClick={() => setBin('all')}>
            Todas ({Object.keys(images).length})
          </button>
          <button className={tabCls(bin === 'favs', false)} onClick={() => setBin('favs')}>
            ♥ ({favCount})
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
                  st().commit(`Adicionar ao grupo ${b.name}`, (d) => {
                    const target = d.bins.find((x) => x.id === b.id);
                    if (target) target.imageIds = Array.from(new Set([...target.imageIds, ...ids]));
                  });
                }}
              >
                {b.name} ({b.imageIds.length})
              </button>
              <button
                className="absolute -right-1 -top-1 hidden h-4 w-4 rounded-full bg-neutral-600 text-[9px] leading-4 group-hover:block"
                onClick={() => {
                  st().commit('Remover grupo', (d) => void (d.bins = d.bins.filter((x) => x.id !== b.id)));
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
                  st().commit('Criar grupo', (d) => void d.bins.push({ id: uid(), name: trimmed.slice(0, 40), imageIds: ids, isSystem: false }));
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
                placeholder="Nome…"
                className="w-24 rounded border border-neutral-600 bg-neutral-950 px-2 py-0.5 text-xs text-white outline-none focus:border-amber-500"
              />
              <button type="submit" className="rounded bg-amber-500 px-2 py-0.5 text-xs font-semibold text-neutral-950">
                OK
              </button>
            </form>
          ) : (
            <button
              className="rounded px-1.5 py-0.5 text-sm text-neutral-400 hover:text-white"
              title="Novo grupo de seleção"
              onClick={() => setNewBinName(`Seleção ${bins.length + 1}`)}
            >
              +
            </button>
          )}
        </div>

        {/* Right filters */}
        <div className="ml-auto flex flex-wrap items-center gap-2 text-xs text-neutral-400">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1.5 h-3 w-3 text-neutral-500" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar…"
              className="w-28 rounded-lg border border-white/10 bg-[#1c1f27] py-1 pl-6 pr-2 text-xs text-neutral-200 placeholder-neutral-500 outline-none focus:border-amber-500/60"
            />
          </div>

          <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)} className="rounded-lg border border-white/10 bg-[#1c1f27] px-2 py-1 text-neutral-200 outline-none">
            <option value="all">Todas</option>
            <option value="unused">Não usadas</option>
            <option value="used">Usadas</option>
          </select>

          <select value={orientation} onChange={(e) => setOrientation(e.target.value as Orientation)} className="rounded-lg border border-white/10 bg-[#1c1f27] px-2 py-1 text-neutral-200 outline-none">
            <option value="all">Orientação</option>
            <option value="landscape">Horizontais</option>
            <option value="portrait">Verticais</option>
            <option value="square">Quadradas</option>
          </select>

          <select value={minRating} onChange={(e) => setMinRating(Number(e.target.value))} className="rounded-lg border border-white/10 bg-[#1c1f27] px-2 py-1 text-neutral-200 outline-none">
            <option value={0}>Qualquer ★</option>
            {[1, 2, 3, 4, 5].map((r) => (
              <option key={r} value={r}>
                ★ ≥ {r}
              </option>
            ))}
          </select>

          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="rounded-lg border border-white/10 bg-[#1c1f27] px-2 py-1 text-neutral-200 outline-none">
            <option value="date">Data</option>
            <option value="name">Nome</option>
            <option value="rating">Estrelas</option>
          </select>

          <input
            type="range"
            min={68}
            max={220}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="w-20 accent-amber-500"
            title="Tamanho das miniaturas"
          />
        </div>
      </div>

      {/* Virtualized image grid */}
      <div className="min-h-0 flex-1">
        {list.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 text-sm text-neutral-500">
            <span>
              {Object.keys(images).length
                ? 'Nenhuma foto corresponde aos filtros.'
                : 'Arraste fotos ou uma pasta do Windows Explorer para cá, ou clique em "Importar Fotos".'}
            </span>
          </div>
        ) : (
          <VirtuosoGrid
            key={zoom}
            style={{ height: '100%' }}
            data={list}
            listClassName="flex flex-wrap gap-1.5 p-2"
            computeItemKey={(_i, img) => `${img.id}:${img.previewVersion}`}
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
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!selected) st().set({ traySelection: [img.id], trayAnchor: img.id });
                    onOpenContextMenu({ x: e.clientX, y: e.clientY, image: img });
                  }}
                  title={`${img.fileName} (${img.widthPx}×${img.heightPx} px)\nClique direito: Abrir no Photoshop · Espaço: Ampliar · Duplo-clique: Adicionar à lâmina`}
                  className={`group relative cursor-grab overflow-hidden rounded-lg bg-[#1c1f27] transition ${
                    selected ? 'ring-2 ring-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.25)]' : 'ring-1 ring-white/5 hover:ring-white/30'
                  } ${img.status === 'missing' ? 'ring-2 ring-red-500' : ''}`}
                  style={{ width: zoom, height: zoom }}
                >
                  <img
                    src={imageSrc(img, 0)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    draggable={false}
                    className="h-full w-full object-contain p-0.5"
                  />

                  {used ? <div className="pointer-events-none absolute inset-0 bg-neutral-950/55" /> : null}
                  {used ? (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        st().setCurrent(used[0]);
                        st().toast(`Indo para ${canvasLabel(used[0])}`, 'info');
                      }}
                      title={`Usada em: ${used.map(canvasLabel).join(', ')} (clique para ir)`}
                      className="absolute bottom-1 right-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow hover:bg-emerald-500"
                    >
                      ✓{used.length > 1 ? used.length : ''}
                    </button>
                  ) : null}

                  {hasPhotoAdjustments(img.adjustments) ? (
                    <span
                      className="pointer-events-none absolute right-6 top-1 flex items-center rounded bg-amber-500/90 px-1 py-0.5 text-[9px] font-bold text-neutral-950 shadow"
                      title="Foto com ajuste fino de luz/cor"
                    >
                      <SlidersHorizontal className="h-2.5 w-2.5" />
                    </span>
                  ) : null}

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      st().commit(img.isFavorite ? 'Desfavoritar' : 'Favoritar', (d) => void (d.images[img.id].isFavorite = !d.images[img.id].isFavorite));
                    }}
                    className={`absolute right-1 top-1 text-sm drop-shadow ${
                      img.isFavorite ? 'text-rose-500' : 'text-white/70 opacity-0 group-hover:opacity-100'
                    }`}
                    title="Favoritar"
                  >
                    ♥
                  </button>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenLightbox(img);
                    }}
                    className="absolute left-1 top-1 hidden rounded bg-black/70 px-1 py-0.5 text-[9px] text-neutral-200 group-hover:block"
                    title="Ampliar (Espaço)"
                  >
                    ⤢
                  </button>

                  {img.rating ? (
                    <span className="absolute bottom-1 left-1 rounded bg-black/70 px-1 text-[10px] text-amber-300">
                      {'★'.repeat(img.rating)}
                    </span>
                  ) : null}
                </div>
              );
            }}
          />
        )}
      </div>
    </section>
  );
}
