import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flag, Lock } from 'lucide-react';
import type { Spread } from '@/lib/album/types';
import { DND_FRAME, DND_IMAGES, DND_SPREAD, SpreadView, hasFrameDrag, readDragFrame, readDragIds } from '@/components/SpreadView';
import { findSpread, useEd, useEditorStore } from '@/lib/album/store';
import { geometryFor } from '@/lib/album/geometry';
import {
  addImagesToSpread,
  canvasLabel,
  insertSpread,
  moveImageBetweenSpreads,
  moveImageToNewSpreadAt,
  moveSpread,
  type MoveImageResult,
} from '@/lib/album/ops';
import { usePrefs } from '@/lib/prefsStore';

const isOurDrag = (e: React.DragEvent) =>
  Array.from(e.dataTransfer.types).some((t) => t === DND_IMAGES || t === DND_SPREAD || t === DND_FRAME);

export function Timeline() {
  const project = useEd((s) => s.project);
  const current = useEd((s) => s.current);
  const store = useEditorStore();
  const ref = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef<{ dir: -1 | 0 | 1; speed: number; raf: number }>({ dir: 0, speed: 0, raf: 0 });
  const invertTimelineWheel = usePrefs((s) => Boolean(s.prefs?.invertTimelineWheel));
  const [gapOver, setGapOver] = useState<number | null>(null);
  const [thumbOver, setThumbOver] = useState<number | null>(null);
  const g = useMemo(() => geometryFor(project), [project]);

  const stopAutoScroll = useCallback(() => {
    const s = autoScrollRef.current;
    if (s.raf) cancelAnimationFrame(s.raf);
    s.raf = 0;
    s.dir = 0;
    s.speed = 0;
  }, []);

  const startOrUpdateAutoScroll = useCallback((dir: -1 | 1, speed: number) => {
    const s = autoScrollRef.current;
    s.dir = dir;
    s.speed = speed;
    if (s.raf) return;
    const step = () => {
      const el = ref.current;
      const cur = autoScrollRef.current;
      if (!el || cur.dir === 0) {
        cur.raf = 0;
        return;
      }
      el.scrollLeft += cur.dir * cur.speed;
      cur.raf = requestAnimationFrame(step);
    };
    s.raf = requestAnimationFrame(step);
  }, []);

  useEffect(() => {
    window.addEventListener('dragend', stopAutoScroll);
    window.addEventListener('drop', stopAutoScroll);
    return () => {
      stopAutoScroll();
      window.removeEventListener('dragend', stopAutoScroll);
      window.removeEventListener('drop', stopAutoScroll);
    };
  }, [stopAutoScroll]);

  useEffect(() => {
    const el = ref.current?.querySelector(`[data-idx="${current}"]`);
    el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [current]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (Math.abs(e.deltaY) >= Math.abs(e.deltaX) && e.deltaY !== 0 && !e.ctrlKey) {
        const scale = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? el.clientWidth * 0.8 : 1;
        const delta = e.deltaY * scale * (invertTimelineWheel ? -1 : 1);
        el.scrollLeft += delta;
        e.preventDefault();
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [invertTimelineWheel]);

  const st = () => store.getState();

  const onGapDrop = (index: number) => (e: React.DragEvent) => {
    e.preventDefault();
    setGapOver(null);
    stopAutoScroll();
    const frameDrag = readDragFrame(e);
    if (frameDrag?.imageId) {
      const imageId = frameDrag.imageId;
      let res: MoveImageResult = { moved: false, targetIndex: index, removedEmptySource: false };
      st().commit('Mover foto para nova lâmina', (d) => {
        res = moveImageToNewSpreadAt(d, frameDrag.spreadId, index, imageId);
      });
      if (res.moved) {
        st().setCurrent(res.targetIndex);
        st().toast(
          res.removedEmptySource
            ? `Foto movida para nova ${canvasLabel(res.targetIndex)} (lâmina anterior vazia removida)`
            : `Foto movida para nova ${canvasLabel(res.targetIndex)}`,
          'ok',
        );
      }
      return;
    }
    const from = e.dataTransfer.getData(DND_SPREAD);
    if (from !== '') {
      const f = Number(from);
      st().commit('Reordenar lâminas', (d) => moveSpread(d, f, index));
      st().setCurrent(index > f ? index - 1 : index);
      return;
    }
    const ids = readDragIds(e);
    if (!ids.length) return;
    st().commit('Nova lâmina com fotos', (d) => void insertSpread(d, index, ids));
    st().setCurrent(index);
  };

  const gap = (index: number) => (
    <div
      onDragOver={(e) => {
        if (!isOurDrag(e)) return;
        e.preventDefault();
        if (hasFrameDrag(e)) e.dataTransfer.dropEffect = 'move';
        setGapOver(index);
      }}
      onDragLeave={() => setGapOver(null)}
      onDrop={onGapDrop(index)}
      className={`h-14 shrink-0 rounded transition-all ${gapOver === index ? 'w-10 bg-sky-500/40' : 'w-2.5'}`}
      title="Solte fotos para criar uma nova lâmina aqui, ou arraste uma lâmina para mover"
    />
  );

  const thumb = (spread: Spread, index: number) => {
    const active = index === current;
    return (
      <div data-idx={index} className="flex shrink-0 flex-col items-center gap-1">
        <button
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(DND_SPREAD, String(index));
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(e) => {
            if (!Array.from(e.dataTransfer.types).includes(DND_IMAGES) && !hasFrameDrag(e)) return;
            e.preventDefault();
            if (hasFrameDrag(e)) e.dataTransfer.dropEffect = 'move';
            setThumbOver(index);
          }}
          onDragLeave={() => setThumbOver(null)}
          onDrop={(e) => {
            setThumbOver(null);
            stopAutoScroll();
            const frameDrag = readDragFrame(e);
            if (frameDrag) {
              e.preventDefault();
              if (frameDrag.spreadId === spread.id || !frameDrag.imageId) return;
              const imageId = frameDrag.imageId;
              let res: MoveImageResult = { moved: false, targetIndex: index, removedEmptySource: false };
              st().commit('Mover foto para outra lâmina', (d) => {
                res = moveImageBetweenSpreads(d, frameDrag.spreadId, spread.id, imageId);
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
              return;
            }
            const ids = readDragIds(e);
            if (!ids.length) return;
            e.preventDefault();
            st().commit('Adicionar fotos à lâmina', (d) => {
              const s = findSpread(d, spread.id);
              if (s) addImagesToSpread(d, s, ids);
            });
          }}
          onClick={() => st().setCurrent(index)}
          className={`relative overflow-hidden rounded-xs bg-white transition ${
            active
              ? 'ring-2 ring-amber-400 shadow-[0_0_16px_rgba(245,158,11,0.28)]'
              : thumbOver === index
                ? 'ring-2 ring-sky-400'
                : 'ring-1 ring-white/15 hover:ring-white/40'
          }`}
          style={{ height: 56, width: (56 * g.trimW) / g.trimH }}
        >
          <SpreadView
            spread={spread}
            geometry={g}
            images={project.images}
            background={project.settings.background.color}
            frameBorderMM={project.settings.frameBorderMM}
            frameBorderColor={project.settings.frameBorderColor}
            panoramicFullBleed={project.settings.panoramicFullBleed}
            level={0}
            className="pointer-events-none"
          />
          {spread.layout.locked ? (
            <span className="absolute right-0.5 top-0.5 rounded bg-black/75 p-0.5 text-sky-300">
              <Lock className="h-2.5 w-2.5" />
            </span>
          ) : null}
          {spread.flagged ? (
            <span className="absolute left-0.5 top-0.5 rounded bg-rose-600 p-0.5 text-white">
              <Flag className="h-2.5 w-2.5" />
            </span>
          ) : null}
        </button>
        <span className={`text-[10px] tabular-nums ${active ? 'font-bold text-amber-300' : 'text-neutral-500'}`}>
          {index * 2 + 1}–{index * 2 + 2}
        </span>
      </div>
    );
  };

  return (
    <div
      ref={ref}
      onDragOver={(e) => {
        if (!isOurDrag(e) && !hasFrameDrag(e)) {
          stopAutoScroll();
          return;
        }
        const el = ref.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const distLeft = e.clientX - rect.left;
        const distRight = rect.right - e.clientX;
        if (distLeft >= 0 && distLeft < 64) {
          const speed = Math.max(4, Math.round(((64 - distLeft) / 64) * 14));
          startOrUpdateAutoScroll(-1, speed);
        } else if (distRight >= 0 && distRight < 64) {
          const speed = Math.max(4, Math.round(((64 - distRight) / 64) * 14));
          startOrUpdateAutoScroll(1, speed);
        } else {
          stopAutoScroll();
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          stopAutoScroll();
        }
      }}
      onDrop={stopAutoScroll}
      className="flex h-[88px] shrink-0 items-center overflow-x-auto overflow-y-hidden border-t border-white/10 bg-[#14161b] px-3"
    >
      {project.spreads.map((s, i) => (
        <Fragment key={s.id}>
          {gap(i)}
          {thumb(s, i)}
        </Fragment>
      ))}
      {gap(project.spreads.length)}
      <button
        onClick={() => {
          st().commit('Nova lâmina', (d) => void insertSpread(d, d.spreads.length, []));
          st().setCurrent(project.spreads.length);
        }}
        className="ml-1 flex h-[56px] w-12 shrink-0 items-center justify-center rounded-lg border border-dashed border-white/15 bg-[#1a1d24]/60 text-lg text-neutral-500 transition hover:border-white/30 hover:bg-[#222630] hover:text-neutral-200"
        title="Nova lâmina vazia"
      >
        +
      </button>
    </div>
  );
}
