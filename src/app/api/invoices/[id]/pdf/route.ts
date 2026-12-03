// GET — the invoice PDF, inline (proxied from private storage; browser never touches Supabase).
import { CONFIG } from '@/config';
import { db } from '@/lib/db';
import { getInvoice } from '@/lib/server/invoices';
import { HttpError, route, type IdCtx } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

export const GET = route(async (_req: Request, { params }: IdCtx) => {
  const inv = await getInvoice((await params).id);
  if (!inv.file_url) throw new HttpError(404, 'No file');
  const { data, error } = await db().storage.from(CONFIG.storageBucket).download(inv.file_url);
  if (error || !data) throw new HttpError(404, error?.message ?? 'File not found');
  return new Response(data, {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${inv.file_name.replace(/"/g, '')}"`, 'Cache-Control': 'private, max-age=3600' },
  });
});
