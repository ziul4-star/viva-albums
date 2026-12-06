import { useEffect } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ClipboardPaste,
  ExternalLink,
  Eye,
  FolderSearch,
  Heart,
  Maximize2,
  PlusSquare,
  Scissors,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { ImageAsset } from '@/lib/album/types';

export interface ContextMenuState {
  x: number;
  y: number;
  image: ImageAsset;
  spreadId?: string;
  frameId?: string;
}

export interface ContextMenuSpreadOption {
  id: string;
  index: number;
  photoCount: number;
}

interface ContextMenuProps {
  menu: ContextMenuState;
  onClose: () => void;
  onOpenPhotoshop: (img: ImageAsset) => void;
  onAdjustPhoto?: (img: ImageAsset, frameId?: string) => void;
  onOpenLightbox: (img: ImageAsset) => void;
  onRevealInExplorer: (img: ImageAsset) => void;
  onToggleFavorite: (img: ImageAsset) => void;
  onSetRating: (img: ImageAsset, rating: 0 | 1 | 2 | 3 | 4 | 5) => void;
  onMakePanoramic?: (img: ImageAsset) => void;
  onRemoveFromSpread?: (spreadId: string, imageId: string) => void;
  spreads?: ContextMenuSpreadOption[];
  currentSpreadIndex?: number;
  canPasteCutImage?: boolean;
  onMoveToSpread?: (fromSpreadId: string, toSpreadId: string, imageId: string) => void;
  onMoveToNewSpread?: (fromSpreadId: string, insertIndex: number, imageId: string) => void;
  onCutFromSpread?: (spreadId: string, frameId: string | undefined, imageId: string) => void;
  onPasteCutToSpread?: (toSpreadId: string) => void;
}

export function ContextMenu({
  menu,
  onClose,
  onOpenPhotoshop,
  onAdjustPhoto,
  onOpenLightbox,
  onRevealInExplorer,
  onToggleFavorite,
  onSetRating,
  onMakePanoramic,
  onRemoveFromSpread,
  spreads = [],
  currentSpreadIndex = -1,
  canPasteCutImage = false,
  onMoveToSpread,
  onMoveToNewSpread,
  onCutFromSpread,
  onPasteCutToSpread,
}: ContextMenuProps) {
  useEffect(() => {
    const close = () => onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const estHeight = menu.spreadId ? 540 : 340;
  const left = Math.max(8, Math.min(menu.x, window.innerWidth - 264));
  const top = Math.max(8, Math.min(menu.y, window.innerHeight - estHeight));

  const prevSpread = currentSpreadIndex > 0 ? spreads[currentSpreadIndex - 1] : undefined;
  const nextSpread =
    currentSpreadIndex >= 0 && currentSpreadIndex + 1 < spreads.length ? spreads[currentSpreadIndex + 1] : undefined;
  const otherSpreads = spreads.filter((s) => s.id !== menu.spreadId);

  return (
    <div
      className="fixed z-[100] max-h-[calc(100vh-16px)] w-64 overflow-y-auto rounded-xl border border-white/10 bg-[#181b22]/95 py-1.5 text-xs text-neutral-200 shadow-[0_18px_48px_rgba(0,0,0,0.75)] backdrop-blur-xl"
      style={{ left, top }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="border-b border-white/10 px-3 py-1.5 text-[11px] font-medium text-neutral-400">
        <div className="truncate text-neutral-200">{menu.image.fileName}</div>
        <div>
          {menu.image.widthPx}×{menu.image.heightPx} px
        </div>
      </div>

      <button
        onClick={() => {
          onOpenPhotoshop(menu.image);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 px-3 py-2 text-left font-semibold text-sky-300 transition hover:bg-sky-500/15"
      >
        <ExternalLink className="h-3.5 w-3.5" />
        <span>Abrir no Photoshop</span>
        <span className="ml-auto text-[10px] text-neutral-400">Ctrl+E</span>
      </button>

      {onAdjustPhoto ? (
        <button
          onClick={() => {
            onAdjustPhoto(menu.image, menu.frameId);
            onClose();
          }}
          className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left font-medium text-amber-300 transition hover:bg-amber-500/15"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <span>Ajustar Luz e Cor</span>
          <span className="ml-auto text-[10px] text-neutral-400">A</span>
        </button>
      ) : null}

      <button
        onClick={() => {
          onOpenLightbox(menu.image);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition hover:bg-white/10"
      >
        <Eye className="h-3.5 w-3.5 text-neutral-400" />
        <span>Visualizar Ampliada</span>
        <span className="ml-auto text-[10px] text-neutral-400">Espaço</span>
      </button>

      <button
        onClick={() => {
          onRevealInExplorer(menu.image);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition hover:bg-white/10"
      >
        <FolderSearch className="h-3.5 w-3.5 text-neutral-400" />
        <span>Mostrar no Explorer</span>
      </button>

      {onMakePanoramic ? (
        <button
          onClick={() => {
            onMakePanoramic(menu.image);
            onClose();
          }}
          className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition hover:bg-white/10"
        >
          <Maximize2 className="h-3.5 w-3.5 text-neutral-400" />
          <span>Usar em Lâmina Panorâmica</span>
        </button>
      ) : null}

      <div className="my-1 border-t border-white/10" />

      <button
        onClick={() => {
          onToggleFavorite(menu.image);
          onClose();
        }}
        className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition hover:bg-white/10"
      >
        <Heart className={`h-3.5 w-3.5 ${menu.image.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-neutral-400'}`} />
        <span>{menu.image.isFavorite ? 'Remover dos Favoritos' : 'Marcar como Favorita'}</span>
        <span className="ml-auto text-[10px] text-neutral-400">F</span>
      </button>

      <div className="flex items-center justify-between px-3 py-1.5">
        <span className="text-neutral-400">Classificação:</span>
        <div className="flex items-center gap-0.5">
          {([1, 2, 3, 4, 5] as const).map((r) => (
            <button
              key={r}
              onClick={() => {
                onSetRating(menu.image, menu.image.rating === r ? 0 : r);
                onClose();
              }}
              className={`px-0.5 text-sm ${r <= menu.image.rating ? 'text-amber-400' : 'text-neutral-600 hover:text-neutral-300'}`}
            >
              ★
            </button>
          ))}
        </div>
      </div>

      {menu.spreadId ? (
        <>
          <div className="my-1 border-t border-white/10" />
          <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-400">
            Mover para outra lâmina
          </div>

          {onMoveToSpread ? (
            <>
              <button
                disabled={!prevSpread}
                onClick={() => {
                  if (!prevSpread) return;
                  onMoveToSpread(menu.spreadId!, prevSpread.id, menu.image.id);
                  onClose();
                }}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition hover:bg-white/10 disabled:opacity-35"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-neutral-400" />
                <span>Lâmina anterior</span>
                <span className="ml-auto text-[10px] text-neutral-400">Ctrl+Shift+←</span>
              </button>

              <button
                disabled={!nextSpread}
                onClick={() => {
                  if (!nextSpread) return;
                  onMoveToSpread(menu.spreadId!, nextSpread.id, menu.image.id);
                  onClose();
                }}
                className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition hover:bg-white/10 disabled:opacity-35"
              >
                <ArrowRight className="h-3.5 w-3.5 text-neutral-400" />
                <span>Próxima lâmina</span>
                <span className="ml-auto text-[10px] text-neutral-400">Ctrl+Shift+→</span>
              </button>

              {otherSpreads.length > 0 ? (
                <div className="px-3 py-1.5">
                  <select
                    aria-label="Mover para lâmina"
                    defaultValue=""
                    onChange={(e) => {
                      const targetId = e.target.value;
                      if (!targetId) return;
                      onMoveToSpread(menu.spreadId!, targetId, menu.image.id);
                      onClose();
                    }}
                    className="w-full rounded-lg border border-white/15 bg-[#12141a] px-2 py-1 text-[11px] text-neutral-200 outline-none focus:border-amber-400/60"
                  >
                    <option value="">Mover para lâmina…</option>
                    {otherSpreads.map((s) => (
                      <option key={s.id} value={s.id} className="bg-[#181b22] text-neutral-100">
                        Lâmina {s.index + 1} ({s.photoCount} {s.photoCount === 1 ? 'foto' : 'fotos'})
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </>
          ) : null}

          {onMoveToNewSpread ? (
            <button
              onClick={() => {
                onMoveToNewSpread(menu.spreadId!, Math.max(0, currentSpreadIndex + 1), menu.image.id);
                onClose();
              }}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sky-300 transition hover:bg-sky-500/15"
            >
              <PlusSquare className="h-3.5 w-3.5" />
              <span>+ Extrair para nova lâmina</span>
            </button>
          ) : null}

          {onCutFromSpread ? (
            <button
              onClick={() => {
                onCutFromSpread(menu.spreadId!, menu.frameId, menu.image.id);
                onClose();
              }}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left transition hover:bg-white/10"
            >
              <Scissors className="h-3.5 w-3.5 text-neutral-400" />
              <span>Recortar da lâmina</span>
              <span className="ml-auto text-[10px] text-neutral-400">Ctrl+X</span>
            </button>
          ) : null}

          {canPasteCutImage && onPasteCutToSpread ? (
            <button
              onClick={() => {
                onPasteCutToSpread(menu.spreadId!);
                onClose();
              }}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left font-medium text-emerald-300 transition hover:bg-emerald-500/15"
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              <span>Colar foto recortada aqui</span>
              <span className="ml-auto text-[10px] text-neutral-400">Ctrl+V</span>
            </button>
          ) : null}
        </>
      ) : null}

      {menu.spreadId && onRemoveFromSpread ? (
        <>
          <div className="my-1 border-t border-white/10" />
          <button
            onClick={() => {
              onRemoveFromSpread(menu.spreadId!, menu.image.id);
              onClose();
            }}
            className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-red-400 transition hover:bg-red-950/50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Remover desta lâmina</span>
            <span className="ml-auto text-[10px] text-neutral-400">Del</span>
          </button>
        </>
      ) : null}
    </div>
  );
}
