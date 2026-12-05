import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import Editor from '@/components/editor/Editor';
import { ensureLabs, getProject } from '@/lib/server/repo';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const project = await getProject(id);
  return { title: project ? `${project.name} — Lâmina` : 'Projeto não encontrado' };
}

export default async function ProjectPage({ params }: Props) {
  const { id } = await params;
  const [project, labs] = await Promise.all([getProject(id), ensureLabs()]);
  if (!project) notFound();
  return <Editor initialProject={project} labs={labs} />;
}
