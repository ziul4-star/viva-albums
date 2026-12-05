import { fixtureScene } from '@/lib/album/fixtures';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const seed = Math.max(1, Math.min(100000, Math.floor(Number(url.searchParams.get('seed')) || 1)));
  const ar = Number(url.searchParams.get('ar')) || 1.5;
  const { svg } = fixtureScene(seed, ar);
  return new Response(svg, {
    headers: { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=31536000, immutable' },
  });
}
