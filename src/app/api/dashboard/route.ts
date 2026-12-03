// GET /api/dashboard → DashboardStats
import { db, must } from '@/lib/db';
import { toRecord } from '@/lib/server/invoices';
import { route } from '@/lib/server/http';
import type { DashboardStats, InvoiceStatus } from '@/types';

export const dynamic = 'force-dynamic';

const APPROVED = new Set<InvoiceStatus>(['Approved', 'Approved with note', 'Partially approved']);

export const GET = route(async (): Promise<DashboardStats> => {
  const sb = db();
  const [rows, acts] = await Promise.all([
    sb.from('invoices').select('id, status, review_list, total_amount, reason_codes'),
    sb.from('audit_log').select('invoice_id, action').in('action', ['approve', 'override', 'manager_approve']),
  ]);
  const invoices = (must(rows, 'invoices') ?? []).map((r) => toRecord(r));
  const touched = new Set((must(acts, 'audit') ?? []).map((a) => a.invoice_id));

  const processed = invoices.filter((i) => i.status !== 'Queued' && i.status !== 'Processing');
  const auto = processed.filter((i) => APPROVED.has(i.status) && !touched.has(i.id)).length;
  const by_status: Partial<Record<InvoiceStatus, number>> = {};
  for (const i of invoices) by_status[i.status] = (by_status[i.status] ?? 0) + 1;

  const has = (i: { reason_codes: { code: string }[] }, codes: string[]) => (i.reason_codes ?? []).some((r) => codes.includes(r.code));
  const notPaid = (i: { status: InvoiceStatus }) => !APPROVED.has(i.status);
  const duplicates = processed.filter((i) => i.status === 'Rejected' && has(i, ['DUPLICATE_FILE', 'DUPLICATE_NUMBER'])).reduce((s, i) => s + (i.total_amount ?? 0), 0);
  const fraud = processed.filter((i) => notPaid(i) && has(i, ['BANK_MISMATCH', 'VENDOR_IMPERSONATION'])).reduce((s, i) => s + (i.total_amount ?? 0), 0);

  return {
    processed: processed.length,
    auto_approved: auto,
    auto_approved_pct: processed.length ? Math.round((auto / processed.length) * 100) : 0,
    on_hold: {
      Critical: invoices.filter((i) => i.status === 'Needs review' && i.review_list === 'Critical').length,
      Major: invoices.filter((i) => i.status === 'Needs review' && i.review_list === 'Major').length,
      'Low score': invoices.filter((i) => i.status === 'Needs review' && i.review_list === 'Low score').length,
    },
    awaiting_manager: by_status['Awaiting manager approval'] ?? 0,
    money_stopped: { duplicates, fraud, total: duplicates + fraud },
    by_status,
  };
});
