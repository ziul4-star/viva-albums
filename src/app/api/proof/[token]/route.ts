import { ProofError, addComment, approve, viewByToken } from '@/lib/server/repo';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ token: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { token } = await params;
  const session = await viewByToken(token);
  if (!session) return Response.json({ error: 'Link inválido, expirado ou revogado' }, { status: 404 });
  return Response.json({ session });
}

export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'JSON inválido' }, { status: 400 });
  }
  try {
    if (body.action === 'comment') {
      const session = await addComment(token, {
        spreadId: String(body.spreadId ?? ''),
        frameId: typeof body.frameId === 'string' ? body.frameId : null,
        x: Number(body.x ?? 0.5),
        y: Number(body.y ?? 0.5),
        authorName: String(body.authorName ?? ''),
        text: String(body.text ?? ''),
        type: String(body.type ?? 'change_request'),
      });
      return Response.json({ session });
    }
    if (body.action === 'approve') {
      const session = await approve(token, { spreadId: typeof body.spreadId === 'string' ? body.spreadId : undefined, all: body.all === true });
      return Response.json({ session });
    }
    return Response.json({ error: 'Ação desconhecida' }, { status: 400 });
  } catch (e) {
    if (e instanceof ProofError) return Response.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
