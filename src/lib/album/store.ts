import { createContext, useContext } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';
import { applyPatches, enablePatches, produce, produceWithPatches, type Patch } from 'immer';
import type { PhotoAdjustments, Project, Spread } from './types';
import type { LayoutCandidate } from './layout';
import { geometryFor } from './geometry';
import { applyCandidate, candidatesFor } from './ops';

enablePatches();

export type Recipe = (draft: Project) => void;
export type ViewMode = 'editor' | 'storyboard' | 'present';

export interface Command {
  label: string;
  patches: Patch[];
  inversePatches: Patch[];
  timestamp: string;
  coalesceKey?: string;
  at: number;
}

export interface CyclingState {
  spreadId: string;
  candidates: LayoutCandidate[];
  imageIds: string[];
  index: number;
  relaxed: boolean;
}

export interface Overlays {
  fold: boolean;
  diag: boolean;
}

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'warn' | 'error' | 'ok';
}

export interface CutFrameSource {
  spreadId: string;
  frameId: string;
  imageId: string;
}

export interface EditorState {
  project: Project;
  current: number; // 0..spreads.length-1
  viewMode: ViewMode;
  selectedFrameId: string | null;
  cutFrameSource: CutFrameSource | null;
  traySelection: string[];
  trayAnchor: string | null;
  lightboxImageId: string | null;
  templatesOpen: boolean;
  adjustOpen: boolean;
  copiedAdjustments: PhotoAdjustments | null;
  bypassAdjustImageId: string | null;
  undoStack: Command[];
  redoStack: Command[];
  cycling: CyclingState | null;
  transientBefore: Project | null;
  overlays: Overlays;
  saveState: 'saved' | 'dirty' | 'saving' | 'error';
  version: number;
  toasts: Toast[];

  commit: (label: string, recipe: Recipe, coalesceKey?: string) => void;
  undo: () => void;
  redo: () => void;
  beginTransient: () => void;
  updateTransient: (recipe: Recipe) => void;
  endTransient: (label: string | null, finalRecipe?: Recipe) => void;
  cycle: (dir: 1 | -1) => void;
  selectCandidateIndex: (index: number) => void;
  confirmCycling: () => void;
  cancelCycling: () => void;
  setCurrent: (i: number) => void;
  set: (patch: Partial<EditorState>) => void;
  toast: (text: string, tone?: Toast['tone']) => void;
}

const MAX_UNDO = 200;
let toastSeq = 1;

export function findSpread(p: Project, id: string): Spread | undefined {
  return p.spreads.find((s) => s.id === id);
}

export function currentSpread(st: Pick<EditorState, 'project' | 'current'>): Spread | undefined {
  if (!st.project.spreads.length) return undefined;
  const idx = Math.max(0, Math.min(st.current, st.project.spreads.length - 1));
  return st.project.spreads[idx];
}

export function createEditorStore(project: Project): StoreApi<EditorState> {
  return createStore<EditorState>()((set, get) => {
    const pushCommand = (cmd: Omit<Command, 'timestamp' | 'at'>, next: Project, coalesce = false) => {
      const st = get();
      const now = Date.now();
      const last = st.undoStack[st.undoStack.length - 1];
      let undoStack: Command[];
      if (coalesce && last && cmd.coalesceKey && last.coalesceKey === cmd.coalesceKey && now - last.at < 800) {
        undoStack = [
          ...st.undoStack.slice(0, -1),
          {
            ...last,
            patches: [...last.patches, ...cmd.patches],
            inversePatches: [...cmd.inversePatches, ...last.inversePatches],
            at: now,
          },
        ];
      } else {
        undoStack = [...st.undoStack, { ...cmd, timestamp: new Date(now).toISOString(), at: now }].slice(-MAX_UNDO);
      }
      set({ project: next, undoStack, redoStack: [], saveState: 'dirty', version: st.version + 1 });
    };

    return {
      project,
      current: 0,
      viewMode: 'editor',
      selectedFrameId: null,
      cutFrameSource: null,
      traySelection: [],
      trayAnchor: null,
      lightboxImageId: null,
      templatesOpen: false,
      adjustOpen: false,
      copiedAdjustments: null,
      bypassAdjustImageId: null,
      undoStack: [],
      redoStack: [],
      cycling: null,
      transientBefore: null,
      overlays: { fold: true, diag: false },
      saveState: project.filePath ? 'saved' : 'dirty',
      version: 0,
      toasts: [],

      commit: (label, recipe, coalesceKey) => {
        if (get().cycling) get().confirmCycling();
        const base = get().project;
        const [next, patches, inversePatches] = produceWithPatches(base, (d) => recipe(d as Project));
        if (!patches.length) return;
        pushCommand({ label, patches, inversePatches, coalesceKey }, next, !!coalesceKey);
      },

      undo: () => {
        if (get().cycling) get().cancelCycling();
        const st = get();
        const cmd = st.undoStack[st.undoStack.length - 1];
        if (!cmd) return;
        set({
          project: applyPatches(st.project, cmd.inversePatches),
          undoStack: st.undoStack.slice(0, -1),
          redoStack: [...st.redoStack, cmd],
          saveState: 'dirty',
          version: st.version + 1,
          selectedFrameId: null,
          cutFrameSource: null,
        });
        get().toast(`Desfeito: ${cmd.label}`);
      },

      redo: () => {
        if (get().cycling) get().cancelCycling();
        const st = get();
        const cmd = st.redoStack[st.redoStack.length - 1];
        if (!cmd) return;
        set({
          project: applyPatches(st.project, cmd.patches),
          redoStack: st.redoStack.slice(0, -1),
          undoStack: [...st.undoStack, cmd],
          saveState: 'dirty',
          version: st.version + 1,
          selectedFrameId: null,
          cutFrameSource: null,
        });
        get().toast(`Refeito: ${cmd.label}`);
      },

      beginTransient: () => {
        if (!get().transientBefore) set({ transientBefore: get().project });
      },

      updateTransient: (recipe) => set((st) => ({ project: produce(st.project, (d) => recipe(d as Project)) })),

      endTransient: (label, finalRecipe) => {
        const st = get();
        const before = st.transientBefore;
        if (!before) return;
        if (!label || !finalRecipe) {
          set({ project: before, transientBefore: null });
          return;
        }
        const [next, patches, inversePatches] = produceWithPatches(before, (d) => finalRecipe(d as Project));
        set({ transientBefore: null });
        if (!patches.length) {
          set({ project: before });
          return;
        }
        pushCommand({ label, patches, inversePatches }, next);
      },

      cycle: (dir) => {
        const st = get();
        const spread = currentSpread(st);
        if (!spread || spread.frames.length === 0) return;
        if (spread.layout.locked) {
          get().toast('Lâmina travada (tecla L para destravar).', 'warn');
          return;
        }
        let cyc = st.cycling;
        if (!cyc || cyc.spreadId !== spread.id) {
          if (cyc) get().confirmCycling();
          const res = candidatesFor(get().project, spread, 20);
          if (res.candidates.length < 2) {
            get().toast('Só existe 1 layout válido para estas fotos.', 'info');
            return;
          }
          get().beginTransient();
          cyc = {
            spreadId: spread.id,
            candidates: res.candidates,
            imageIds: res.imageIds,
            index: res.candidates.findIndex((c) => c.key === spread.layout.treeKey),
            relaxed: res.relaxed,
          };
        }
        const n = cyc.candidates.length;
        const index = cyc.index < 0 ? (dir > 0 ? 0 : n - 1) : (((cyc.index + dir) % n) + n) % n;
        const cand = cyc.candidates[index];
        const c = cyc;
        get().updateTransient((d) => {
          const s = findSpread(d, c.spreadId);
          if (s) applyCandidate(d, s, cand, c.imageIds, geometryFor(d), { index, relaxed: c.relaxed });
        });
        set({ cycling: { ...c, index } });
      },

      selectCandidateIndex: (index) => {
        const st = get();
        const spread = currentSpread(st);
        if (!spread || spread.frames.length === 0) return;
        if (spread.layout.locked) {
          get().toast('Lâmina travada (tecla L para destravar).', 'warn');
          return;
        }
        const res = candidatesFor(st.project, spread, 20);
        const cand = res.candidates[index];
        if (!cand) return;
        if (st.cycling) get().cancelCycling();
        get().commit('Escolher template de layout', (d) => {
          const s = findSpread(d, spread.id);
          if (s) applyCandidate(d, s, cand, res.imageIds, geometryFor(d), { index, relaxed: res.relaxed });
        });
      },

      confirmCycling: () => {
        const cyc = get().cycling;
        if (!cyc) return;
        set({ cycling: null });
        const cand = cyc.candidates[cyc.index];
        if (cyc.index < 0 || !cand) {
          get().endTransient(null);
          return;
        }
        get().endTransient('Trocar variação de layout', (d) => {
          const s = findSpread(d, cyc.spreadId);
          if (s) applyCandidate(d, s, cand, cyc.imageIds, geometryFor(d), { index: cyc.index, relaxed: cyc.relaxed });
        });
      },

      cancelCycling: () => {
        if (!get().cycling) return;
        set({ cycling: null });
        get().endTransient(null);
      },

      setCurrent: (i) => {
        if (get().cycling) get().confirmCycling();
        const max = Math.max(0, get().project.spreads.length - 1);
        set({ current: Math.max(0, Math.min(i, max)), selectedFrameId: null });
      },

      set: (patch) => {
        const nextPatch: Partial<EditorState> = { ...patch };
        if (nextPatch.adjustOpen === true && nextPatch.templatesOpen === undefined) {
          nextPatch.templatesOpen = false;
        } else if (nextPatch.templatesOpen === true && nextPatch.adjustOpen === undefined) {
          nextPatch.adjustOpen = false;
        }
        set(nextPatch);
      },

      toast: (text, tone = 'info') => {
        const id = toastSeq++;
        set((st) => ({ toasts: [...st.toasts.slice(-3), { id, text, tone }] }));
        setTimeout(() => set((st) => ({ toasts: st.toasts.filter((t) => t.id !== id) })), 3600);
      },
    };
  });
}

export const EditorContext = createContext<StoreApi<EditorState> | null>(null);

export function useEditorStore(): StoreApi<EditorState> {
  const store = useContext(EditorContext);
  if (!store) throw new Error('EditorContext missing');
  return store;
}

export function useEd<T>(selector: (s: EditorState) => T): T {
  return useStore(useEditorStore(), selector);
}
