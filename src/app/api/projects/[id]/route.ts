import { deleteProject, getProject, saveProject } from '@/lib/server/repo';
import type { Project } from '@/lib/album/types';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  const project = await getProject(id);
  if (!project) return Response.json({ error: 'Projeto não encontrado' }, { status: 404 });
  return Response.json({ project });
}

function looksLikeProject(v: unknown): v is Project {
  if (!v || typeof v !== 'object') return false;
  const p = v as Partial<Project>;
  return typeof p.name === 'string' && Array.isArray(p.spreads) && !!p.cover && !!p.albumSpec && typeof p.images === 'object';
}

async function save(req: Request, { params }: Ctx) {
  const { id } = await params;
  let body: { doc?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'JSON inválido' }, { status: 400 });
  }
  if (!looksLikeProject(body.doc)) return Response.json({ error: 'Documento de projeto inválido' }, { status: 400 });
  const ok = await saveProject(id, body.doc);
  if (!ok) return Response.json({ error: 'Projeto não encontrado' }, { status: 404 });
  return Response.json({ ok: true, savedAt: new Date().toISOString() });
}

export const PUT = save;
/** POST alias so the editor can flush with navigator.sendBeacon on unload. */
export const POST = save;

export async function DELETE(_req: Request, { params }: Ctx) {
  const { id } = await params;
  await deleteProject(id);
  return Response.json({ ok: true });
}
