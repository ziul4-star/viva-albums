'use client';
import { memo, useState, type CSSProperties, type ReactNode } from 'react';
import type { CanvasGeometrySnapshot, FaceRect, Frame, ImageSource, Spread } from '@/lib/album/types';
import { cropWindow, imageSrc, projectFace, type PreviewLevel } from '@/lib/album/geometry';
import { healServerPreviewFromElement } from '@/lib/album/export';

export const DND_IMAGES = 'application/x-lamina-images';
export const DND_SPREAD = 'application/x-lamina-spread';

export interface ViewImage {
  aspect: number;
  fingerprint: string;
  source: ImageSource;
  faces?: FaceRect[];
}

export interface ViewGeometry extends CanvasGeometrySnapshot {
  bleed?: number;
  safeZoneMM?: number;
  spineMM?: number;
  hingeMM?: number;
  frontX?: number;
  pageW?: number;
}

export interface SpreadOverlays {
  bleed?: boolean;
  safe?: boolean;
  fold?: boolean;
  faces?: boolean;
}

export function readDragIds(e: React.DragEvent): string[] {
  try {
    const raw = e.dataTransfer.getData(DND_IMAGES);
    const ids = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const hasImageDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes(DND_IMAGES);

interface Props {
  spread: Spread;
  geometry: ViewGeometry;
  images: Record<string, ViewImage | undefined>;
  background?: string;
  level?: PreviewLevel;
  overlays?: SpreadOverlays;
  selectedFrameId?: string | null;
  className?: string;
  style?: CSSProperties;
  dropEnabled?: boolean;
  onFrameClick?: (frame: Frame, e: React.MouseEvent) => void;
  onBackgroundClick?: (pos: { x: number; y: number }, e: React.MouseEvent) => void;
  onDropFrame?: (frame: Frame, ids: string[]) => void;
  onDropSpread?: (ids: string[]) => void;
  onFramePointerDown?: (frame: Frame, e: React.PointerEvent<HTMLDivElement>) => void;
  onFrameWheel?: (frame: Frame, e: React.WheelEvent<HTMLDivElement>) => void;
  renderFrameBadge?: (frame: Frame) => ReactNode;
  children?: ReactNode;
}

const pct = (v: number) => `${(v * 100).toFixed(4)}%`;

function FrameViewImpl({
  frame,
  g,
  img,
  level,
  showFaces,
  selected,
  hover,
  props,
  setHover,
}: {
  frame: Frame;
  g: ViewGeometry;
  img: ViewImage | undefined;
  level: PreviewLevel;
  showFaces: boolean;
  selected: boolean;
  hover: boolean;
  props: Props;
  setHover: (id: string | null) => void;
}) {
  const [fallbackStep, setFallbackStep] = useState(0);
  const effectiveLevel = Math.max(0, level - fallbackStep) as PreviewLevel;
  const broken = fallbackStep > level;
  const aF = (frame.rect.w * g.trimW) / Math.max(1e-9, frame.rect.h * g.trimH);
  const win = img ? cropWindow(frame.crop, img.aspect, aF) : null;
  const band = g.foldBandMM / g.trimW;
  return (
    <div
      data-frame={frame.id}
      className="absolute overflow-hidden bg-neutral-300"
      style={{ left: pct(frame.rect.x), top: pct(frame.rect.y), width: pct(frame.rect.w), height: pct(frame.rect.h) }}
      onClick={(e) => {
        if (!props.onFrameClick) return;
        e.stopPropagation();
        props.onFrameClick(frame, e);
      }}
      onPointerDown={props.onFramePointerDown ? (e) => props.onFramePointerDown?.(frame, e) : undefined}
      onWheel={props.onFrameWheel ? (e) => props.onFrameWheel?.(frame, e) : undefined}
      onDragOver={
        props.dropEnabled
          ? (e) => {
              if (!hasImageDrag(e)) return;
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = 'copy';
              setHover(frame.id);
            }
          : undefined
      }
      onDragLeave={props.dropEnabled ? () => setHover(null) : undefined}
      onDrop={
        props.dropEnabled
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              setHover(null);
              const ids = readDragIds(e);
              if (ids.length) props.onDropFrame?.(frame, ids);
            }
          : undefined
      }
    >
      {img && win && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageSrc(img, effectiveLevel)}
          alt=""
          draggable={false}
          loading="lazy"
          decoding="async"
          onLoad={(e) => {
            if (img.source.kind === 'upload') {
              healServerPreviewFromElement(img.fingerprint, e.currentTarget);
            }
          }}
          onError={() => setFallbackStep((s) => s + 1)}
          className="pointer-events-none absolute max-w-none select-none"
          style={{ width: pct(1 / win.w), height: pct(1 / win.h), left: pct(-win.x / win.w), top: pct(-win.y / win.h) }}
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-neutral-200 to-neutral-400 text-[10px] text-neutral-600">
          {img ? 'prévia indisponível' : 'vazio'}
        </div>
      )}
      {showFaces && img?.faces && win
        ? img.faces.map((face, k) => {
            const onFold = (() => {
              const r = projectFace(face, frame.rect, win);
              return !!r && r.x < g.foldX + band / 2 && r.x + r.w > g.foldX - band / 2;
            })();
            return (
              <div
                key={k}
                className={`pointer-events-none absolute border-2 ${onFold ? 'border-red-500' : 'border-yellow-300'}`}
                style={{
                  left: pct((face.x - win.x) / win.w),
                  top: pct((face.y - win.y) / win.h),
                  width: pct(face.w / win.w),
                  height: pct(face.h / win.h),
                }}
              />
            );
          })
        : null}
      {hover ? <div className="pointer-events-none absolute inset-0 bg-sky-400/30 ring-2 ring-inset ring-sky-300" /> : null}
      {selected ? <div className="pointer-events-none absolute inset-0 ring-2 ring-inset ring-amber-400" /> : null}
      {props.renderFrameBadge?.(frame)}
    </div>
  );
}

function SpreadViewImpl(props: Props) {
  const { spread, geometry: g, images, overlays = {}, level = 1 } = props;
  const [hoverFrame, setHoverFrame] = useState<string | null>(null);
  const [hoverSpread, setHoverSpread] = useState(false);
  const band = g.foldBandMM / g.trimW;
  const bx = (g.bleed ?? 0) / g.trimW;
  const by = (g.bleed ?? 0) / g.trimH;
  const sx = (g.safeZoneMM ?? 0) / g.trimW;
  const sy = (g.safeZoneMM ?? 0) / g.trimH;
  return (
    <div
      className={`relative select-none ${props.className ?? ''}`}
      style={{ aspectRatio: `${g.trimW} / ${g.trimH}`, background: spread.background?.color ?? props.background ?? '#fff', ...props.style }}
      onClick={(e) => {
        if (!props.onBackgroundClick) return;
        const r = e.currentTarget.getBoundingClientRect();
        props.onBackgroundClick({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }, e);
      }}
      onDragOver={
        props.dropEnabled
          ? (e) => {
              if (!hasImageDrag(e)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
              setHoverSpread(true);
            }
          : undefined
      }
      onDragLeave={props.dropEnabled ? () => setHoverSpread(false) : undefined}
      onDrop={
        props.dropEnabled
          ? (e) => {
              e.preventDefault();
              setHoverSpread(false);
              const ids = readDragIds(e);
              if (ids.length) props.onDropSpread?.(ids);
            }
          : undefined
      }
    >
      {spread.frames.map((f) => (
        <FrameViewImpl
          key={f.id}
          frame={f}
          g={g}
          img={f.imageId ? images[f.imageId] : undefined}
          level={level}
          showFaces={!!overlays.faces}
          selected={props.selectedFrameId === f.id}
          hover={hoverFrame === f.id}
          props={props}
          setHover={setHoverFrame}
        />
      ))}

      {g.kind === 'cover' && g.frontX !== undefined ? (
        <>
          <div className="pointer-events-none absolute inset-y-0 bg-neutral-900/10" style={{ left: pct(g.foldX - band / 2), width: pct(band) }} />
          <div className="pointer-events-none absolute inset-y-0 border-l border-dashed border-neutral-500/60" style={{ left: pct(g.frontX / g.trimW) }} />
          <div
            className="pointer-events-none absolute inset-y-0 border-l border-dashed border-neutral-500/60"
            style={{ left: pct((g.trimW - g.frontX) / g.trimW) }}
          />
          <div
            className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-90 text-[9px] font-semibold tracking-[0.3em] text-neutral-500"
            style={{ left: pct(g.foldX) }}
          >
            LOMBADA
          </div>
        </>
      ) : null}

      {overlays.fold && g.kind === 'spread' ? (
        <>
          <div className="pointer-events-none absolute inset-y-0 bg-neutral-500/25" style={{ left: pct(g.foldX - band / 2), width: pct(band) }} />
          <div className="pointer-events-none absolute inset-y-0 w-px bg-neutral-800/60" style={{ left: pct(g.foldX) }} />
        </>
      ) : null}
      {!overlays.fold && g.kind === 'spread' ? (
        <div className="pointer-events-none absolute inset-y-0 w-px bg-neutral-400/40" style={{ left: pct(g.foldX) }} />
      ) : null}

      {overlays.safe && sx > 0 ? (
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div
            className="absolute border border-dashed border-blue-500"
            style={{ left: pct(sx), top: pct(sy), right: pct(sx), bottom: pct(sy), boxShadow: '0 0 0 9999px rgba(59,130,246,0.12)' }}
          />
        </div>
      ) : null}

      {overlays.bleed && bx > 0 ? (
        <>
          <div className="pointer-events-none absolute bg-red-500/25" style={{ left: pct(-bx), width: pct(1 + 2 * bx), top: pct(-by), height: pct(by) }} />
          <div className="pointer-events-none absolute bg-red-500/25" style={{ left: pct(-bx), width: pct(1 + 2 * bx), top: '100%', height: pct(by) }} />
          <div className="pointer-events-none absolute bg-red-500/25" style={{ left: pct(-bx), width: pct(bx), top: 0, height: '100%' }} />
          <div className="pointer-events-none absolute bg-red-500/25" style={{ left: '100%', width: pct(bx), top: 0, height: '100%' }} />
        </>
      ) : null}

      {hoverSpread && !hoverFrame ? <div className="pointer-events-none absolute inset-0 ring-4 ring-inset ring-sky-400/80" /> : null}
      {props.children}
    </div>
  );
}

export const SpreadView = memo(SpreadViewImpl);
