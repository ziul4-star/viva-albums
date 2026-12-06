import { useEffect, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Flag, X } from 'lucide-react';
import { SpreadView } from '@/components/SpreadView';
import { findSpread, useEd, useEditorStore } from '@/lib/album/store';
import { geometryFor } from '@/lib/album/geometry';

export function PresentView() {
  const project = useEd((s) => s.project);
  const current = useEd((s) => s.current);
  const store = useEditorStore();
  const g = useMemo(() => geometryFor(project), [project]);

  const n = project.spreads.length;
  const idx = Math.max(0, Math.min(current, Math.max(0, n - 1)));
  const spread = project.spreads[idx];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.key === 'Escape' || e.key.toLowerCase() === 'f') {
        e.preventDefault();
        store.getState().set({ viewMode: 'editor' });
      } else if (e.key === 'ArrowRight' || e.key === ' ') {
        e.preventDefault();
        store.getState().setCurrent(idx + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        store.getState().setCurrent(idx - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [idx, store]);

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-[radial-gradient(ellipse_at_center,#181a20_0%,#0b0c0f_85%)] text-white">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-white/10 bg-[#12141a]/80 px-6 text-xs text-neutral-400 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <span className="font-semibold text-white">{project.name}</span>
          <span>
            {n > 0 ? `Lâmina ${idx + 1} de ${n} (págs. ${idx * 2 + 1}–${idx * 2 + 2})` : 'Sem lâminas'}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {spread ? (
            <button
              onClick={() =>
                store.getState().commit(spread.flagged ? 'Desmarcar revisão' : 'Marcar para revisão', (d) => {
                  const sp = findSpread(d, spread.id);
                  if (sp) sp.flagged = !sp.flagged;
                })
              }
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium transition ${
                spread.flagged
                  ? 'border-rose-500/40 bg-rose-600 text-white'
                  : 'border-white/10 bg-[#1c1f27] text-neutral-300 hover:bg-[#252936]'
              }`}
            >
              <Flag className="h-3.5 w-3.5" />
              {spread.flagged ? 'Marcada para ajuste' : 'Marcar para ajuste'}
            </button>
          ) : null}
          <button
            onClick={() => store.getState().set({ viewMode: 'editor' })}
            className="flex items-center gap-1.5 rounded-full border border-white/10 bg-[#1c1f27] px-3 py-1 text-neutral-200 transition hover:bg-[#252936]"
          >
            <X className="h-3.5 w-3.5" />
            Sair (Esc)
          </button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center px-16 py-6">
        {spread ? (
          <div
            className="w-full max-w-[1280px] shadow-[0_28px_90px_rgba(0,0,0,0.9)]"
            style={{ maxHeight: 'calc(100vh - 140px)', aspectRatio: `${g.trimW} / ${g.trimH}` }}
          >
            <SpreadView
              spread={spread}
              geometry={g}
              images={project.images}
              background={project.settings.background.color}
              frameBorderMM={project.settings.frameBorderMM}
              frameBorderColor={project.settings.frameBorderColor}
              panoramicFullBleed={project.settings.panoramicFullBleed}
              level={1}
              className="h-full w-full"
            />
          </div>
        ) : (
          <div className="text-sm text-neutral-500">Nenhuma lâmina para apresentar.</div>
        )}

        <button
          disabled={idx <= 0}
          onClick={() => store.getState().setCurrent(idx - 1)}
          className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full border border-white/10 bg-[#16181f]/85 p-3 text-white backdrop-blur transition hover:bg-[#222631] disabled:opacity-20"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
        <button
          disabled={idx >= n - 1}
          onClick={() => store.getState().setCurrent(idx + 1)}
          className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full border border-white/10 bg-[#16181f]/85 p-3 text-white backdrop-blur transition hover:bg-[#222631] disabled:opacity-20"
        >
          <ChevronRight className="h-6 w-6" />
        </button>
      </div>

      <div className="flex h-14 shrink-0 items-center justify-center gap-1.5 overflow-x-auto px-6 pb-2">
        {project.spreads.map((s, k) => (
          <button
            key={s.id}
            onClick={() => store.getState().setCurrent(k)}
            className={`h-2.5 rounded-full transition-all ${
              k === idx ? 'w-8 bg-amber-400' : s.flagged ? 'w-2.5 bg-rose-500' : 'w-2.5 bg-neutral-700 hover:bg-neutral-500'
            }`}
            title={`Lâmina ${k + 1}`}
          />
        ))}
      </div>
    </div>
  );
}
