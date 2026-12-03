// POST /api/reset — restore seed data and clear invoices + audit log (caches are kept so runs repeat exactly).
import { db } from '@/lib/db';
import { route } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

export const POST = route(async () => {
  const { error } = await db().rpc('reset_demo');
  if (error) throw new Error(error.message);
  return { ok: true };
});
