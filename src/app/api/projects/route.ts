import { ensureLabs, getLab, insertProject, listProjects } from '@/lib/server/repo';
import { addImages, autoCover, createProject } from '@/lib/album/ops';
import { autoBuild } from '@/lib/album/autobuild';
import { buildFixtureDemo, buildStockDemo } from '@/lib/album/demo';
import type { AlbumSpec } from '@/lib/album/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  return Response.json({ projects: await listProjects() });
}

function defaultTargetSpreads(spec: AlbumSpec): number {
  const step = Math.max(2, spec.pages.step);
  let pages = Math.max(spec.pages.min, Math.min(24, spec.pages.max));
  pages = Math.ceil(pages / step) * step;
  return Math.max(1, Math.round(pages / 2));
}

export async function POST(req: Request) {
  let body: { name?: string; labSpecId?: string; dataset?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'JSON inválido' }, { status: 400 });
  }
  const spec = (body.labSpecId ? await getLab(body.labSpecId) : null) ?? (await ensureLabs())[0];
  if (!spec) return Response.json({ error: 'Nenhum perfil de laboratório disponível' }, { status: 500 });
  const name = (body.name ?? '').trim().slice(0, 120) || 'Novo álbum';
  const project = createProject(name, spec);
  const dataset = body.dataset === 'stock' || body.dataset === 'fixture' ? body.dataset : 'empty';
  if (dataset !== 'empty') {
    addImages(project, dataset === 'stock' ? buildStockDemo() : buildFixtureDemo());
    const res = autoBuild(project, { targetSpreads: defaultTargetSpreads(spec), onlyFavorites: false, minRating: 0, density: 3.5 });
    project.spreads = res.spreads;
    autoCover(project);
  }
  await insertProject(project);
  return Response.json({ id: project.id }, { status: 201 });
}
