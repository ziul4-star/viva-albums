import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  Columns2,
  ExternalLink,
  Flag,
  FlipHorizontal2,
  FlipVertical2,
  LayoutGrid,
  Lock,
  Plus,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Unlock,
} from 'lucide-react';
import type { Crop, Frame, ImageAsset, Project } from '@/lib/album/types';
import { hasPhotoAdjustments } from '@/lib/album/colorAdjust';
import {
  SpreadView,
  hasFrameDrag,
  hasImageDrag,
  readDragFrame,
  readDragIds,
  type DraggedFramePayload,
} from '@/components/SpreadView';
import { findSpread, useEd, useEditorStore } from '@/lib/album/store';
import { clampCrop, cropLossFor, cropWindow, effectiveDPI, frameAspect, geometryFor } from '@/lib/album/geometry';
import {
  addImagesToSpread,
  canvasLabel,
  computeUsage,
  flipSpreadHorizontal,
  flipSpreadVertical,
  insertSpread,
  moveImageBetweenSpreads,
  moveImageToNewSpreadAt,
  placeInFrame,
  removeImageFromSpread,
  removeSpread,
  rotateSpreadPhotos,
  splitSpread,
  swapFrameImages,
  swapImagesAcrossSpreads,
  type MoveImageResult,
} from '@/lib/album/ops';
import { describeKey } from '@/lib/album/layout';
import type { ContextMenuState } from './ContextMenu';

function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

interface CanvasAreaProps {
  onOpenPhotoshop: (img: ImageAsset) => void;
  onOpenContextMenu: (menu: ContextMenuState) => void;
  onOpenLightbox: (img: ImageAsset) => void;
  onOpenAutoBuild: () => void;
}

export function CanvasArea({
  onOpenPhotoshop,
  onOpenContextMenu,
  onOpenLightbox,
  onOpenAutoBuild,
}: CanvasAreaProps) {
  const project = useEd((s) => s.project);
  const current = useEd((s) => s.current);
  const cycling = useEd((s) => s.cycling);
  const overlays = useEd((s) => s.overlays);
  const templatesOpen = useEd((s) => s.templatesOpen);
  const adjustOpen = useEd((s) => s.adjustOpen);
  const bypassAdjustImageId = useEd((s) => s.bypassAdjustImageId);
  const selectedFrameId = useEd((s) => s.selectedFrameId);
  const cutFrameSource = useEd((s) => s.cutFrameSource);
  const store = useEditorStore();
  const [ref, size] = useElementSize<HTMLDivElement>();
  const [dropNew, setDropNew] = useState(false);
  const [sideOver, setSideOver] = useState<'prev' | 'next' | null>(null);
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const wheelGate = useRef(0);

  const g = useMemo(() => geometryFor(project), [project]);
  const usage = useMemo(() => computeUsage(project), [project]);

  const n = project.spreads.length;
  const idx = n === 0 ? -1 : Math.max(0, Math.min(current, n - 1));
  const spread = idx >= 0 ? project.spreads[idx] : null;
  const prev = idx > 0 ? project.spreads[idx - 1] : null;
  const next = idx >= 0 && idx + 1 < n ? project.spreads[idx + 1] : null;

  useEffect(() => {
    setMoveMenuOpen(false);
  }, [selectedFrameId, idx]);

  const availW = Math.max(0, size.w - 48);
  const availH = Math.max(0, size.h - 112);
  const aspect = g.trimW / g.trimH;
  const sideW = Math.min(availW * 0.11, 190);
  const mainW = Math.max(180, Math.min(availW - 2 * sideW - 56, availH * aspect));
  const st = () => store.getState();

  const dupToast = (ids: string[]) => {
    for (const id of ids) {
      const where = (usage.get(id) ?? []).filter((i) => i !== idx);
      if (where.length) {
        st().toast(`Foto também está na ${canvasLabel(where[0])}`, 'info');
        break;
      }
    }
  };

  const setCropRecipe = (spreadId: string, frameId: string, crop: Crop, mode: 'manual' | 'face' = 'manual') => (d: Project) => {
    const s = findSpread(d, spreadId);
    const f = s?.frames.find((x) => x.id === frameId);
    if (f) {
      f.crop = crop;
      f.cropMode = mode;
    }
  };

  const onDropFrame = (frame: Frame, ids: string[]) => {
    if (!spread) return;
    dupToast(ids);
    st().commit('Colocar foto no quadro', (d) => {
      const s = findSpread(d, spread.id);
      if (!s) return;
      placeInFrame(d, s, frame.id, ids[0]);
      if (ids.length > 1) addImagesToSpread(d, s, ids.slice(1));
    });
  };

  const onSwapFrames = (sourceFrameId: string, targetFrameId: string) => {
    if (!spread) return;
    st().commit('Trocar posição das fotos', (d) => {
      const s = findSpread(d, spread.id);
      if (s) swapFrameImages(d, s, sourceFrameId, targetFrameId);
    });
  };

  const onDropSpread = (ids: string[]) => {
    if (!spread) {
      st().commit('Nova lâmina com fotos', (d) => void insertSpread(d, 0, ids));
      st().setCurrent(0);
      return;
    }
    dupToast(ids);
    st().commit('Adicionar fotos à lâmina', (d) => {
      const s = findSpread(d, spread.id);
      if (s) addImagesToSpread(d, s, ids);
    });
  };

  const moveImageToTargetSpread = (fromSpreadId: string, toSpreadId: string, imageId: string, fallbackIdx: number) => {
    if (fromSpreadId === toSpreadId) return;
    let res: MoveImageResult = { moved: false, targetIndex: fallbackIdx, removedEmptySource: false };
    st().commit('Mover foto para outra lâmina', (d) => {
      res = moveImageBetweenSpreads(d, fromSpreadId, toSpreadId, imageId);
    });
    if (res.moved) {
      st().setCurrent(res.targetIndex);
      st().toast(
        res.removedEmptySource
          ? `Foto movida para ${canvasLabel(res.targetIndex)} (lâmina vazia removida)`
          : `Foto movida para ${canvasLabel(res.targetIndex)}`,
        'ok',
      );
    } else {
      st().toast('Não foi possível mover para esta lâmina (limite de 12 fotos).', 'warn');
    }
  };

  const extractImageToNewSpread = (fromSpreadId: string, insertIndex: number, imageId: string) => {
    let res: MoveImageResult = { moved: false, targetIndex: insertIndex, removedEmptySource: false };
    st().commit('Mover foto para nova lâmina', (d) => {
      res = moveImageToNewSpreadAt(d, fromSpreadId, insertIndex, imageId);
    });
    if (res.moved) {
      st().setCurrent(res.targetIndex);
      st().toast(
        res.removedEmptySource
          ? `Foto movida para nova ${canvasLabel(res.targetIndex)} (lâmina vazia removida)`
          : `Foto movida para nova ${canvasLabel(res.targetIndex)}`,
        'ok',
      );
    }
  };

  const swapWithSideSpread = (source: DraggedFramePayload, targetSpreadId: string, targetFrame: Frame) => {
    st().commit(
      'Trocar fotos entre lâminas',
      (d) => void swapImagesAcrossSpreads(d, source.spreadId, source.frameId, targetSpreadId, targetFrame.id),
    );
    st().toast('Fotos trocadas entre lâminas.', 'ok');
  };

  const dropOnSideSpreadFrame = (targetSpreadId: string, frame: Frame, ids: string[]) => {
    st().commit('Colocar foto no quadro', (d) => {
      const s = findSpread(d, targetSpreadId);
      if (!s) return;
      placeInFrame(d, s, frame.id, ids[0]);
      if (ids.length > 1) addImagesToSpread(d, s, ids.slice(1));
    });
  };

  const dropOnSideSpread = (targetSpreadId: string, ids: string[]) => {
    st().commit('Adicionar fotos à lâmina', (d) => {
      const s = findSpread(d, targetSpreadId);
      if (s) addImagesToSpread(d, s, ids);
    });
  };

  // Direct Pan when the frame is already selected (SmartAlbums feel — no tool switch needed)
  const onFramePointerDown = (frame: Frame, e: React.PointerEvent<HTMLDivElement>) => {
    if (!spread || selectedFrameId !== frame.id || !frame.imageId || e.button !== 0) return;
    const img = project.images[frame.imageId];
    if (!img) return;
    e.preventDefault();
    e.stopPropagation();
    const box = e.currentTarget.getBoundingClientRect();
    const aF = frameAspect(frame.rect, g);
    const c0 = clampCrop(frame.crop, img.aspect, aF);
    const win = cropWindow(c0, img.aspect, aF);
    const sx = e.clientX;
    const sy = e.clientY;
    let last = c0;
    let rafId = 0;
    st().beginTransient();
    const move = (ev: PointerEvent) => {
      last = clampCrop(
        {
          cx: c0.cx - ((ev.clientX - sx) / box.width) * win.w,
          cy: c0.cy - ((ev.clientY - sy) / box.height) * win.h,
          zoom: c0.zoom,
        },
        img.aspect,
        aF,
      );
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          st().updateTransient(setCropRecipe(spread.id, frame.id, last));
        });
      }
    };
    const up = () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      st().endTransient('Reenquadrar foto', setCropRecipe(spread.id, frame.id, last));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onFrameWheel = (frame: Frame, e: React.WheelEvent<HTMLDivElement>) => {
    if (!spread || selectedFrameId !== frame.id || !frame.imageId || e.altKey) return;
    const img = project.images[frame.imageId];
    if (!img) return;
    e.preventDefault();
    e.stopPropagation();
    const aF = frameAspect(frame.rect, g);
    const crop = clampCrop({ ...frame.crop, zoom: frame.crop.zoom * (e.deltaY < 0 ? 1.07 : 1 / 1.07) }, img.aspect, aF);
    st().commit('Zoom na foto', setCropRecipe(spread.id, frame.id, crop), `zoom:${frame.id}`);
  };

  const selectedFrame = spread?.frames.find((f) => f.id === selectedFrameId) ?? null;
  const selectedAsset = selectedFrame?.imageId ? project.images[selectedFrame.imageId] : undefined;

  const renderBadge = (f: Frame) => {
    const img = f.imageId ? project.images[f.imageId] : undefined;
    if (!img) return null;
    const dpi = effectiveDPI(img, f.rect, f.crop, g);
    const warn = dpi < 150 ? 'bg-red-600' : dpi < 220 ? 'bg-amber-500 text-neutral-950' : null;
    const showDiag = Boolean(overlays.diag || warn);
    const adjusted = hasPhotoAdjustments(img.adjustments);
    if (!showDiag && !adjusted) return null;
    const loss = showDiag ? cropLossFor(img.aspect, frameAspect(f.rect, g)) : 0;
    return (
      <>
        {showDiag ? (
          <div className={`pointer-events-none absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold shadow ${warn ?? 'bg-black/75 text-white'}`}>
            {overlays.diag ? `${Math.round(loss * 100)}% corte · ` : ''}
            {Math.round(dpi)} DPI
          </div>
        ) : null}
        {adjusted ? (
          <div
            className="pointer-events-none absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded bg-amber-500/90 px-1.5 py-0.5 text-[9px] font-bold text-neutral-950 shadow"
            title="Foto com ajuste de luz/cor"
          >
            <SlidersHorizontal className="h-2.5 w-2.5" />
            Ajustada
          </div>
        ) : null}
      </>
    );
  };

  if (!spread) {
    return (
      <div
        ref={ref}
        className="flex min-h-0 flex-1 flex-col items-center justify-center bg-[radial-gradient(ellipse_at_center,#1c1e24_0%,#131519_75%)] p-8 text-center"
        onDragOver={(e) => {
          if (!hasImageDrag(e)) return;
          e.preventDefault();
          setDropNew(true);
        }}
        onDragLeave={() => setDropNew(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDropNew(false);
          const ids = readDragIds(e);
          if (ids.length) onDropSpread(ids);
        }}
      >
        <div
          className={`flex max-w-md flex-col items-center rounded-2xl border-2 border-dashed p-10 shadow-2xl backdrop-blur transition ${
            dropNew ? 'border-sky-400 bg-sky-500/10' : 'border-white/15 bg-[#181b22]/90'
          }`}
        >
          <p className="text-base font-semibold text-neutral-100">Nenhuma lâmina no álbum ainda</p>
          <p className="mt-2 text-xs text-neutral-400">
            Importe suas fotos na bandeja abaixo, arraste-as para cá ou clique em Montar Álbum automaticamente.
          </p>
          <div className="mt-5 flex gap-3">
            <button
              onClick={onOpenAutoBuild}
              className="rounded-lg bg-violet-600 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-violet-950/50 transition hover:bg-violet-500"
            >
              ✦ Montar Álbum
            </button>
            <button
              onClick={() => {
                st().commit('Nova lâmina', (d) => void insertSpread(d, 0, []));
                st().setCurrent(0);
              }}
              className="rounded-lg border border-white/10 bg-[#222631] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#2b303e]"
            >
              + Lâmina Vazia
            </button>
          </div>
        </div>
      </div>
    );
  }

  const borderSummaryParts: string[] = [];
  if (project.settings.outerMargin > 0) borderSummaryParts.push(`Margem ${project.settings.outerMargin} mm`);
  if (project.settings.photoSpacing > 0) borderSummaryParts.push(`Espaço ${project.settings.photoSpacing} mm`);
  if ((project.settings.frameBorderMM ?? 0) > 0) borderSummaryParts.push(`Filete ${project.settings.frameBorderMM} mm`);
  const borderSummary = borderSummaryParts.length ? borderSummaryParts.join(' · ') : 'Sangria total';

  return (
    <div
      ref={ref}
      className="relative min-h-0 flex-1 overflow-hidden bg-[radial-gradient(ellipse_at_center,#1c1e24_0%,#131519_75%)]"
      onClick={() => {
        if (st().cycling) st().confirmCycling();
        st().set({ selectedFrameId: null });
      }}
      onWheel={(e) => {
        if (!e.altKey) return;
        const now = Date.now();
        if (now - wheelGate.current < 150) return;
        wheelGate.current = now;
        st().cycle(e.deltaY > 0 ? 1 : -1);
      }}
    >
      {/* 3-Spread Carousel */}
      <div className="absolute inset-x-0 top-0 flex items-center justify-center gap-6 px-6" style={{ height: Math.max(0, size.h - 102) }}>
        {/* Previous spread */}
        <div style={{ width: sideW }} className="flex shrink-0 justify-end">
          {prev ? (
            <div
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                st().setCurrent(idx - 1);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  st().setCurrent(idx - 1);
                }
              }}
              onDragOverCapture={(e) => {
                if (hasImageDrag(e) || hasFrameDrag(e)) setSideOver('prev');
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setSideOver((v) => (v === 'prev' ? null : v));
                }
              }}
              onDropCapture={() => setSideOver(null)}
              className={`w-full cursor-pointer rounded shadow-[0_12px_32px_rgba(0,0,0,0.6)] transition ${
                sideOver === 'prev'
                  ? 'scale-[1.03] opacity-100 ring-2 ring-sky-400'
                  : 'opacity-40 hover:opacity-80'
              }`}
              title="Lâmina anterior (↑) — ou solte uma foto aqui para mover"
            >
              <SpreadView
                spread={prev}
                geometry={g}
                images={project.images}
                background={project.settings.background.color}
                frameBorderMM={project.settings.frameBorderMM}
                frameBorderColor={project.settings.frameBorderColor}
                panoramicFullBleed={project.settings.panoramicFullBleed}
                level={0}
                dropEnabled
                onDropFrame={(f, ids) => dropOnSideSpreadFrame(prev.id, f, ids)}
                onDropSpread={(ids) => dropOnSideSpread(prev.id, ids)}
                onCrossSpreadSwap={(source, targetFrame) => swapWithSideSpread(source, prev.id, targetFrame)}
                onCrossSpreadMove={(source) => {
                  if (source.imageId) moveImageToTargetSpread(source.spreadId, prev.id, source.imageId, idx - 1);
                }}
              />
            </div>
          ) : null}
        </div>

        {/* Active spread */}
        <div className="relative flex flex-col items-center">
          <div style={{ width: mainW }} className="relative shrink-0 shadow-[0_26px_70px_-14px_rgba(0,0,0,0.88),0_10px_28px_rgba(0,0,0,0.65)]">
            <SpreadView
              spread={spread}
              geometry={g}
              images={project.images}
              background={project.settings.background.color}
              frameBorderMM={project.settings.frameBorderMM}
              frameBorderColor={project.settings.frameBorderColor}
              panoramicFullBleed={project.settings.panoramicFullBleed}
              level={1}
              showFold={overlays.fold}
              selectedFrameId={selectedFrameId}
              cutFrameId={cutFrameSource?.spreadId === spread.id ? cutFrameSource.frameId : null}
              bypassAdjustImageId={bypassAdjustImageId}
              interactiveFrames
              dropEnabled
              onFrameClick={(f) => st().set({ selectedFrameId: f.id === selectedFrameId ? null : f.id })}
              onFrameDoubleClick={(f) => {
                const img = f.imageId ? project.images[f.imageId] : undefined;
                if (img) onOpenLightbox(img);
              }}
              onFrameContextMenu={(f, e) => {
                const img = f.imageId ? project.images[f.imageId] : undefined;
                if (!img) return;
                st().set({ selectedFrameId: f.id });
                onOpenContextMenu({ x: e.clientX, y: e.clientY, image: img, spreadId: spread.id, frameId: f.id });
              }}
              onBackgroundClick={(_pos, e) => {
                e.stopPropagation();
                st().set({ selectedFrameId: null });
              }}
              onDropFrame={onDropFrame}
              onSwapFrames={onSwapFrames}
              onDropSpread={onDropSpread}
              onFramePointerDown={onFramePointerDown}
              onFrameWheel={onFrameWheel}
              renderFrameBadge={renderBadge}
            >
              {spread.frames.length === 0 ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-neutral-400">
                  Arraste fotos da bandeja para cá — o layout é montado automaticamente.
                </div>
              ) : null}
            </SpreadView>

            {/* Floating toolbar when a frame is selected (Zoom, Reset, Move across spreads, Adjust, Photoshop, Remove) */}
            {selectedFrame && selectedAsset ? (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute -top-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-xl border border-white/10 bg-[#14161b]/95 px-2.5 py-1.5 text-xs shadow-[0_12px_32px_rgba(0,0,0,0.65)] backdrop-blur-md"
              >
                <span className="max-w-24 truncate text-[11px] font-medium text-neutral-200">{selectedAsset.fileName}</span>
                <span className="h-3.5 w-px bg-white/10" />
                <label className="flex items-center gap-1.5 text-[11px] text-neutral-300">
                  Zoom
                  <input
                    type="range"
                    min={1}
                    max={4}
                    step={0.05}
                    value={selectedFrame.crop.zoom}
                    onChange={(e) => {
                      const z = Number(e.target.value);
                      const aF = frameAspect(selectedFrame.rect, g);
                      const crop = clampCrop({ ...selectedFrame.crop, zoom: z }, selectedAsset.aspect, aF);
                      st().commit('Ajustar zoom', setCropRecipe(spread.id, selectedFrame.id, crop), `zoom:${selectedFrame.id}`);
                    }}
                    className="w-16 accent-amber-500"
                  />
                  <span className="w-8 tabular-nums text-neutral-400">{selectedFrame.crop.zoom.toFixed(1)}×</span>
                </label>
                <button
                  onClick={() => {
                    const aF = frameAspect(selectedFrame.rect, g);
                    const crop = clampCrop({ cx: 0.5, cy: 0.5, zoom: 1 }, selectedAsset.aspect, aF);
                    st().commit('Centralizar enquadramento', setCropRecipe(spread.id, selectedFrame.id, crop, 'face'));
                  }}
                  title="Resetar enquadramento"
                  className="rounded-lg p-1 text-neutral-300 transition hover:bg-white/10 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <span className="h-3.5 w-px bg-white/10" />
                <div className="relative flex items-center gap-0.5">
                  <button
                    disabled={idx <= 0}
                    onClick={() => {
                      if (!prev) return;
                      moveImageToTargetSpread(spread.id, prev.id, selectedAsset.id, idx - 1);
                    }}
                    title="Mover para lâmina anterior (Ctrl+Shift+←)"
                    aria-label="Mover para lâmina anterior"
                    className="rounded-lg p-1 text-neutral-200 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => setMoveMenuOpen((o) => !o)}
                    title="Mover foto para outra lâmina"
                    className={`flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[11px] font-medium transition ${
                      moveMenuOpen
                        ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                        : 'border-white/10 bg-white/5 text-neutral-200 hover:bg-white/15 hover:text-white'
                    }`}
                  >
                    <span>Mover p/…</span>
                    <ChevronDown className="h-3 w-3" />
                  </button>
                  <button
                    disabled={idx + 1 >= n}
                    onClick={() => {
                      if (!next) return;
                      moveImageToTargetSpread(spread.id, next.id, selectedAsset.id, idx + 1);
                    }}
                    title="Mover para próxima lâmina (Ctrl+Shift+→)"
                    aria-label="Mover para próxima lâmina"
                    className="rounded-lg p-1 text-neutral-200 transition hover:bg-white/10 hover:text-white disabled:opacity-30"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  {moveMenuOpen ? (
                    <>
                      <div className="fixed inset-0 z-40" onClick={() => setMoveMenuOpen(false)} />
                      <div className="absolute left-0 top-full z-50 mt-2 max-h-64 w-56 overflow-y-auto rounded-xl border border-white/10 bg-[#181b22]/98 p-1.5 text-xs text-neutral-200 shadow-[0_18px_48px_rgba(0,0,0,0.75)] backdrop-blur-xl">
                        <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                          Mover foto para
                        </div>
                        {project.spreads.map((sp, spIdx) => {
                          const isCurrent = sp.id === spread.id;
                          const photoCount = sp.frames.filter((f) => Boolean(f.imageId)).length;
                          return (
                            <button
                              key={sp.id}
                              disabled={isCurrent}
                              onClick={() => {
                                setMoveMenuOpen(false);
                                moveImageToTargetSpread(spread.id, sp.id, selectedAsset.id, spIdx);
                              }}
                              className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition ${
                                isCurrent
                                  ? 'bg-amber-500/15 font-semibold text-amber-300'
                                  : 'hover:bg-white/10 hover:text-white'
                              }`}
                            >
                              <span>
                                Lâmina {spIdx + 1}
                                {isCurrent ? ' (atual)' : ''}
                              </span>
                              <span className="text-[10px] tabular-nums text-neutral-400">
                                {photoCount} {photoCount === 1 ? 'foto' : 'fotos'}
                              </span>
                            </button>
                          );
                        })}
                        <div className="my-1 border-t border-white/10" />
                        <button
                          onClick={() => {
                            setMoveMenuOpen(false);
                            extractImageToNewSpread(spread.id, idx + 1, selectedAsset.id);
                          }}
                          className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left font-medium text-sky-300 transition hover:bg-sky-500/15"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>+ Nova lâmina ao lado</span>
                        </button>
                      </div>
                    </>
                  ) : null}
                </div>
                <span className="h-3.5 w-px bg-white/10" />
                <button
                  onClick={() => st().set({ adjustOpen: !adjustOpen })}
                  title="Ajustar luz e cor desta foto (A)"
                  className={`flex items-center gap-1 rounded-lg border px-2 py-0.5 font-semibold transition ${
                    adjustOpen || hasPhotoAdjustments(selectedAsset.adjustments)
                      ? 'border-amber-400/40 bg-amber-500/20 text-amber-300 hover:bg-amber-500/35'
                      : 'border-white/10 bg-white/5 text-neutral-200 hover:bg-white/15 hover:text-white'
                  }`}
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  Ajustar Luz
                </button>
                <button
                  onClick={() => onOpenPhotoshop(selectedAsset)}
                  title="Abrir no Photoshop (Ctrl+E)"
                  className="flex items-center gap-1 rounded-lg border border-sky-400/20 bg-sky-500/20 px-2 py-0.5 font-semibold text-sky-300 transition hover:bg-sky-500/35"
                >
                  <ExternalLink className="h-3 w-3" />
                  Photoshop
                </button>
                <button
                  onClick={() => {
                    st().commit('Remover foto da lâmina', (d) => {
                      const s = findSpread(d, spread.id);
                      if (s) removeImageFromSpread(d, s, selectedAsset.id);
                    });
                    st().set({ selectedFrameId: null });
                  }}
                  title="Remover foto desta lâmina (Del)"
                  className="rounded-lg p-1 text-neutral-400 transition hover:bg-red-500/20 hover:text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}
          </div>

          {/* Left / Right page indicator + discrete border/margin badge under spread */}
          <div className="mt-2 flex w-full items-center justify-between px-1 text-[10px] font-medium text-neutral-500">
            <span>Página {idx * 2 + 1}</span>
            <div className="flex items-center gap-2">
              <span>
                {project.albumSpec.name} · {project.albumSpec.spreadWidthCM}×{project.albumSpec.spreadHeightCM} cm
              </span>
              <span className="rounded-full border border-white/10 bg-[#14161b]/80 px-2 py-0.5 text-[10px] text-neutral-400">
                {borderSummary}
              </span>
            </div>
            <span>Página {idx * 2 + 2}</span>
          </div>
        </div>

        {/* Next spread or + new spread dropzone */}
        <div style={{ width: sideW }} className="flex shrink-0 justify-start">
          {next ? (
            <div
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                st().setCurrent(idx + 1);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  st().setCurrent(idx + 1);
                }
              }}
              onDragOverCapture={(e) => {
                if (hasImageDrag(e) || hasFrameDrag(e)) setSideOver('next');
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setSideOver((v) => (v === 'next' ? null : v));
                }
              }}
              onDropCapture={() => setSideOver(null)}
              className={`w-full cursor-pointer rounded shadow-[0_12px_32px_rgba(0,0,0,0.6)] transition ${
                sideOver === 'next'
                  ? 'scale-[1.03] opacity-100 ring-2 ring-sky-400'
                  : 'opacity-40 hover:opacity-80'
              }`}
              title="Próxima lâmina (↓) — ou solte uma foto aqui para mover"
            >
              <SpreadView
                spread={next}
                geometry={g}
                images={project.images}
                background={project.settings.background.color}
                frameBorderMM={project.settings.frameBorderMM}
                frameBorderColor={project.settings.frameBorderColor}
                panoramicFullBleed={project.settings.panoramicFullBleed}
                level={0}
                dropEnabled
                onDropFrame={(f, ids) => dropOnSideSpreadFrame(next.id, f, ids)}
                onDropSpread={(ids) => dropOnSideSpread(next.id, ids)}
                onCrossSpreadSwap={(source, targetFrame) => swapWithSideSpread(source, next.id, targetFrame)}
                onCrossSpreadMove={(source) => {
                  if (source.imageId) moveImageToTargetSpread(source.spreadId, next.id, source.imageId, idx + 1);
                }}
              />
            </div>
          ) : (
            <div
              onClick={(e) => {
                e.stopPropagation();
                st().commit('Nova lâmina', (d) => void insertSpread(d, d.spreads.length, []));
                st().setCurrent(n);
              }}
              onDragOver={(e) => {
                if (!hasImageDrag(e) && !hasFrameDrag(e)) return;
                e.preventDefault();
                if (hasFrameDrag(e)) e.dataTransfer.dropEffect = 'move';
                setDropNew(true);
              }}
              onDragLeave={() => setDropNew(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDropNew(false);
                const frameDrag = readDragFrame(e);
                if (frameDrag?.imageId) {
                  extractImageToNewSpread(frameDrag.spreadId, n, frameDrag.imageId);
                  return;
                }
                const dropped = readDragIds(e);
                if (!dropped.length) return;
                st().commit('Nova lâmina com fotos', (d) => void insertSpread(d, d.spreads.length, dropped));
                st().setCurrent(n);
              }}
              className={`flex w-full cursor-pointer items-center justify-center rounded-lg border-2 border-dashed p-2 text-center text-[11px] transition ${
                dropNew
                  ? 'border-sky-400 bg-sky-400/10 text-sky-200'
                  : 'border-white/15 bg-white/[0.02] text-neutral-500 hover:border-white/30 hover:text-neutral-300'
              }`}
              style={{ aspectRatio: `${g.trimW} / ${g.trimH}` }}
            >
              + nova lâmina
              <br />
              (solte fotos aqui)
            </div>
          )}
        </div>
      </div>

      {/* Bottom Spread Control Bar — Floating Pill Dock */}
      <div className="pointer-events-none absolute inset-x-0 bottom-3 flex flex-col items-center justify-center gap-1.5 px-4">
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-[11px] text-neutral-400">
          <span className="font-semibold text-neutral-100">
            Lâmina {idx + 1} de {n}
          </span>
          <span>
            págs. {idx * 2 + 1}–{idx * 2 + 2}
          </span>
          {spread.layout.treeKey ? <span className="text-neutral-300">{describeKey(spread.layout.treeKey)}</span> : null}
          {cycling && cycling.spreadId === spread.id ? (
            <span className="font-semibold text-amber-300">
              Variação {cycling.index + 1}/{cycling.candidates.length} · Enter confirma · Esc cancela
            </span>
          ) : spread.frames.length > 0 ? (
            <span className="text-neutral-500">← / → layouts · arraste 1 foto sobre outra para trocar</span>
          ) : null}
        </div>

        <div
          onClick={(e) => e.stopPropagation()}
          className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 rounded-xl border border-white/10 bg-[#14161b]/90 px-2.5 py-1.5 text-xs shadow-[0_12px_36px_rgba(0,0,0,0.65)] backdrop-blur-md"
        >
          <Btn onClick={() => st().cycle(-1)} disabled={!spread.frames.length} title="Layout anterior (←)">
            ◀
          </Btn>
          <Btn onClick={() => st().cycle(1)} disabled={!spread.frames.length} title="Próximo layout (→)">
            ▶
          </Btn>
          {cycling && cycling.spreadId === spread.id ? (
            <>
              <Btn onClick={() => st().confirmCycling()} className="border-amber-400/50 bg-amber-500 font-semibold text-neutral-950 hover:bg-amber-400">
                Confirmar
              </Btn>
              <Btn onClick={() => st().cancelCycling()}>Cancelar</Btn>
            </>
          ) : null}

          <Btn
            onClick={() => st().set({ templatesOpen: !templatesOpen })}
            className={templatesOpen ? 'border-amber-500/40 bg-amber-500/20 text-amber-300' : ''}
            title="Ver todos os templates visuais desta lâmina"
          >
            <span className="flex items-center gap-1">
              <LayoutGrid className="h-3.5 w-3.5" />
              Templates
            </span>
          </Btn>

          <Btn
            onClick={() => {
              const opening = !adjustOpen;
              const hasValidSelected = Boolean(
                selectedFrameId && spread.frames.some((f) => f.id === selectedFrameId && f.imageId),
              );
              const firstWithImage = spread.frames.find((f) => Boolean(f.imageId));
              st().set({
                adjustOpen: opening,
                ...(opening && !hasValidSelected && firstWithImage ? { selectedFrameId: firstWithImage.id } : {}),
              });
            }}
            className={adjustOpen ? 'border-amber-500/40 bg-amber-500/20 text-amber-300' : ''}
            title="Ajustar luz e cor da foto selecionada (A)"
          >
            <span className="flex items-center gap-1">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Ajustar
            </span>
          </Btn>

          <span className="mx-0.5 h-4 w-px bg-white/10" />

          <Btn
            disabled={!spread.frames.length}
            onClick={() =>
              st().commit('Espelhar lâmina (H)', (d) => {
                const s = findSpread(d, spread.id);
                if (s) flipSpreadHorizontal(d, s);
              })
            }
            title="Espelhar layout horizontalmente (M)"
          >
            <FlipHorizontal2 className="h-3.5 w-3.5" />
          </Btn>
          <Btn
            disabled={!spread.frames.length}
            onClick={() =>
              st().commit('Espelhar lâmina (V)', (d) => {
                const s = findSpread(d, spread.id);
                if (s) flipSpreadVertical(d, s);
              })
            }
            title="Espelhar layout verticalmente"
          >
            <FlipVertical2 className="h-3.5 w-3.5" />
          </Btn>
          <Btn
            disabled={spread.frames.length < 2}
            onClick={() =>
              st().commit('Alternar posição das fotos', (d) => {
                const s = findSpread(d, spread.id);
                if (s) rotateSpreadPhotos(d, s);
              })
            }
            title="Rodar fotos entre os quadros (T)"
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
          </Btn>
          <Btn
            disabled={spread.frames.length < 2}
            onClick={() => {
              st().commit('Dividir lâmina em duas', (d) => void splitSpread(d, idx));
              st().toast('Lâmina dividida em 2.', 'ok');
            }}
            title="Dividir fotos desta lâmina em 2 lâminas"
          >
            <Scissors className="h-3.5 w-3.5" />
          </Btn>

          <label
            className="flex cursor-pointer items-center gap-1 rounded-lg border border-white/5 bg-[#1e212b] px-2 py-1 text-neutral-300 transition hover:border-white/15 hover:bg-[#272b38]"
            title="Cor de fundo desta lâmina"
          >
            <input
              type="color"
              value={spread.background?.color ?? project.settings.background.color}
              onChange={(e) => {
                const c = e.target.value;
                st().commit(
                  'Cor de fundo da lâmina',
                  (d) => {
                    const s = findSpread(d, spread.id);
                    if (s) s.background = { color: c };
                  },
                  `bg:${spread.id}`,
                );
              }}
              className="h-3.5 w-4 cursor-pointer border-0 bg-transparent p-0"
            />
          </label>

          <span className="mx-0.5 h-4 w-px bg-white/10" />

          <Btn
            onClick={() =>
              st().commit(spread.layout.locked ? 'Destravar lâmina' : 'Travar lâmina', (d) => {
                const s = findSpread(d, spread.id);
                if (s) s.layout.locked = !s.layout.locked;
              })
            }
            className={spread.layout.locked ? 'border-sky-500/40 bg-sky-600/80 text-white hover:bg-sky-600' : ''}
            title="Travar lâmina contra alterações automáticas (L)"
          >
            <span className="flex items-center gap-1">
              {spread.layout.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              {spread.layout.locked ? 'Travada' : 'Travar'}
            </span>
          </Btn>

          <Btn
            onClick={() =>
              st().commit(spread.flagged ? 'Desmarcar revisão' : 'Marcar para revisão', (d) => {
                const s = findSpread(d, spread.id);
                if (s) s.flagged = !s.flagged;
              })
            }
            className={spread.flagged ? 'border-rose-500/40 bg-rose-600 text-white hover:bg-rose-500' : ''}
            title="Marcar lâmina para revisão local"
          >
            <Flag className="h-3.5 w-3.5" />
          </Btn>

          <Btn
            onClick={() => {
              st().commit('Nova lâmina', (d) => void insertSpread(d, idx + 1, []));
              st().setCurrent(idx + 1);
            }}
            title="Inserir nova lâmina depois desta"
          >
            <span className="flex items-center gap-1">
              <Plus className="h-3.5 w-3.5" />
              Lâmina
            </span>
          </Btn>

          {confirmRemoveId === spread.id ? (
            <div className="flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-950/90 px-2 py-0.5 text-xs text-red-200">
              <span>Excluir?</span>
              <Btn
                onClick={() => {
                  setConfirmRemoveId(null);
                  st().commit('Remover lâmina', (d) => removeSpread(d, idx));
                  st().setCurrent(Math.max(0, Math.min(idx, n - 2)));
                }}
                className="border-red-500/40 bg-red-600 text-white hover:bg-red-500"
              >
                Sim
              </Btn>
              <Btn onClick={() => setConfirmRemoveId(null)}>Não</Btn>
            </div>
          ) : (
            <Btn
              onClick={() => {
                if (spread.frames.length > 0) {
                  setConfirmRemoveId(spread.id);
                  return;
                }
                st().commit('Remover lâmina', (d) => removeSpread(d, idx));
                st().setCurrent(Math.max(0, Math.min(idx, n - 2)));
              }}
              className="hover:border-red-500/30 hover:bg-red-900/60 hover:text-red-200"
              title="Excluir esta lâmina"
            >
              <Columns2 className="hidden" />
              <Trash2 className="h-3.5 w-3.5" />
            </Btn>
          )}
        </div>
      </div>
    </div>
  );
}

function Btn({
  children,
  onClick,
  disabled,
  className = '',
  title,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  title?: string;
}) {
  return (
    <button
      title={title}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`rounded-lg border border-white/5 bg-[#1e212b] px-2.5 py-1 text-neutral-200 transition hover:border-white/15 hover:bg-[#272b38] disabled:opacity-30 ${className}`}
    >
      {children}
    </button>
  );
}
