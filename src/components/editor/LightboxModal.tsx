import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Eye, ExternalLink, Heart, X } from 'lucide-react';
import type { ImageAsset } from '@/lib/album/types';
import { originalImageSrc } from '@/lib/album/geometry';
import { buildSvgFilterTables, hasPhotoAdjustments } from '@/lib/album/colorAdjust';

interface LightboxModalProps {
  image: ImageAsset;
  list: ImageAsset[];
  onSelectImage: (id: string) => void;
  onClose: () => void;
  onOpenPhotoshop: (img: ImageAsset) => void;
  onToggleFavorite: (img: ImageAsset) => void;
  onSetRating: (img: ImageAsset, r: 0 | 1 | 2 | 3 | 4 | 5) => void;
}

export function LightboxModal({
  image,
  list,
  onSelectImage,
  onClose,
  onOpenPhotoshop,
  onToggleFavorite,
  onSetRating,
}: LightboxModalProps) {
  const idx = list.findIndex((x) => x.id === image.id);
  const hasAdjust = hasPhotoAdjustments(image.adjustments);
  const [showOriginal, setShowOriginal] = useState(false);
  const [holdOriginal, setHoldOriginal] = useState(false);
  const holdDownAtRef = useRef<number | null>(null);
  const rawId = useId();
  const filterId = `${rawId.replace(/[^a-zA-Z0-9_-]/g, '_')}-lb`;

  useEffect(() => {
    setShowOriginal(false);
    setHoldOriginal(false);
    holdDownAtRef.current = null;
  }, [image.id]);

  const bypass = showOriginal || holdOriginal;
  const tables = useMemo(
    () => (hasAdjust && !bypass ? buildSvgFilterTables(image.adjustments) : null),
    [hasAdjust, bypass, image.adjustments],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' && idx >= 0 && idx + 1 < list.length) {
        e.preventDefault();
        onSelectImage(list[idx + 1].id);
      } else if (e.key === 'ArrowLeft' && idx > 0) {
        e.preventDefault();
        onSelectImage(list[idx - 1].id);
      } else if (/^[0-5]$/.test(e.key)) {
        onSetRating(image, Number(e.key) as 0 | 1 | 2 | 3 | 4 | 5);
      } else if (e.key.toLowerCase() === 'f') {
        onToggleFavorite(image);
      } else if ((e.key === '\\' || e.code === 'Backslash') && !e.repeat && hasAdjust) {
        setHoldOriginal(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === '\\' || e.code === 'Backslash') {
        setHoldOriginal(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [idx, image, list, hasAdjust, onClose, onSelectImage, onSetRating, onToggleFavorite]);

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-[#0a0b0e]/95 backdrop-blur-sm" onClick={onClose}>
      <div
        className="flex h-12 shrink-0 items-center justify-between border-b border-white/10 bg-[#14161b]/90 px-5 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3">
          <span className="font-semibold text-white">{image.fileName}</span>
          <span className="text-neutral-400">
            {image.widthPx} × {image.heightPx} px
          </span>
          {image.exif.camera ? <span className="text-neutral-500">{image.exif.camera}</span> : null}
          {image.exif.iso ? <span className="text-neutral-500">ISO {image.exif.iso}</span> : null}
        </div>
        <div className="flex items-center gap-3">
          {hasAdjust ? (
            <button
              onPointerDown={() => {
                holdDownAtRef.current = Date.now();
                setHoldOriginal(true);
              }}
              onPointerUp={() => {
                const downAt = holdDownAtRef.current;
                holdDownAtRef.current = null;
                setHoldOriginal(false);
                if (downAt !== null && Date.now() - downAt < 220) {
                  setShowOriginal((v) => !v);
                }
              }}
              onPointerLeave={() => {
                holdDownAtRef.current = null;
                setHoldOriginal(false);
              }}
              onPointerCancel={() => {
                holdDownAtRef.current = null;
                setHoldOriginal(false);
              }}
              title="Segure para ver original ou clique para alternar (tecla \)"
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 transition ${
                bypass
                  ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                  : 'border-white/10 bg-[#1e212b] text-neutral-300 hover:bg-[#272b38]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" />
              {bypass ? 'Original (sem ajuste)' : 'Antes / Depois'}
            </button>
          ) : null}
          <div className="flex items-center gap-0.5">
            {([1, 2, 3, 4, 5] as const).map((r) => (
              <button
                key={r}
                onClick={() => onSetRating(image, image.rating === r ? 0 : r)}
                className={`text-base ${r <= image.rating ? 'text-amber-400' : 'text-neutral-600 hover:text-neutral-300'}`}
              >
                ★
              </button>
            ))}
          </div>
          <button
            onClick={() => onToggleFavorite(image)}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 transition ${
              image.isFavorite
                ? 'border-rose-500/30 bg-rose-600/20 text-rose-400'
                : 'border-white/10 bg-[#1e212b] text-neutral-300 hover:bg-[#272b38]'
            }`}
          >
            <Heart className={`h-3.5 w-3.5 ${image.isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
            Favorita
          </button>
          <button
            onClick={() => onOpenPhotoshop(image)}
            className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1 font-semibold text-white transition hover:bg-sky-500"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Abrir no Photoshop
          </button>
          <button onClick={onClose} className="rounded-lg p-1.5 text-neutral-400 transition hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center p-6">
        {tables ? (
          <svg width="0" height="0" aria-hidden="true" className="pointer-events-none absolute">
            <defs>
              <filter id={filterId} colorInterpolationFilters="sRGB">
                <feComponentTransfer>
                  <feFuncR type="table" tableValues={tables.tableR} />
                  <feFuncG type="table" tableValues={tables.tableG} />
                  <feFuncB type="table" tableValues={tables.tableB} />
                </feComponentTransfer>
                <feColorMatrix type="saturate" values={String(tables.saturate)} />
              </filter>
            </defs>
          </svg>
        ) : null}
        <img
          src={originalImageSrc(image)}
          alt={image.fileName}
          onClick={(e) => e.stopPropagation()}
          style={tables ? { filter: `url(#${filterId})` } : undefined}
          className="max-h-full max-w-full rounded-lg object-contain shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
        />
        {idx > 0 ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onSelectImage(list[idx - 1].id);
            }}
            className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full border border-white/10 bg-[#14161b]/80 p-3 text-white backdrop-blur transition hover:bg-[#222631]"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        ) : null}
        {idx >= 0 && idx + 1 < list.length ? (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onSelectImage(list[idx + 1].id);
            }}
            className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full border border-white/10 bg-[#14161b]/80 p-3 text-white backdrop-blur transition hover:bg-[#222631]"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
