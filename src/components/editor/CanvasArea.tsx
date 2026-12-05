'use client';
import { useEffect, useRef, useState } from 'react';
import type { Crop, Frame, Project } from '@/lib/album/types';
import { SpreadView, hasImageDrag, readDragIds } from '@/components/SpreadView';
import { findSpread, useEd, useEditorStore } from '@/lib/album/store';
import { clampCrop, cropLossFor, cropWindow, effectiveDPI, frameAspect, geometryFor } from '@/lib/album/geometry';
import {
  addImagesToSpread,
  canvasLabel,
  computeUsage,
  coverAcceptsPhotos,
  insertSpread,
  layoutFresh,
  photosFor,
  placeInFrame,
  removeSpread,
  spreadImageIds,
} from '@/lib/album/ops';
import { WEIGHTS, describeKey, scoreFrames, weightedScore } from '@/lib/album/layout';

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

const f2 = (v: number) => v.toFixed(2);

export function CanvasArea() {
  const project = useEd((s) => s.project);
  const current = useEd((s) => s.current);
  const cycling = useEd((s) => s.cycling);
  const overlays = useEd((s) => s.overlays);
  const tool = useEd((s) => s.tool);
  const selectedFrameId = useEd((s) => s.selectedFrameId);
  const proof = useEd((s) => s.proof);
  const store = useEditorStore();
  const [ref, size] = useElementSize<HTMLDivElement>();
  const [dropNew, setDropNew] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const wheelGate = useRef(0);

  const n = project.spreads.length;
  const idx = Math.max(-1, Math.min(current, n - 1));
  const spread = idx < 0 ? project.cover : project.spreads[idx];
  const prev = idx >= 0 ? (idx === 0 ? project.cover : project.spreads[idx - 1]) : null;
  const next = idx + 1 < n ? project.spreads[idx + 1] : null;
  const g = geometryFor(project, spread);
  const usage = computeUsage(project);

  const availW = Math.max(0, size.w - 48);
  const availH = Math.max(0, size.h - 104);
  const aspect = g.trimW / g.trimH;
  const sideW = Math.min(availW * 0.12, 220);
  const mainW = Math.max(120, Math.min(availW - 2 * sideW - 48, availH * aspect));
  const level = mainW > 1500 ? 2 : 1;
  const st = () => store.getState();

  const dupToast = (ids: string[]) => {
    for (const id of ids) {
      const where = (usage.get(id) ?? []).filter((i) => i !== idx);
      if (where.length) {
        st().toast(`Também está no ${canvasLabel(where[0])}`, 'info');
        break;
      }
    }
  };

  const canHold = spread.kind === 'spread' || coverAcceptsPhotos(project.albumSpec);

  const onDropFrame = (frame: Frame, ids: string[]) => {
    dupToast(ids);
    st().commit('Colocar foto', (d) => {
      const s = findSpread(d, spread.id);
      if (!s) return;
      placeInFrame(d, s, frame.id, ids[0]);
      if (ids.length > 1) addImagesToSpread(d, s, ids.slice(1));
    });
  };

  const onDropSpread = (ids: string[]) => {
    if (!canHold) return st().toast('Este perfil usa capa sem foto (material).', 'warn');
    dupToast(ids);
    st().commit('Adicionar fotos ao spread', (d) => {
      const s = findSpread(d, spread.id);
      if (s) addImagesToSpread(d, s, ids);
    });
  };

  const setCropRecipe = (frameId: string, crop: Crop) => (d: Project) => {
    const s = findSpread(d, spread.id);
    const f = s?.frames.find((x) => x.id === frameId);
    if (f) {
      f.crop = crop;
      f.cropMode = 'manual';
    }
  };

  const onFramePointerDown = (frame: Frame, e: React.PointerEvent<HTMLDivElement>) => {
    if (tool !== 'pan' || !frame.imageId || e.button !== 0) return;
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
    st().beginTransient();
    const move = (ev: PointerEvent) => {
      last = clampCrop({ cx: c0.cx - ((ev.clientX - sx) / box.width) * win.w, cy: c0.cy - ((ev.clientY - sy) / box.height) * win.h, zoom: c0.zoom }, img.aspect, aF);
      st().updateTransient(setCropRecipe(frame.id, last));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      st().endTransient('Reenquadrar foto', setCropRecipe(frame.id, last));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const onFrameWheel = (frame: Frame, e: React.WheelEvent<HTMLDivElement>) => {
    if (tool !== 'pan' || !frame.imageId || e.altKey) return;
    const img = project.images[frame.imageId];
    if (!img) return;
    const aF = frameAspect(frame.rect, g);
    const crop = clampCrop({ ...frame.crop, zoom: frame.crop.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08) }, img.aspect, aF);
    st().commit('Zoom na foto', setCropRecipe(frame.id, crop), `zoom:${frame.id}`);
  };

  const weights = { ...WEIGHTS, ...project.settings.scoreWeights };
  const ids = spreadImageIds(spread);
  const scored =
    ids.length > 0
      ? scoreFrames(
          spread.frames
            .filter((f) => f.imageId && project.images[f.imageId])
            .map((f) => ({
              photo: ids.indexOf(f.imageId as string),
              rect: f.rect,
              cropLoss: cropLossFor(project.images[f.imageId as string].aspect, frameAspect(f.rect, g)),
              crop: f.crop,
            })),
          photosFor(project, ids),
          g,
          false,
          weights,
        )
      : null;
  const terms = cycling && cycling.spreadId === spread.id ? (cycling.candidates[cycling.index]?.terms ?? scored?.terms) : scored?.terms;
  const pins = proof?.comments.filter((c) => c.spreadId === spread.id && !c.resolved) ?? [];

  const renderBadge = (f: Frame) => {
    const img = f.imageId ? project.images[f.imageId] : undefined;
    if (!img) return null;
    const dpi = effectiveDPI(img, f.rect, f.crop, g);
    const warn = dpi < 150 ? 'bg-red-600' : dpi < 240 ? 'bg-amber-500' : null;
    if (!overlays.diag && !warn) return null;
    const loss = cropLossFor(img.aspect, frameAspect(f.rect, g));
    return (
      <div className={`pointer-events-none absolute left-1 top-1 rounded px-1 py-0.5 text-[10px] font-semibold text-white ${warn ?? 'bg-neutral-900/75'}`}>
        {overlays.diag ? `${Math.round(loss * 100)}% corte · ` : ''}
        {Math.round(dpi)} dpi{f.cropMode === 'manual' ? ' · manual' : ''}
      </div>
    );
  };

  const goto = (i: number) => (e: React.MouseEvent) => {
    e.stopPropagation();
    st().setCurrent(i);
  };

  const sideGeom = (s: typeof spread) => geometryFor(project, s);

  return (
    <div
      ref={ref}
      className="relative min-h-0 flex-1 overflow-hidden bg-[radial-gradient(ellipse_at_center,#2a2a2a_0%,#141414_75%)]"
      onClick={() => {
        if (st().cycling) st().confirmCycling();
        st().set({ selectedFrameId: null });
      }}
      onWheel={(e) => {
        if (!e.altKey) return;
        const now = Date.now();
        if (now - wheelGate.current < 160) return;
        wheelGate.current = now;
        st().cycle(e.deltaY > 0 ? 1 : -1);
      }}
    >
      <div className="absolute inset-x-0 top-0 flex items-center justify-center gap-6 px-6" style={{ height: Math.max(0, size.h - 92) }}>
        <div style={{ width: sideW }} className="flex shrink-0 justify-end">
          {prev ? (
            <button onClick={goto(idx - 1)} className="w-full opacity-40 transition hover:opacity-80" title="Spread anterior (↑)">
              <SpreadView spread={prev} geometry={sideGeom(prev)} images={project.images} background={project.settings.background.color} level={0} />
            </button>
          ) : null}
        </div>

        <div style={{ width: mainW }} className={`relative shrink-0 shadow-[0_10px_40px_rgba(0,0,0,0.6)] ${tool === 'pan' ? 'cursor-grab' : ''}`}>
          <SpreadView
            spread={spread}
            geometry={g}
            images={project.images}
            background={project.settings.background.color}
            level={level}
            overlays={overlays}
            selectedFrameId={selectedFrameId}
            dropEnabled={canHold}
            onFrameClick={(f) => st().set({ selectedFrameId: f.id === selectedFrameId ? null : f.id })}
            onBackgroundClick={(_pos, e) => {
              e.stopPropagation();
              st().set({ selectedFrameId: null });
            }}
            onDropFrame={onDropFrame}
            onDropSpread={onDropSpread}
            onFramePointerDown={onFramePointerDown}
            onFrameWheel={onFrameWheel}
            renderFrameBadge={renderBadge}
          >
            {spread.frames.length === 0 ? (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-neutral-400">
                {canHold ? 'Arraste fotos da bandeja para cá — o layout é gerado a partir das proporções.' : 'Capa de material (sem foto) neste perfil.'}
              </div>
            ) : null}
            {pins.map((c) => (
              <div
                key={c.id}
                className={`absolute -translate-x-1/2 -translate-y-full ${c.stale ? 'opacity-40' : ''}`}
                style={{ left: `${c.anchor.x * 100}%`, top: `${c.anchor.y * 100}%` }}
                title={`${c.authorName}: ${c.text}${c.stale ? ' (feito sobre versão anterior)' : ''}`}
              >
                <div className="rounded-full rounded-bl-none bg-sky-500 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-lg">💬</div>
              </div>
            ))}
          </SpreadView>
        </div>

        <div style={{ width: sideW }} className="flex shrink-0 justify-start">
          {next ? (
            <button onClick={goto(idx + 1)} className="w-full opacity-40 transition hover:opacity-80" title="Próximo spread (↓)">
              <SpreadView spread={next} geometry={sideGeom(next)} images={project.images} background={project.settings.background.color} level={0} />
            </button>
          ) : (
            <div
              onClick={(e) => {
                e.stopPropagation();
                st().commit('Novo spread', (d) => void insertSpread(d, d.spreads.length, []));
                st().setCurrent(n);
              }}
              onDragOver={(e) => {
                if (!hasImageDrag(e)) return;
                e.preventDefault();
                setDropNew(true);
              }}
              onDragLeave={() => setDropNew(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDropNew(false);
                const dropped = readDragIds(e);
                if (!dropped.length) return;
                st().commit('Novo spread com fotos', (d) => void insertSpread(d, d.spreads.length, dropped));
                st().setCurrent(n);
              }}
              className={`flex w-full cursor-pointer items-center justify-center rounded border-2 border-dashed p-2 text-center text-[11px] ${
                dropNew ? 'border-sky-400 bg-sky-400/10 text-sky-200' : 'border-neutral-600 text-neutral-500 hover:border-neutral-400'
              }`}
              style={{ aspectRatio: `${g.trimW} / ${g.trimH}` }}
            >
              + novo spread
              <br />
              (solte fotos aqui)
            </div>
          )}
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 flex h-[92px] flex-col items-center justify-center gap-1.5 px-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-0.5 text-xs text-neutral-400">
          <span className="font-semibold text-neutral-100">{idx < 0 ? 'Capa' : `Spread ${idx + 1}`}</span>
          {idx >= 0 ? <span>págs. {idx * 2 + 1}–{idx * 2 + 2}</span> : g.spineMM !== undefined ? <span>lombada {g.spineMM.toFixed(1)} mm</span> : null}
          {spread.layout.treeKey ? (
            <span title={`treeKey: ${spread.layout.treeKey}`} className="text-neutral-300">
              {describeKey(spread.layout.treeKey)}
            </span>
          ) : null}
          {cycling && cycling.spreadId === spread.id ? (
            <span className="font-semibold text-amber-300">
              Variação {cycling.index + 1}/{cycling.candidates.length} · Enter confirma · Esc cancela
            </span>
          ) : spread.frames.length > 0 ? (
            <span>← / → variações · Alt+scroll</span>
          ) : null}
          {scored ? <span className="tabular-nums">score {f2(terms ? weightedScore(terms, weights) : scored.score)}</span> : null}
          {spread.layout.relaxed ? <span className="text-amber-400">layout limitado para estas proporções</span> : null}
        </div>
        {overlays.diag && terms ? (
          <div className="font-mono text-[10px] text-neutral-500">
            corte {f2(terms.crop)} · dobra {f2(terms.fold)} · vazio {f2(terms.empty)} · equilíbrio {f2(terms.imbalance)} · borda-dobra {f2(terms.nearFold)} · variância{' '}
            {f2(terms.variance)} · ordem {f2(terms.order)}
          </div>
        ) : null}
        <div className="flex items-center gap-1 text-xs">
          <Btn onClick={() => st().cycle(-1)} disabled={!spread.frames.length} title="Variação anterior (←)">
            ◀
          </Btn>
          <Btn onClick={() => st().cycle(1)} disabled={!spread.frames.length} title="Próxima variação (→)">
            ▶
          </Btn>
          {cycling && cycling.spreadId === spread.id ? (
            <>
              <Btn onClick={() => st().confirmCycling()} className="bg-amber-500 text-neutral-950 hover:bg-amber-400">
                Confirmar
              </Btn>
              <Btn onClick={() => st().cancelCycling()}>Cancelar</Btn>
            </>
          ) : null}
          <span className="mx-1 h-4 w-px bg-neutral-700" />
          <Btn
            onClick={() =>
              st().commit(spread.layout.locked ? 'Destravar spread' : 'Travar spread', (d) => {
                const s = findSpread(d, spread.id);
                if (s) s.layout.locked = !s.layout.locked;
              })
            }
            className={spread.layout.locked ? 'bg-sky-700 text-white' : ''}
            title="Auto Build e re-resolves não tocam spreads travados (L)"
          >
            {spread.layout.locked ? '🔒 Travado' : '🔓 Travar'}
          </Btn>
          <Btn
            disabled={!spread.frames.length}
            onClick={() =>
              st().commit('Recalcular layout', (d) => {
                const s = findSpread(d, spread.id);
                if (s) layoutFresh(d, s, spreadImageIds(s));
              })
            }
            title="Volta ao melhor candidato"
          >
            Melhor layout
          </Btn>
          <Btn
            onClick={() => {
              st().commit('Novo spread', (d) => void insertSpread(d, idx + 1, []));
              st().setCurrent(idx + 1);
            }}
          >
            + Spread depois
          </Btn>
          {idx >= 0 ? (
            confirmRemoveId === spread.id ? (
              <div className="flex items-center gap-1 rounded bg-red-950/80 px-2 py-0.5 text-xs text-red-200">
                <span>Remover spread?</span>
                <Btn
                  onClick={() => {
                    setConfirmRemoveId(null);
                    st().commit('Remover spread', (d) => removeSpread(d, idx));
                    st().setCurrent(Math.min(idx, n - 2));
                  }}
                  className="bg-red-600 text-white hover:bg-red-500"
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
                  st().commit('Remover spread', (d) => removeSpread(d, idx));
                  st().setCurrent(Math.min(idx, n - 2));
                }}
                className="hover:bg-red-700"
              >
                Remover spread
              </Btn>
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}


function Btn({ children, onClick, disabled, className = '', title }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; className?: string; title?: string }) {
  return (
    <button
      title={title}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`rounded bg-neutral-800 px-2.5 py-1 text-neutral-200 hover:bg-neutral-700 disabled:opacity-30 ${className}`}
    >
      {children}
    </button>
  );
}
