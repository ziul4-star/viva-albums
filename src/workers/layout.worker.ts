import { autoBuild, type AutoBuildOptions, type AutoBuildResult } from '../lib/album/autobuild';
import { candidatesFor } from '../lib/album/ops';
import type { Project, Spread } from '../lib/album/types';
import type { GenerateResult } from '../lib/album/layout';

export type WorkerRequest =
  | { id: number; type: 'autoBuild'; project: Project; opts: AutoBuildOptions }
  | { id: number; type: 'candidates'; project: Project; spread: Spread; limit?: number };

export type WorkerResponse =
  | { id: number; ok: true; result: AutoBuildResult | (GenerateResult & { imageIds: string[] }) }
  | { id: number; ok: false; error: string };

self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const msg = e.data;
  try {
    if (msg.type === 'autoBuild') {
      const result = autoBuild(msg.project, msg.opts);
      self.postMessage({ id: msg.id, ok: true, result } satisfies WorkerResponse);
    } else if (msg.type === 'candidates') {
      const result = candidatesFor(msg.project, msg.spread, msg.limit ?? 20);
      self.postMessage({ id: msg.id, ok: true, result } satisfies WorkerResponse);
    }
  } catch (err) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : 'Erro no worker de layout',
    } satisfies WorkerResponse);
  }
};
