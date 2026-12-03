// PO ledger: po_lines.qty_billed moves only when an invoice is approved / partially approved.
import 'server-only';
import { db } from '@/lib/db';
import type { InvoiceRecord } from '@/types';

/** Adds this invoice's approved quantities to the PO ledger. Idempotent (ledger_applied guard). */
export async function applyLedger(inv: Pick<InvoiceRecord, 'id' | 'matched_po' | 'match_table'> & { ledger_applied?: unknown }) {
  if (inv.ledger_applied || !inv.matched_po || !inv.match_table?.length) return;
  const sb = db();
  const applied: { po_number: string; line_no: number; qty: number }[] = [];
  for (const row of inv.match_table) {
    if (row.po_line_no == null || row.approve_qty <= 0) continue;
    const { data: line } = await sb.from('po_lines').select('qty_billed').eq('po_number', inv.matched_po).eq('line_no', row.po_line_no).single();
    if (!line) continue;
    await sb.from('po_lines').update({ qty_billed: Number(line.qty_billed) + row.approve_qty }).eq('po_number', inv.matched_po).eq('line_no', row.po_line_no);
    applied.push({ po_number: inv.matched_po, line_no: row.po_line_no, qty: row.approve_qty });
  }
  await sb.from('invoices').update({ ledger_applied: applied }).eq('id', inv.id);
}

export async function audit(entry: { invoice_id?: string | null; vendor_id?: string | null; action: string; field?: string | null; old_value?: unknown; new_value?: unknown; reason?: string | null }) {
  const s = (v: unknown) => (v == null ? null : typeof v === 'string' ? v : JSON.stringify(v));
  await db().from('audit_log').insert({
    invoice_id: entry.invoice_id ?? null, vendor_id: entry.vendor_id ?? null, action: entry.action,
    field: entry.field ?? null, old_value: s(entry.old_value), new_value: s(entry.new_value), reason: entry.reason ?? null,
  });
}
