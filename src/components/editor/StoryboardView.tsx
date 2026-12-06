import { useMemo, useState } from 'react';
import { Flag, GripVertical, Lock, Merge, Plus, Scissors, Trash2 } from 'lucide-react';
import { SpreadView, DND_SPREAD, hasFrameDrag, readDragFrame } from '@/components/SpreadView';
import { findSpread, useEd, useEditorStore } from '@/lib/album/store';
import { geometryFor } from '@/lib/album/geometry';
import {
  canvasLabel,
  insertSpread,
  mergeSpreads,
  moveImageBetweenSpreads,
  moveImageToNewSpreadAt,
  moveSpread,
  removeSpread,
  splitSpread,
  swapFrameImages,
  swapImagesAcrossSpreads,
  type MoveImageResult,
} from '@/lib/album/ops';
import { validateProject } from '@/lib/album/validate';

export function StoryboardView() {
  const project = useEd((s) => s.project);
  const current = useEd((s) => s.current);
  const store = useEditorStore();
  const [cols, setCols] = useState(3);
  const [onlyFlaggedOrIssues, setOnlyFlaggedOrIssues] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [newBtnOver, setNewBtnOver] = useState(false);

  const g = useMemo(() => geometryFor(project), [project]);
  const issues = useMemo(() => validateProject(project), [project]);
  const issuesBySpread = useMemo(() => {
    const m = new Map<string, number>();
    for (const iss of issues) {
      if (iss.spreadId && iss.severity !== 'info') {
        m.set(iss.spreadId, (m.get(iss.spreadId) ?? 0) + 1);
      }
    }
    return m;
  }, [issues]);

  const list = useMemo(() => {
    return project.spreads
      .map((s, index) => ({ s, index, issueCount: issuesBySpread.get(s.id) ?? 0 }))
      .filter((item) => !onlyFlaggedOrIssues || item.s.flagged || item.issueCount > 0);
  }, [project.spreads, issuesBySpread, onlyFlaggedOrIssues]);

  const st = () => store.getState();

  const moveFrameToSpread = (fromSpreadId: string, toSpreadId: string, imageId: string, fallbackIdx: number) => {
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

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#131519]">
      <div className="flex flex-wrap items-center gap-3 border-b border-white/10 bg-[#16181f] px-5 py-2.5 text-xs">
        <span className="font-semibold text-white">Storyboard — Revisão Geral do Álbum</span>
        <span className="text-neutral-400">
          Arraste o cabeçalho para reordenar lâminas · Arraste fotos para trocar ou mover · Duplo-clique abre no Editor
        </span>

        <label className="ml-4 flex cursor-pointer items-center gap-1.5 text-neutral-300">
          <input
            type="checkbox"
            checked={onlyFlaggedOrIssues}
            onChange={(e) => setOnlyFlaggedOrIssues(e.target.checked)}
            className="accent-amber-500"
          />
          Somente marcadas ou com avisos
        </label>

        <div className="ml-auto flex items-center gap-3">
          <label className="flex items-center gap-2 text-neutral-400">
            Colunas:
            <input
              type="range"
              min={2}
              max={5}
              value={cols}
              onChange={(e) => setCols(Number(e.target.value))}
              className="w-24 accent-amber-500"
            />
            <span className="w-4 text-white">{cols}</span>
          </label>
          <button
            onClick={() => {
              st().commit('Nova lâmina', (d) => void insertSpread(d, d.spreads.length, []));
            }}
            onDragOver={(e) => {
              if (!hasFrameDrag(e)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              setNewBtnOver(true);
            }}
            onDragLeave={() => setNewBtnOver(false)}
            onDrop={(e) => {
              setNewBtnOver(false);
              const frameDrag = readDragFrame(e);
              if (!frameDrag?.imageId) return;
              e.preventDefault();
              const imageId = frameDrag.imageId;
              let res: MoveImageResult = { moved: false, targetIndex: project.spreads.length, removedEmptySource: false };
              st().commit('Mover foto para nova lâmina', (d) => {
                res = moveImageToNewSpreadAt(d, frameDrag.spreadId, d.spreads.length, imageId);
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
            }}
            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold transition ${
              newBtnOver
                ? 'border-sky-400 bg-sky-500/20 text-sky-200 ring-2 ring-sky-400/50'
                : 'border-white/10 bg-[#222631] text-white hover:bg-[#2b303e]'
            }`}
            title="Criar nova lâmina (ou solte uma foto aqui)"
          >
            <Plus className="h-3.5 w-3.5" />
            Nova Lâmina
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-6">
        {list.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-neutral-500">
            {project.spreads.length === 0
              ? 'Nenhuma lâmina criada ainda.'
              : 'Nenhuma lâmina marcada ou com avisos.'}
          </div>
        ) : (
          <div
            className="grid gap-5"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {list.map(({ s, index, issueCount }) => {
              const active = index === current;
              return (
                <div
                  key={s.id}
                  onDragOver={(e) => {
                    if (hasFrameDrag(e)) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      setOverIdx(index);
                      return;
                    }
                    if (dragIdx === null || dragIdx === index) return;
                    e.preventDefault();
                    setOverIdx(index);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setOverIdx((cur) => (cur === index ? null : cur));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setOverIdx(null);
                    const frameDrag = readDragFrame(e);
                    if (frameDrag) {
                      if (frameDrag.imageId) {
                        moveFrameToSpread(frameDrag.spreadId, s.id, frameDrag.imageId, index);
                      }
                      return;
                    }
                    const rawFrom = e.dataTransfer.getData(DND_SPREAD);
                    const from = rawFrom !== '' ? Number(rawFrom) : dragIdx;
                    setDragIdx(null);
                    if (from !== null && !Number.isNaN(from) && from !== index) {
                      const target = index > from ? index + 1 : index;
                      st().commit('Reordenar lâminas', (d) => moveSpread(d, from, target));
                    }
                  }}
                  onClick={() => st().set({ current: index })}
                  onDoubleClick={() => st().set({ current: index, viewMode: 'editor' })}
                  className={`group rounded-xl border bg-[#191c23] p-3.5 transition ${
                    overIdx === index
                      ? 'border-sky-400 ring-2 ring-sky-400/50'
                      : active
                        ? 'border-amber-400/80 ring-1 ring-amber-400/30'
                        : 'border-white/10 hover:border-white/25'
                  }`}
                >
                  <div
                    draggable
                    onDragStart={(e) => {
                      setDragIdx(index);
                      e.dataTransfer.setData(DND_SPREAD, String(index));
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => {
                      setDragIdx(null);
                      setOverIdx(null);
                    }}
                    title="Arraste pelo cabeçalho para reordenar esta lâmina"
                    className="mb-2 flex cursor-grab items-center justify-between text-xs active:cursor-grabbing"
                  >
                    <div className="flex items-center gap-1.5">
                      <GripVertical className="h-3.5 w-3.5 text-neutral-500 group-hover:text-neutral-300" />
                      <span className="font-bold text-white">Lâmina {index + 1}</span>
                      <span className="text-[11px] text-neutral-400">
                        págs. {index * 2 + 1}–{index * 2 + 2}
                      </span>
                      {s.layout.locked ? <Lock className="h-3 w-3 text-sky-400" /> : null}
                      {issueCount > 0 ? (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          {issueCount} aviso(s)
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          st().commit(s.flagged ? 'Desmarcar revisão' : 'Marcar para revisão', (d) => {
                            const sp = findSpread(d, s.id);
                            if (sp) sp.flagged = !sp.flagged;
                          });
                        }}
                        title="Marcar lâmina para revisão"
                        className={`rounded p-1 ${s.flagged ? 'bg-rose-600 text-white' : 'text-neutral-400 hover:bg-neutral-700 hover:text-white'}`}
                      >
                        <Flag className="h-3.5 w-3.5" />
                      </button>
                      {s.frames.length >= 2 ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            st().commit('Dividir lâmina', (d) => void splitSpread(d, index));
                          }}
                          title="Dividir em 2 lâminas"
                          className="rounded p-1 text-neutral-400 hover:bg-neutral-700 hover:text-white"
                        >
                          <Scissors className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                      {index + 1 < project.spreads.length ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            st().commit('Unir com próxima lâmina', (d) => void mergeSpreads(d, index, index + 1));
                          }}
                          title="Unir com a próxima lâmina"
                          className="rounded p-1 text-neutral-400 hover:bg-neutral-700 hover:text-white"
                        >
                          <Merge className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          st().commit('Remover lâmina', (d) => removeSpread(d, index));
                        }}
                        title="Remover lâmina"
                        className="rounded p-1 text-neutral-400 hover:bg-red-900/60 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div
                    onDrop={(e) => {
                      setOverIdx(null);
                      if (hasFrameDrag(e)) e.stopPropagation();
                    }}
                    className="overflow-hidden rounded shadow-[0_12px_32px_rgba(0,0,0,0.55)] ring-1 ring-white/10"
                  >
                    <SpreadView
                      spread={s}
                      geometry={g}
                      images={project.images}
                      background={project.settings.background.color}
                      frameBorderMM={project.settings.frameBorderMM}
                      frameBorderColor={project.settings.frameBorderColor}
                      panoramicFullBleed={project.settings.panoramicFullBleed}
                      level={0}
                      interactiveFrames
                      dropEnabled
                      onSwapFrames={(sourceFrameId, targetFrameId) => {
                        st().commit('Trocar posição das fotos', (d) => {
                          const sp = findSpread(d, s.id);
                          if (sp) swapFrameImages(d, sp, sourceFrameId, targetFrameId);
                        });
                      }}
                      onCrossSpreadSwap={(source, targetFrame) => {
                        st().commit(
                          'Trocar fotos entre lâminas',
                          (d) => void swapImagesAcrossSpreads(d, source.spreadId, source.frameId, s.id, targetFrame.id),
                        );
                        st().toast('Fotos trocadas entre lâminas.', 'ok');
                      }}
                      onCrossSpreadMove={(source) => {
                        if (!source.imageId) return;
                        moveFrameToSpread(source.spreadId, s.id, source.imageId, index);
                      }}
                    />
                  </div>

                  <div className="mt-2.5 flex items-center gap-2">
                    <input
                      value={s.notes ?? ''}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const val = e.target.value;
                        st().commit(
                          'Nota da lâmina',
                          (d) => {
                            const sp = findSpread(d, s.id);
                            if (sp) sp.notes = val || undefined;
                          },
                          `note:${s.id}`,
                        );
                      }}
                      placeholder="Adicionar nota de revisão…"
                      className="w-full rounded-lg border border-white/10 bg-[#111318] px-2.5 py-1 text-[11px] text-neutral-200 placeholder-neutral-600 outline-none focus:border-amber-500/60"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
