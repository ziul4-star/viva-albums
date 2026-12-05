import { ensureLabs } from '@/lib/server/repo';

export const dynamic = 'force-dynamic';

export async function GET() {
  const labs = await ensureLabs();
  return Response.json({ labs });
}
