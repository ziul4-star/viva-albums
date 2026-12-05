import { and, eq, lte, desc } from 'drizzle-orm';
import { db, hasDatabase, readFallbackPreview } from '@/db';
import { imagePreviews } from '@/db/schema';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ fingerprint: string; level: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const { fingerprint, level } = await params;
  const lv = Math.max(0, Math.min(2, Number(level) || 0));
  if (!hasDatabase) {
    const row = readFallbackPreview(fingerprint, lv);
    if (row) {
      return new Response(new Uint8Array(row.bytes), {
        headers: {
          'Content-Type': row.mime,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }
    return new Response('not found', { status: 404 });
  }
  // Fall back to the closest smaller level if the requested one was never generated.
  const [row] = await db
    .select()
    .from(imagePreviews)
    .where(and(eq(imagePreviews.fingerprint, fingerprint), lte(imagePreviews.level, lv)))
    .orderBy(desc(imagePreviews.level))
    .limit(1);
  if (!row) return new Response('not found', { status: 404 });
  return new Response(new Uint8Array(row.bytes), {
    headers: {
      'Content-Type': row.mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

