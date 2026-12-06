import { autoBuild, type AutoBuildOptions, type AutoBuildResult } from './autobuild';
import type { Project } from './types';

let worker: Worker | null = null;
let seq = 1;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (err: Error) => void }>();

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (!worker) {
    try {
      worker = new Worker(new URL('../../workers/layout.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
        const entry = pending.get(e.data.id);
        if (!entry) return;
        pending.delete(e.data.id);
        if (e.data.ok) entry.resolve(e.data.result);
        else entry.reject(new Error(e.data.error ?? 'Worker error'));
      };
      worker.onerror = () => {
        for (const entry of pending.values()) entry.reject(new Error('Layout worker error'));
        pending.clear();
        worker = null;
      };
    } catch {
      return null;
    }
  }
  return worker;
}

export async function runAutoBuildAsync(project: Project, opts: AutoBuildOptions): Promise<AutoBuildResult> {
  const w = getWorker();
  if (!w) return autoBuild(project, opts);
  const id = seq++;
  return new Promise<AutoBuildResult>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    w.postMessage({ id, type: 'autoBuild', project, opts });
  }).catch(() => autoBuild(project, opts));
}
