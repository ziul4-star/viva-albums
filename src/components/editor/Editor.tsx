'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { StoreApi } from 'zustand';
import type { AlbumSpec, Project } from '@/lib/album/types';
import { EditorContext, createEditorStore, currentSpread, findSpread, useEd, useEditorStore, type EditorState } from '@/lib/album/store';
import { changeSpec, computeUsage, relayoutAll, removeImageFromSpread, updateSettings } from '@/lib/album/ops';
import { WEIGHTS } from '@/lib/album/layout';
import type { ScoreWeights } from '@/lib/album/types';
import { totalPages } from '@/lib/album/geometry';
import { validateProject } from '@/lib/album/validate';
import { CanvasArea } from './CanvasArea';
import { Timeline } from './Timeline';
import { Tray } from './Tray';
import { AutoBuildModal, ExportModal, PublishModal } from './Modals';

type ModalKind = null | 'autobuild' | 'export' | 'publish';

export async function saveNow(store: StoreApi<EditorState>): Promise<boolean> {
  const st = store.getState();
  const doc = st.transientBefore ?? st.project;
  const v = st.version;
  store.setState({ saveState: 'saving' });
  try {
    const res = await fetch(`/api/projects/${doc.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ doc }),
    });
    if (!res.ok) throw new Error(String(res.status));
    store.setState((s) => ({ saveState: s.version === v ? 'saved' : 'dirty' }));
    return true;
  } catch {
    store.setState({ saveState: 'error' });
    return false;
  }
}

export default function Editor({ initialProject, labs }: { initialProject: Project; labs: AlbumSpec[] }) {
  const [store] = useState(() => createEditorStore(initialProject, labs));
  return (
    <EditorContext.Provider value={store}>
      <Shell />
    </EditorContext.Provider>
  );
}

function useAutosave() {
  const store = useEditorStore();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inflight = false;
    const run = async () => {
      const st = store.getState();
      if (st.transientBefore) return schedule(800);
      if (inflight || (st.saveState !== 'dirty' && st.saveState !== 'error')) return;
      inflight = true;
      const ok = await saveNow(store);
      inflight = false;
      if (!ok) schedule(5000);
      else if (store.getState().saveState === 'dirty') schedule(1200);
    };
    const schedule = (ms: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(run, ms);
    };
    const unsub = store.subscribe((s, prev) => {
      if (s.version !== prev.version) schedule(1200);
    });
    const onUnload = () => {
      const st = store.getState();
      if (st.saveState === 'dirty' || st.saveState === 'error') {
        const doc = st.transientBefore ?? st.project;
        navigator.sendBeacon(`/api/projects/${doc.id}`, new Blob([JSON.stringify({ doc })], { type: 'application/json' }));
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      unsub();
      window.removeEventListener('beforeunload', onUnload);
      if (timer) clearTimeout(timer);
    };
  }, [store]);
}

function useKeyboard(modal: ModalKind, close: () => void) {
  const store = useEditorStore();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const st = store.getState();
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        st.redo();
        return;
      }
      if (modal) {
        if (e.key === 'Escape') close();
        return;
      }
      const spread = currentSpread(st);
      switch (e.key) {
        case 'ArrowRight':
          e.preventDefault();
          st.cycle(1);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          st.cycle(-1);
          break;
        case 'Enter':
          if (st.cycling) {
            e.preventDefault();
            st.confirmCycling();
          }
          break;
        case 'Escape':
          if (st.cycling) st.cancelCycling();
          else st.set({ selectedFrameId: null, traySelection: [] });
          break;
        case 'ArrowUp':
        case 'PageUp':
          e.preventDefault();
          st.setCurrent(st.current - 1);
          break;
        case 'ArrowDown':
        case 'PageDown':
          e.preventDefault();
          st.setCurrent(st.current + 1);
          break;
        case 'Delete':
        case 'Backspace': {
          const f = spread?.frames.find((fr) => fr.id === st.selectedFrameId);
          if (!spread || !f?.imageId) break;
          e.preventDefault();
          const imageId = f.imageId;
          st.commit('Remover foto do spread', (d) => {
            const s = findSpread(d, spread.id);
            if (s) removeImageFromSpread(d, s, imageId);
          });
          st.set({ selectedFrameId: null });
          break;
        }
        case 'l':
        case 'L':
          if (spread) {
            const locked = !spread.layout.locked;
            st.commit(locked ? 'Travar spread' : 'Destravar spread', (d) => {
              const s = findSpread(d, spread.id);
              if (s) s.layout.locked = locked;
            });
          }
          break;
        case 'p':
        case 'P':
          st.set({ tool: st.tool === 'pan' ? 'select' : 'pan' });
          break;
        default:
          if (/^[0-5]$/.test(e.key) && st.traySelection.length) {
            const rating = Number(e.key) as 0 | 1 | 2 | 3 | 4 | 5;
            const ids = st.traySelection;
            st.commit(`Rating ${rating}`, (d) => ids.forEach((id) => d.images[id] && (d.images[id].rating = rating)));
          }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store, modal, close]);
}

function Shell() {
  const store = useEditorStore();
  const [modal, setModal] = useState<ModalKind>(null);
  const close = useMemo(() => () => setModal(null), []);
  useAutosave();
  useKeyboard(modal, close);
  useEffect(() => {
    const id = store.getState().project.id;
    fetch(`/api/projects/${id}/proofing`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { session: EditorState['proof'] } | null) => j && store.setState({ proof: j.session }))
      .catch(() => undefined);
  }, [store]);
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-neutral-950 text-neutral-100">
      <StatusBar open={setModal} />
      <SpecBanner />
      <CanvasArea />
      <Timeline />
      <Tray onAutoBuild={() => setModal('autobuild')} />
      {modal === 'autobuild' ? <AutoBuildModal onClose={close} /> : null}
      {modal === 'export' ? <ExportModal onClose={close} /> : null}
      {modal === 'publish' ? <PublishModal onClose={close} /> : null}
      <Toasts />
    </div>
  );
}

function Popover({ label, children, wide }: { label: ReactNode; children: ReactNode; wide?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button className={`rounded px-2.5 py-1.5 text-sm hover:bg-neutral-800 ${open ? 'bg-neutral-800' : ''}`} onClick={() => setOpen((o) => !o)}>
        {label}
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className={`absolute right-0 top-full z-50 mt-1 ${wide ? 'w-80' : 'w-60'} rounded-lg border border-neutral-700 bg-neutral-900 p-3 shadow-2xl`}>
            {children}
          </div>
        </>
      ) : null}
    </div>
  );
}

function Slider(props: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <label className="mb-3 block text-xs text-neutral-300">
      <div className="mb-1 flex justify-between">
        <span>{props.label}</span>
        <span className="tabular-nums text-neutral-100">
          {props.fmt ? props.fmt(props.value) : props.value}
          {props.unit}
        </span>
      </div>
      <input
        type="range"
        className="w-full accent-amber-500"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </label>
  );
}

function StatusBar({ open }: { open: (m: ModalKind) => void }) {
  const project = useEd((s) => s.project);
  const labs = useEd((s) => s.labs);
  const tool = useEd((s) => s.tool);
  const saveState = useEd((s) => s.saveState);
  const overlays = useEd((s) => s.overlays);
  const canUndo = useEd((s) => s.undoStack.length > 0);
  const canRedo = useEd((s) => s.redoStack.length > 0);
  const proof = useEd((s) => s.proof);
  const store = useEditorStore();
  const st = store.getState();
  const usage = useMemo(() => computeUsage(project), [project]);
  const totalImgs = Object.keys(project.images).length;
  const used = Object.keys(project.images).filter((id) => usage.has(id)).length;
  const pages = totalPages(project);
  const settings = project.settings;
  const openComments = proof ? proof.comments.filter((c) => !c.resolved).length : 0;
  const setSetting = (label: string, patch: Partial<Project['settings']>, key: string) =>
    st.commit(label, (d) => updateSettings(d, patch), key);

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-neutral-800 bg-neutral-900 px-3">
      <Link href="/" className="rounded px-2 py-1 text-sm text-neutral-300 hover:bg-neutral-800" title="Voltar aos projetos">
        ← Projetos
      </Link>
      <input
        defaultValue={project.name}
        key={project.name}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v && v !== project.name) st.commit('Renomear álbum', (d) => void (d.name = v.slice(0, 120)));
        }}
        className="w-44 rounded bg-transparent px-2 py-1 text-sm font-semibold outline-none hover:bg-neutral-800 focus:bg-neutral-800"
      />
      <div className="ml-1 flex rounded-md bg-neutral-800 p-0.5 text-xs">
        {(['select', 'pan'] as const).map((t) => (
          <button
            key={t}
            onClick={() => st.set({ tool: t })}
            className={`rounded px-2.5 py-1 ${tool === t ? 'bg-neutral-600 text-white' : 'text-neutral-400 hover:text-white'}`}
            title={t === 'select' ? 'Selecionar / soltar fotos (P alterna)' : 'Reenquadrar foto no frame: arraste; roda do mouse = zoom'}
          >
            {t === 'select' ? 'Select' : 'Pan'}
          </button>
        ))}
      </div>

      <div className="mx-auto flex min-w-0 items-center gap-3 text-xs text-neutral-300">
        <span className="whitespace-nowrap">
          <b className="text-white">{project.spreads.length}</b> spreads ({pages} páginas)
        </span>
        <span className="hidden whitespace-nowrap sm:inline">
          <b className="text-white">{used}</b>/{totalImgs} fotos usadas
        </span>
        <div className="hidden h-1.5 w-24 overflow-hidden rounded bg-neutral-700 md:block">
          <div className="h-full bg-emerald-500" style={{ width: `${totalImgs ? (used / totalImgs) * 100 : 0}%` }} />
        </div>
        <span
          className={`whitespace-nowrap ${saveState === 'error' ? 'text-red-400' : saveState === 'saved' ? 'text-neutral-500' : 'text-amber-300'}`}
        >
          {saveState === 'saved' ? '✓ salvo' : saveState === 'saving' ? 'salvando…' : saveState === 'error' ? 'erro ao salvar' : '● alterado'}
        </span>
      </div>

      <button disabled={!canUndo} onClick={() => st.undo()} className="rounded px-2 py-1 text-sm hover:bg-neutral-800 disabled:opacity-30" title="Desfazer (Ctrl+Z)">
        ↶
      </button>
      <button disabled={!canRedo} onClick={() => st.redo()} className="rounded px-2 py-1 text-sm hover:bg-neutral-800 disabled:opacity-30" title="Refazer (Ctrl+Shift+Z)">
        ↷
      </button>

      <Popover label="Layout" wide>
        <p className="mb-3 text-[11px] leading-snug text-neutral-400">Valores globais do projeto (§4.5): mudar aqui re-resolve todos os spreads não travados, mantendo a árvore de cada um.</p>
        <Slider label="Espaço entre fotos" value={settings.photoSpacing} min={0} max={20} step={0.5} unit=" mm" onChange={(v) => setSetting('Alterar espaçamento', { photoSpacing: v }, 'set:spacing')} />
        <Slider label="Margem externa" value={settings.outerMargin} min={0} max={30} step={1} unit=" mm" onChange={(v) => setSetting('Alterar margem', { outerMargin: v }, 'set:margin')} />
        <Slider
          label="Corte máximo por foto"
          value={settings.maxCropLoss}
          min={0.05}
          max={0.35}
          step={0.01}
          unit="%"
          fmt={(v) => String(Math.round(v * 100))}
          onChange={(v) => setSetting('Alterar corte máximo', { maxCropLoss: v }, 'set:crop')}
        />
        <label className="flex items-center justify-between text-xs text-neutral-300">
          Fundo dos spreads
          <input
            type="color"
            value={settings.background.color}
            onChange={(e) => setSetting('Alterar fundo', { background: { color: e.target.value } }, 'set:bg')}
            className="h-6 w-10 cursor-pointer rounded border border-neutral-600 bg-transparent"
          />
        </label>
        <label className="mt-3 flex items-center justify-between text-xs text-neutral-300">
          Crop automático
          <select
            value={settings.defaultCropMode}
            onChange={(e) => setSetting('Alterar crop automático', { defaultCropMode: e.target.value === 'center' ? 'center' : 'face' }, 'set:cropmode')}
            className="rounded bg-neutral-800 px-1 py-0.5"
          >
            <option value="face">Rostos (§4.6)</option>
            <option value="center">Centro</option>
          </select>
        </label>
      </Popover>

      <Popover label="Pesos" wide>
        <p className="mb-3 text-[11px] leading-snug text-neutral-400">
          Calibração do score (§4.3) para sessões com fotógrafos. Mudar pesos reordena os candidatos; use “Aplicar a todos” para regenerar os spreads não travados.
        </p>
        {(
          [
            ['fold', 'Rosto na dobra', 20],
            ['crop', 'Corte', 8],
            ['empty', 'Espaço vazio', 8],
            ['imbalance', 'Desequilíbrio esq./dir.', 4],
            ['nearFold', 'Borda quase na dobra', 4],
            ['variance', 'Variância de tamanho', 3],
            ['order', 'Ordem narrativa', 3],
          ] as const
        ).map(([k, label, max]) => {
          const w: ScoreWeights = { ...WEIGHTS, ...settings.scoreWeights };
          return (
            <Slider
              key={k}
              label={label}
              value={w[k]}
              min={0}
              max={max}
              step={0.1}
              unit=""
              fmt={(v) => v.toFixed(1)}
              onChange={(v) => st.commit('Ajustar peso do score', (d) => void (d.settings.scoreWeights = { ...d.settings.scoreWeights, [k]: v }), `w:${k}`)}
            />
          );
        })}
        <div className="flex gap-2">
          <button className="flex-1 rounded bg-neutral-700 px-2 py-1.5 text-xs hover:bg-neutral-600" onClick={() => st.commit('Restaurar pesos', (d) => void (d.settings.scoreWeights = undefined))}>
            Restaurar padrão
          </button>
          <button className="flex-1 rounded bg-amber-500 px-2 py-1.5 text-xs font-semibold text-neutral-950 hover:bg-amber-400" onClick={() => st.commit('Aplicar melhor layout a todos', (d) => relayoutAll(d))}>
            Aplicar a todos
          </button>
        </div>
      </Popover>

      <Popover label="View">
        {(
          [
            ['bleed', 'Sangria (bleed)'],
            ['safe', 'Safe zone'],
            ['fold', 'Dobra + faixa'],
            ['faces', 'Rostos'],
            ['diag', 'Diagnóstico (corte, DPI, score)'],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className="flex cursor-pointer items-center gap-2 py-1 text-sm">
            <input type="checkbox" className="accent-amber-500" checked={overlays[k]} onChange={(e) => st.set({ overlays: { ...overlays, [k]: e.target.checked } })} />
            {label}
          </label>
        ))}
      </Popover>

      <LabProfileSelector />

      <button onClick={() => open('publish')} className="relative rounded px-2.5 py-1.5 text-sm hover:bg-neutral-800" title="Cloud proofing (§6)">
        Publicar
        {openComments ? (
          <span className="absolute -right-1 -top-1 rounded-full bg-sky-500 px-1.5 text-[10px] font-bold leading-4 text-white">{openComments}</span>
        ) : null}
      </button>
      <button onClick={() => open('export')} className="rounded-md bg-amber-500 px-4 py-1.5 text-sm font-bold tracking-wide text-neutral-950 hover:bg-amber-400">
        EXPORT
      </button>
    </header>
  );
}

function LabProfileSelector() {
  const project = useEd((s) => s.project);
  const labs = useEd((s) => s.labs);
  const store = useEditorStore();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const pendingSpec = pendingId ? labs.find((l) => l.id === pendingId) : null;

  return (
    <div className="relative flex items-center gap-1">
      <select
        value={project.albumSpec.id}
        title="Perfil de laboratório (Fluxo E)"
        onChange={(e) => {
          const nextId = e.target.value;
          if (nextId && nextId !== project.albumSpec.id) setPendingId(nextId);
        }}
        className="max-w-48 truncate rounded bg-neutral-800 px-2 py-1.5 text-xs"
      >
        {labs.map((l) => (
          <option key={l.id} value={l.id}>
            {l.productName} — {l.labName}
          </option>
        ))}
      </select>
      {pendingSpec ? (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setPendingId(null)} />
          <div className="absolute right-0 top-full z-50 mt-1 w-72 rounded-lg border border-amber-500/50 bg-neutral-900 p-3 text-xs shadow-2xl">
            <div className="font-semibold text-white">Trocar para “{pendingSpec.productName}”?</div>
            <p className="mt-1 text-[11px] leading-snug text-neutral-400">
              Os spreads serão re-resolvidos mantendo a árvore de layout, fotos, ordem e travas (§4.5).
            </p>
            <div className="mt-2.5 flex justify-end gap-1.5">
              <button onClick={() => setPendingId(null)} className="rounded bg-neutral-800 px-2.5 py-1 text-neutral-300 hover:bg-neutral-700">
                Cancelar
              </button>
              <button
                onClick={() => {
                  const st = store.getState();
                  st.commit('Trocar perfil de laboratório', (d) => changeSpec(d, pendingSpec));
                  const issues = validateProject(store.getState().project);
                  const errors = issues.filter((i) => i.severity === 'error').length;
                  const warns = issues.filter((i) => i.severity === 'warning').length;
                  st.toast(`Perfil: ${pendingSpec.productName} · ${errors} erro(s), ${warns} aviso(s)`, errors ? 'warn' : 'ok');
                  setPendingId(null);
                }}
                className="rounded bg-amber-500 px-2.5 py-1 font-semibold text-neutral-950 hover:bg-amber-400"
              >
                Confirmar troca
              </button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function SpecBanner() {
  const spec = useEd((s) => s.project.albumSpec);
  const labs = useEd((s) => s.labs);
  const store = useEditorStore();
  const latest = labs.find((l) => l.id === spec.id);
  if (!latest || !latest.specHash || latest.specHash === spec.specHash) return null;
  return (
    <div className="flex items-center gap-3 bg-sky-900/60 px-4 py-1.5 text-xs text-sky-100">
      Atualização disponível para o perfil “{spec.productName}”. O projeto usa um snapshot e só muda com confirmação (§5.5).
      <button
        className="rounded bg-sky-600 px-2 py-0.5 font-semibold hover:bg-sky-500"
        onClick={() => store.getState().commit('Aplicar atualização do perfil', (d) => changeSpec(d, latest))}
      >
        Aplicar
      </button>
    </div>
  );
}

function Toasts() {
  const toasts = useEd((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col items-end gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`rounded-md px-3 py-2 text-sm shadow-xl ${
            t.tone === 'error' ? 'bg-red-600' : t.tone === 'warn' ? 'bg-amber-600' : t.tone === 'ok' ? 'bg-emerald-600' : 'bg-neutral-700'
          }`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}
