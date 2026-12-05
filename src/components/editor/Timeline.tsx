'use client';
import { Fragment, useEffect, useRef, useState } from 'react';
import type { Spread } from '@/lib/album/types';
import { DND_IMAGES, DND_SPREAD, SpreadView, readDragIds } from '@/components/SpreadView';
import { findSpread, useEd, useEditorStore } from '@/lib/album/store';
import { geometryFor } from '@/lib/album/geometry';
import { addImagesToSpread, insertSpread, moveSpread } from '@/lib/album/ops';

const isOurDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).some((t) => t === DND_IMAGES || t === DND_SPREAD);

export function Timeline() {
  const project = useEd((s) => s.project);
  const current = useEd((s) => s.current);
  const proof = useEd((s) => s.proof);
  const store = useEditorStore();
  const ref = useRef<HTMLDivElement>(null);
  const [gapOver, setGapOver] = useState<number | null>(null);
  const [thumbOver, setThumbOver] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current?.querySelector(`[data-idx="${current}"]`);
    el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [current]);

  const st = () => store.getState();
  const statusOf = (id: string) => proof?.snapshot.spreads.find((s) => s.spreadId === id)?.status;

  const onGapDrop = (index: number) => (e: React.DragEvent) => {
    e.preventDefault();
    setGapOver(null);
    const from = e.dataTransfer.getData(DND_SPREAD);
    if (from !== '') {
      const f = Number(from);
      st().commit('Reordenar spreads', (d) => moveSpread(d, f, index));
      st().setCurrent(index > f ? index - 1 : index);
      return;
    }
    const ids = readDragIds(e);
    if (!ids.length) return;
    st().commit('Novo spread com fotos', (d) => void insertSpread(d, index, ids));
    st().setCurrent(index);
  };

  const gap = (index: number) => (
    <div
      onDragOver={(e) => {
        if (!isOurDrag(e)) return;
        e.preventDefault();
        setGapOver(index);
      }}
      onDragLeave={() => setGapOver(null)}
      onDrop={onGapDrop(index)}
      className={`h-16 shrink-0 rounded transition-all ${gapOver === index ? 'w-10 bg-sky-500/40' : 'w-2.5'}`}
      title="Solte fotos para criar um spread aqui, ou um spread para movê-lo"
    />
  );

  const thumb = (spread: Spread, index: number, label: string) => {
    const g = geometryFor(project, spread);
    const status = statusOf(spread.id);
    const active = index === current;
    return (
      <div data-idx={index} className="flex shrink-0 flex-col items-center gap-1">
        <button
          draggable={index >= 0}
          onDragStart={(e) => {
            e.dataTransfer.setData(DND_SPREAD, String(index));
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(e) => {
            if (!Array.from(e.dataTransfer.types).includes(DND_IMAGES)) return;
            e.preventDefault();
            setThumbOver(index);
          }}
          onDragLeave={() => setThumbOver(null)}
          onDrop={(e) => {
            setThumbOver(null);
            const ids = readDragIds(e);
            if (!ids.length) return;
            e.preventDefault();
            st().commit('Adicionar fotos ao spread', (d) => {
              const s = findSpread(d, spread.id);
              if (s) addImagesToSpread(d, s, ids);
            });
          }}
          onClick={() => st().setCurrent(index)}
          className={`relative overflow-hidden rounded-sm bg-white ${
            active ? 'ring-2 ring-amber-400' : thumbOver === index ? 'ring-2 ring-sky-400' : 'ring-1 ring-neutral-700 hover:ring-neutral-400'
          }`}
          style={{ height: 60, width: (60 * g.trimW) / g.trimH }}
        >
          <SpreadView spread={spread} geometry={g} images={project.images} background={project.settings.background.color} level={0} className="pointer-events-none" />
          {spread.layout.locked ? <span className="absolute right-0.5 top-0.5 text-[10px] drop-shadow">🔒</span> : null}
          {status ? (
            <span
              title={`proofing: ${status}`}
              className={`absolute left-1 top-1 h-2 w-2 rounded-full ring-1 ring-white ${
                status === 'approved' ? 'bg-emerald-500' : status === 'changes_requested' ? 'bg-red-500' : 'bg-neutral-400'
              }`}
            />
          ) : null}
        </button>
        <span className={`text-[10px] ${active ? 'text-amber-300' : 'text-neutral-500'}`}>{label}</span>
      </div>
    );
  };

  return (
    <div ref={ref} className="flex h-[96px] shrink-0 items-center overflow-x-auto overflow-y-hidden border-t border-neutral-800 bg-neutral-900 px-3">
      {thumb(project.cover, -1, 'Capa')}
      <div className="mx-2 h-12 w-px shrink-0 bg-neutral-700" />
      {project.spreads.map((s, i) => (
        <Fragment key={s.id}>
          {gap(i)}
          {thumb(s, i, `${i * 2 + 1}–${i * 2 + 2}`)}
        </Fragment>
      ))}
      {gap(project.spreads.length)}
      <button
        onClick={() => {
          st().commit('Novo spread', (d) => void insertSpread(d, d.spreads.length, []));
          st().setCurrent(project.spreads.length);
        }}
        className="ml-1 flex h-[60px] w-12 shrink-0 items-center justify-center rounded border border-dashed border-neutral-600 text-xl text-neutral-500 hover:border-neutral-400 hover:text-neutral-300"
        title="Novo spread vazio"
      >
        +
      </button>
    </div>
  );
}
