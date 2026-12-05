import { getProject, publish, sessionForProject, setCommentResolved } from '@/lib/server/repo';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { id } = await params;
  return Response.json({ session: await sessionForProject(id) });
}

export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  let body: { action?: string; rotate?: boolean; commentId?: string; resolved?: boolean };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'JSON inválido' }, { status: 400 });
  }
  if (body.action === 'resolve' && body.commentId) {
    const session = await setCommentResolved(id, body.commentId, !!body.resolved);
    return session ? Response.json({ session }) : Response.json({ error: 'Sessão não encontrada' }, { status: 404 });
  }
  if (body.action === 'publish') {
    // Publishes the last SAVED version of the project (the editor flushes autosave first).
    const project = await getProject(id);
    if (!project) return Response.json({ error: 'Projeto não encontrado' }, { status: 404 });
    const result = await publish(project, !!body.rotate);
    return Response.json(result);
  }
  return Response.json({ error: 'Ação desconhecida' }, { status: 400 });
}
