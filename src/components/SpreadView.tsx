import { memo, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { GripHorizontal } from 'lucide-react';
import type { FaceRect, Frame, ImageAsset, PhotoAdjustments, Spread } from '@/lib/album/types';
import { type CanvasGeometry, cropWindow, imageSrc, projectFace, type PreviewLevel } from '@/lib/album/geometry';
import { buildSvgFilterTables, hasPhotoAdjustments } from '@/lib/album/colorAdjust';

export const DND_IMAGES = 'application/x-viva-images';
export const DND_SPREAD = 'application/x-viva-spread';
export const DND_FRAME = 'application/x-viva-frame';

export interface ViewImage {
  id: string;
  fileName: string;
  filePath: string;
  aspect: number;
  fingerprint: string;
  previewVersion: number;
  faces?: FaceRect[];
  adjustments?: PhotoAdjustments;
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

export interface DraggedFramePayload {
  spreadId: string;
  frameId: string;
  imageId?: string;
}

export function readDragFrame(e: React.DragEvent): DraggedFramePayload | null {
  try {
    const raw = e.dataTransfer.getData(DND_FRAME);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DraggedFramePayload>;
    return parsed.spreadId && parsed.frameId ? { spreadId: parsed.spreadId, frameId: parsed.frameId, imageId: parsed.imageId } : null;
  } catch {
    return null;
  }
}

export const hasImageDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes(DND_IMAGES);
export const hasFrameDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes(DND_FRAME);

interface Props {
  spread: Spread;
  geometry: CanvasGeometry;
  images: Record<string, ImageAsset | ViewImage | undefined>;
  background?: string;
  level?: PreviewLevel;
  showFold?: boolean;
  frameBorderMM?: number;
  frameBorderColor?: string;
  panoramicFullBleed?: boolean;
  selectedFrameId?: string | null;
  cutFrameId?: string | null;
  bypassAdjustImageId?: string | null;
  interactiveFrames?: boolean;
  className?: string;
  style?: CSSProperties;
  dropEnabled?: boolean;
  onFrameClick?: (frame: Frame, e: React.MouseEvent) => void;
  onFrameDoubleClick?: (frame: Frame, e: React.MouseEvent) => void;
  onFrameContextMenu?: (frame: Frame, e: React.MouseEvent) => void;
  onBackgroundClick?: (pos: { x: number; y: number }, e: React.MouseEvent) => void;
  onDropFrame?: (frame: Frame, ids: string[]) => void;
  onSwapFrames?: (sourceFrameId: string, targetFrameId: string) => void;
  onCrossSpreadSwap?: (source: DraggedFramePayload, targetFrame: Frame) => void;
  onCrossSpreadMove?: (source: DraggedFramePayload) => void;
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
  borderPx,
  selected,
  hover,
  filterId,
  props,
  setHover,
}: {
  frame: Frame;
  g: CanvasGeometry;
  img: ImageAsset | ViewImage | undefined;
  level: PreviewLevel;
  borderPx: number;
  selected: boolean;
  hover: boolean;
  filterId?: string;
  props: Props;
  setHover: (id: string | null) => void;
}) {
  const [fallbackStep, setFallbackStep] = useState(0);
  const effectiveLevel = Math.max(0, level - fallbackStep) as PreviewLevel;
  const broken = fallbackStep > level;
  const aF = (frame.rect.w * g.trimW) / Math.max(1e-9, frame.rect.h * g.trimH);
  const win = img ? cropWindow(frame.crop, img.aspect, aF) : null;
  const band = g.foldBandMM / g.trimW;
  const isFullBleedPanoramic =
    props.spread.frames.length === 1 &&
    props.panoramicFullBleed !== false &&
    frame.rect.x <= 1e-4 &&
    frame.rect.y <= 1e-4 &&
    frame.rect.w >= 1 - 2e-4 &&
    frame.rect.h >= 1 - 2e-4;

  // When frame is selected, user can Pan directly via pointer drag; when unselected, dragging swaps frames
  const canDragSwap = Boolean(props.interactiveFrames && !selected && frame.imageId);
  const isCut = props.cutFrameId === frame.id;

  return (
    <div
      data-frame={frame.id}
      draggable={canDragSwap}
      onDragStart={
        canDragSwap
          ? (e) => {
              e.stopPropagation();
              e.dataTransfer.setData(
                DND_FRAME,
                JSON.stringify({ spreadId: props.spread.id, frameId: frame.id, imageId: frame.imageId }),
              );
              e.dataTransfer.effectAllowed = 'move';
            }
          : undefined
      }
      className={`absolute overflow-hidden bg-neutral-300 ${selected ? 'cursor-move' : props.interactiveFrames ? 'cursor-pointer' : ''}`}
      style={{
        left: pct(frame.rect.x),
        top: pct(frame.rect.y),
        width: pct(frame.rect.w),
        height: pct(frame.rect.h),
      }}
      onClick={(e) => {
        if (!props.onFrameClick) return;
        e.stopPropagation();
        props.onFrameClick(frame, e);
      }}
      onDoubleClick={(e) => {
        if (!props.onFrameDoubleClick) return;
        e.stopPropagation();
        props.onFrameDoubleClick(frame, e);
      }}
      onContextMenu={(e) => {
        if (!props.onFrameContextMenu) return;
        e.preventDefault();
        e.stopPropagation();
        props.onFrameContextMenu(frame, e);
      }}
      onPointerDown={props.onFramePointerDown ? (e) => props.onFramePointerDown?.(frame, e) : undefined}
      onWheel={props.onFrameWheel ? (e) => props.onFrameWheel?.(frame, e) : undefined}
      onDragOver={
        props.dropEnabled
          ? (e) => {
              if (!hasImageDrag(e) && !hasFrameDrag(e)) return;
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = hasFrameDrag(e) ? 'move' : 'copy';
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
              const frameDrag = readDragFrame(e);
              if (frameDrag) {
                if (frameDrag.spreadId === props.spread.id) {
                  if (frameDrag.frameId !== frame.id) {
                    props.onSwapFrames?.(frameDrag.frameId, frame.id);
                  }
                } else if (props.onCrossSpreadSwap) {
                  props.onCrossSpreadSwap(frameDrag, frame);
                } else {
                  props.onCrossSpreadMove?.(frameDrag);
                }
                return;
              }
              const ids = readDragIds(e);
              if (ids.length) props.onDropFrame?.(frame, ids);
            }
          : undefined
      }
    >
      {img && win && !broken ? (
        <img
          src={imageSrc(img, effectiveLevel)}
          alt=""
          draggable={false}
          loading="lazy"
          decoding="async"
          onError={() => setFallbackStep((s) => s + 1)}
          className="pointer-events-none absolute max-w-none select-none"
          style={{
            width: pct(1 / win.w),
            height: pct(1 / win.h),
            left: pct(-win.x / win.w),
            top: pct(-win.y / win.h),
            filter: filterId ? `url(#${filterId})` : undefined,
          }}
        />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-neutral-200 to-neutral-400 text-[10px] text-neutral-600">
          {img ? 'arquivo ausente' : 'vazio'}
        </div>
      )}
      {img?.faces && win
        ? img.faces.map((face, k) => {
            const r = projectFace(face, frame.rect, win);
            const onFold = !!r && r.x < g.foldX + band / 2 && r.x + r.w > g.foldX - band / 2;
            if (!onFold) return null;
            return (
              <div
                key={k}
                className="pointer-events-none absolute border-2 border-red-500"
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
      {borderPx > 0 && img && win && !broken && !isFullBleedPanoramic ? (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            boxShadow: `inset 0 0 0 ${borderPx}px ${props.frameBorderColor || '#ffffff'}`,
          }}
        />
      ) : null}
      {hover ? <div className="pointer-events-none absolute inset-0 bg-sky-400/25 ring-2 ring-inset ring-sky-300" /> : null}
      {selected ? <div className="pointer-events-none absolute inset-0 ring-2 ring-inset ring-amber-400" /> : null}
      {isCut ? (
        <>
          <div className="pointer-events-none absolute inset-0 border-2 border-dashed border-cyan-400 bg-cyan-500/10" />
          <div className="pointer-events-none absolute bottom-1.5 left-1.5 z-10 rounded bg-cyan-500/95 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-950 shadow">
            Recortada (Ctrl+V)
          </div>
        </>
      ) : null}
      {props.interactiveFrames && selected && frame.imageId ? (
        <div
          draggable={true}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDragStart={(e) => {
            e.stopPropagation();
            e.dataTransfer.setData(
              DND_FRAME,
              JSON.stringify({ spreadId: props.spread.id, frameId: frame.id, imageId: frame.imageId }),
            );
            e.dataTransfer.effectAllowed = 'move';
          }}
          title="Arrastar foto para outra lâmina"
          className="absolute right-1.5 top-1.5 z-20 flex cursor-grab items-center gap-1 rounded bg-neutral-950/85 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 shadow ring-1 ring-amber-400/60 hover:bg-neutral-900 active:cursor-grabbing"
        >
          <GripHorizontal className="h-3 w-3" />
          <span>Mover</span>
        </div>
      ) : null}
      {props.renderFrameBadge?.(frame)}
    </div>
  );
}

function SpreadViewImpl(props: Props) {
  const { spread, geometry: g, images, showFold = true, level = 1 } = props;
  const [hoverFrame, setHoverFrame] = useState<string | null>(null);
  const [hoverSpread, setHoverSpread] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const [widthPx, setWidthPx] = useState(0);
  const rawId = useId();
  const filterPrefix = rawId.replace(/[^a-zA-Z0-9_-]/g, '_');

  const { adjustedFilters, filterIdByImageId } = useMemo(() => {
    const map = new Map<string, string>();
    const list: Array<{ filterId: string; tables: ReturnType<typeof buildSvgFilterTables> }> = [];
    for (const f of spread.frames) {
      if (!f.imageId || map.has(f.imageId)) continue;
      const img = images[f.imageId];
      if (!img || f.imageId === props.bypassAdjustImageId || img.id === props.bypassAdjustImageId) continue;
      if (!hasPhotoAdjustments(img.adjustments)) continue;
      const filterId = `${filterPrefix}-img-${list.length}`;
      map.set(f.imageId, filterId);
      list.push({ filterId, tables: buildSvgFilterTables(img.adjustments) });
    }
    return { adjustedFilters: list, filterIdByImageId: map };
  }, [spread.frames, images, props.bypassAdjustImageId, filterPrefix]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const sync = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setWidthPx(w);
    };
    sync();
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0) setWidthPx(r.width);
      else sync();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const borderPx =
    (props.frameBorderMM ?? 0) > 0 && widthPx > 0
      ? Math.max(1, ((props.frameBorderMM ?? 0) / g.trimW) * widthPx)
      : 0;

  return (
    <div
      ref={containerRef}
      className={`relative select-none ring-1 ring-black/25 ${props.className ?? ''}`}
      style={{
        aspectRatio: `${g.trimW} / ${g.trimH}`,
        background: spread.background?.color ?? props.background ?? '#fff',
        ...props.style,
      }}
      onClick={(e) => {
        if (!props.onBackgroundClick) return;
        const r = e.currentTarget.getBoundingClientRect();
        props.onBackgroundClick({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }, e);
      }}
      onDragOver={
        props.dropEnabled
          ? (e) => {
              const isFrame = hasFrameDrag(e);
              if (!hasImageDrag(e) && !isFrame) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = isFrame ? 'move' : 'copy';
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
              const frameDrag = readDragFrame(e);
              if (frameDrag) {
                if (frameDrag.spreadId !== spread.id) {
                  props.onCrossSpreadMove?.(frameDrag);
                }
                return;
              }
              const ids = readDragIds(e);
              if (ids.length) props.onDropSpread?.(ids);
            }
          : undefined
      }
    >
      {adjustedFilters.length > 0 ? (
        <svg width="0" height="0" aria-hidden="true" className="pointer-events-none absolute">
          <defs>
            {adjustedFilters.map(({ filterId, tables }) => (
              <filter key={filterId} id={filterId} colorInterpolationFilters="sRGB">
                <feComponentTransfer>
                  <feFuncR type="table" tableValues={tables.tableR} />
                  <feFuncG type="table" tableValues={tables.tableG} />
                  <feFuncB type="table" tableValues={tables.tableB} />
                </feComponentTransfer>
                <feColorMatrix type="saturate" values={String(tables.saturate)} />
              </filter>
            ))}
          </defs>
        </svg>
      ) : null}

      {spread.frames.map((f) => (
        <FrameViewImpl
          key={f.id}
          frame={f}
          g={g}
          img={f.imageId ? images[f.imageId] : undefined}
          level={level}
          borderPx={borderPx}
          selected={props.selectedFrameId === f.id}
          hover={hoverFrame === f.id}
          filterId={f.imageId ? filterIdByImageId.get(f.imageId) : undefined}
          props={props}
          setHover={setHoverFrame}
        />
      ))}

      {/* Realistic lay-flat center fold crease */}
      {showFold ? (
        <div
          className="pointer-events-none absolute inset-y-0 -translate-x-1/2"
          style={{
            left: pct(g.foldX),
            width: '22px',
            background:
              'linear-gradient(to right, rgba(0,0,0,0) 0%, rgba(0,0,0,0.06) 28%, rgba(0,0,0,0.22) 48%, rgba(0,0,0,0.34) 50%, rgba(255,255,255,0.08) 52%, rgba(0,0,0,0.14) 58%, rgba(0,0,0,0.04) 76%, rgba(0,0,0,0) 100%)',
          }}
        />
      ) : null}

      {hoverSpread && !hoverFrame ? <div className="pointer-events-none absolute inset-0 ring-4 ring-inset ring-sky-400/80" /> : null}
      {props.children}
    </div>
  );
}

export const SpreadView = memo(SpreadViewImpl);
