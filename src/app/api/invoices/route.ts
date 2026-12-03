// GET /api/invoices?status=&review_list= → InvoiceRecord[] (newest first; review lists sorted by score, then due date)
import { db, must } from '@/lib/db';
import { toRecord } from '@/lib/server/invoices';
import { route } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

export const GET = route(async (req: Request) => {
  const url = new URL(req.url);
  const status = url.searchParams.get('status');
  const list = url.searchParams.get('review_list');
  let q = db().from('invoices').select('*');
  if (status) q = q.eq('status', status);
  if (list) q = q.eq('review_list', list);
  q = list
    ? q.order('score', { ascending: true, nullsFirst: true }).order('due_date', { ascending: true, nullsFirst: false })
    : q.order('created_at', { ascending: false });
  return (must(await q, 'invoices') ?? []).map(toRecord);
});
