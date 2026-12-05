import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { viewByToken } from '@/lib/server/repo';
import { imageSrc } from '@/lib/album/geometry';
import { ProofViewer } from '@/components/ProofViewer';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const s = await viewByToken(token);
  if (!s) return { title: 'Link inválido', robots: { index: false } };
  const first = s.snapshot.spreads[0];
  const frame = first?.spread.frames.find((f) => f.imageId);
  const img = frame?.imageId ? s.snapshot.images[frame.imageId] : undefined;
  const og = img && img.source.kind === 'pexels' ? imageSrc(img, 1) : undefined;
  const title = `${s.albumName} — revisão do álbum`;
  const description = 'Toque para ver, comentar e aprovar o seu álbum.';
  return { title, description, robots: { index: false }, openGraph: { title, description, images: og ? [og] : undefined } };
}

export default async function ProofPage({ params }: Props) {
  const { token } = await params;
  const session = await viewByToken(token);
  if (!session) notFound();
  return <ProofViewer token={token} initial={session} />;
}
