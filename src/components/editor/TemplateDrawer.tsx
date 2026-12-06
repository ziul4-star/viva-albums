import { useMemo } from 'react';
import { X } from 'lucide-react';
import { useEd, useEditorStore, currentSpread } from '@/lib/album/store';
import { candidatesFor } from '@/lib/album/ops';
import { describeKey } from '@/lib/album/layout';
import { geometryFor } from '@/lib/album/geometry';

export function TemplateDrawer() {
  const project = useEd((s) => s.project);
  const current = useEd((s) => s.current);
  const cycling = useEd((s) => s.cycling);
  const open = useEd((s) => s.templatesOpen);
  const store = useEditorStore();

  const spread = currentSpread({ project, current });
  const g = useMemo(() => geometryFor(project), [project]);

  const data = useMemo(() => {
    if (!open || !spread || !spread.frames.length) return null;
    return candidatesFor(project, spread, 20);
  }, [open, project, spread]);

  if (!open) return null;

  return (
    <aside className="flex w-72 shrink-0 flex-col border-l border-white/10 bg-[#16181f]">
      <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
        <div>
          <div className="text-xs font-bold text-white">Templates de Layout</div>
          <div className="text-[10px] text-neutral-400">
            {spread ? `Lâmina ${current + 1} · ${spread.frames.length} foto(s)` : 'Nenhuma lâmina'}
          </div>
        </div>
        <button
          onClick={() => store.getState().set({ templatesOpen: false })}
          className="rounded-lg p-1 text-neutral-400 transition hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-3">
        {!data || data.candidates.length === 0 ? (
          <div className="py-10 text-center text-xs text-neutral-500">
            Adicione fotos à lâmina para ver as variações de layout disponíveis.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {data.candidates.map((cand, idx) => {
              const activeKey =
                cycling && cycling.spreadId === spread?.id
                  ? cycling.candidates[cycling.index]?.key
                  : spread?.layout.treeKey;
              const isActive = cand.key === activeKey;

              return (
                <button
                  key={cand.key}
                  onClick={() => store.getState().selectCandidateIndex(idx)}
                  className={`group flex flex-col items-center rounded-xl border p-1.5 transition ${
                    isActive
                      ? 'border-amber-400/80 bg-amber-500/15 ring-1 ring-amber-400/30'
                      : 'border-white/10 bg-[#1c1f27] hover:border-white/25 hover:bg-[#232732]'
                  }`}
                  title={describeKey(cand.key)}
                >
                  <div
                    className="relative w-full overflow-hidden rounded-xs bg-white"
                    style={{ aspectRatio: `${g.trimW} / ${g.trimH}` }}
                  >
                    {cand.frames.map((f) => (
                      <div
                        key={f.photo}
                        className={`absolute flex items-center justify-center border border-white/60 text-[9px] font-bold ${
                          isActive ? 'bg-amber-500/80 text-neutral-950' : 'bg-neutral-500/80 text-white group-hover:bg-sky-500/80'
                        }`}
                        style={{
                          left: `${f.rect.x * 100}%`,
                          top: `${f.rect.y * 100}%`,
                          width: `${f.rect.w * 100}%`,
                          height: `${f.rect.h * 100}%`,
                        }}
                      >
                        {f.photo + 1}
                      </div>
                    ))}
                    <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-black/25" />
                  </div>
                  <span className="mt-1 w-full truncate text-center text-[10px] text-neutral-400">
                    {describeKey(cand.key)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
