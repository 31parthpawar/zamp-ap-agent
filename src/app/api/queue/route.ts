// GET queue snapshot; POST { action: 'pause' | 'resume' }. State lives in the DB (app_state).
import { db } from '@/lib/db';
import { queueSnapshot } from '@/lib/server/invoices';
import { HttpError, route } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

export const GET = route(async () => queueSnapshot());

export const POST = route(async (req: Request) => {
  const { action } = (await req.json()) as { action?: string };
  if (action !== 'pause' && action !== 'resume') throw new HttpError(400, 'action must be pause or resume');
  const { error } = await db().from('app_state').update({ queue_state: action === 'pause' ? 'paused' : 'running' }).eq('id', 1);
  if (error) throw new Error(error.message);
  return queueSnapshot();
});
