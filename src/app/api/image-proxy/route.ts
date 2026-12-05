export const dynamic = 'force-dynamic';

const ALLOWED_HOSTS = new Set(['images.pexels.com']);

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawUrl = searchParams.get('url');
  if (!rawUrl) {
    return Response.json({ error: 'Missing url parameter' }, { status: 400 });
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return Response.json({ error: 'Invalid url parameter' }, { status: 400 });
  }
  if (parsed.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsed.hostname)) {
    return Response.json({ error: 'Host not allowed' }, { status: 403 });
  }
  try {
    const upstream = await fetch(parsed.toString(), {
      headers: { Accept: 'image/webp,image/jpeg,image/png,image/*;q=0.8' },
    });
    if (!upstream.ok) {
      return Response.json({ error: `Upstream HTTP ${upstream.status}` }, { status: upstream.status });
    }
    const contentType = upstream.headers.get('content-type') ?? 'image/jpeg';
    const buf = await upstream.arrayBuffer();
    return new Response(buf, {
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, immutable',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch {
    return Response.json({ error: 'Failed to fetch upstream image' }, { status: 502 });
  }
}
