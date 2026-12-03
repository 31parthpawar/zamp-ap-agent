// GET /api/invoices/[id] → InvoiceDetail
import { db } from '@/lib/db';
import { getInvoice } from '@/lib/server/invoices';
import { route, type IdCtx } from '@/lib/server/http';
import type { InvoiceDetail } from '@/types';

export const dynamic = 'force-dynamic';

export const GET = route(async (_req: Request, { params }: IdCtx): Promise<InvoiceDetail> => {
  const { id } = await params;
  const inv = await getInvoice(id);
  const sb = db();
  const [vendor, audit, dup] = await Promise.all([
    inv.vendor_id ? sb.from('vendors').select('*').eq('id', inv.vendor_id).maybeSingle() : Promise.resolve({ data: null }),
    sb.from('audit_log').select('*').eq('invoice_id', id).order('created_at', { ascending: false }),
    inv.duplicate_of ? sb.from('invoices').select('id, file_name, invoice_number, invoice_date, total_amount, status').eq('id', inv.duplicate_of).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const { ledger_applied: _l, ...invoice } = inv;
  return {
    invoice,
    vendor: vendor.data ?? null,
    audit: audit.data ?? [],
    pdf_url: inv.file_url ? `/api/invoices/${id}/pdf` : null,
    duplicate_of: dup.data ? { ...dup.data, total_amount: dup.data.total_amount == null ? null : Number(dup.data.total_amount) } : null,
  };
});
