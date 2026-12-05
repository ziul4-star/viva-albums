import { db, hasDatabase, saveFallbackPreview } from '@/db';
import { imagePreviews } from '@/db/schema';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 16 * 1024 * 1024;
const MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Spike stand-in for the disk preview cache (§8.1): levels 0/1/2 keyed by fingerprint. */
export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: 'multipart inválido' }, { status: 400 });
  }
  const fingerprint = String(form.get('fingerprint') ?? '');
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(fingerprint)) return Response.json({ error: 'fingerprint inválido' }, { status: 400 });
  const rows: { fingerprint: string; level: number; mime: string; bytes: Buffer }[] = [];
  for (const level of [0, 1, 2]) {
    const f = form.get(`l${level}`);
    if (!f || typeof f === 'string') continue;
    if (f.size > MAX_BYTES || !MIME.has(f.type)) return Response.json({ error: `nível ${level} inválido` }, { status: 400 });
    rows.push({ fingerprint, level, mime: f.type, bytes: Buffer.from(await f.arrayBuffer()) });
  }
  if (!rows.length) return Response.json({ error: 'nenhum preview enviado' }, { status: 400 });
  if (!hasDatabase) {
    const now = new Date();
    for (const r of rows) {
      saveFallbackPreview({ ...r, createdAt: now });
    }
    return Response.json({ ok: true, levels: rows.map((r) => r.level) });
  }
  await db.insert(imagePreviews).values(rows).onConflictDoNothing();
  return Response.json({ ok: true, levels: rows.map((r) => r.level) });
}

