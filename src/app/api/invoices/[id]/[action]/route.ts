// POST /api/invoices/[id]/{edit,rerun,approve,reject,override,manager-approve,save-alias}
// Every clerk/manager action is written to audit_log.
import { CONFIG } from '@/config';
import { db } from '@/lib/db';
import { runInvoice } from '@/lib/pipeline/run';
import { emptyExtraction } from '@/lib/pipeline/extract';
import { round2 } from '@/lib/pipeline/fmt';
import { applyLedger, audit } from '@/lib/server/ledger';
import { getInvoice } from '@/lib/server/invoices';
import { HttpError, route, type IdActionCtx } from '@/lib/server/http';
import type { EditRequest, ExtractedInvoice, InvoiceRecord, InvoiceStatus } from '@/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NUMERIC = new Set(['taxable_value', 'cgst_rate', 'cgst_amount', 'sgst_rate', 'sgst_amount', 'igst_rate', 'igst_amount', 'total']);
const APPROVED = new Set<InvoiceStatus>(['Approved', 'Approved with note', 'Partially approved']);

function assertEditable(inv: InvoiceRecord) {
  if (inv.status === 'Queued' || inv.status === 'Processing') throw new HttpError(409, 'Invoice is still in the queue');
  if (APPROVED.has(inv.status)) throw new HttpError(409, `Invoice is already ${inv.status.toLowerCase()} — the ledger has been updated`);
}

/** Approve (clerk approve / override): partial if the match held quantity back; approval limit still applies. */
async function approve(inv: InvoiceRecord & { ledger_applied: unknown }) {
  const rows = inv.match_table ?? [];
  const data = (inv.corrected ?? inv.extracted) as ExtractedInvoice | null;
  const total = inv.total_amount ?? data?.total.value ?? 0;
  const taxable = data?.taxable_value.value ?? 0;
  const partial = rows.some((r) => r.po_line_no != null && r.approve_qty < (r.invoiced ?? 0));
  const approvedTaxable = rows.reduce((s, r) => s + r.approve_qty * (r.invoice_rate ?? r.po_rate ?? 0), 0);
  const approved = partial && taxable > 0 ? round2((total * approvedTaxable) / taxable) : total;
  const held = round2(total - approved);
  const status: InvoiceStatus = partial ? 'Partially approved' : 'Approved';
  const overLimit = approved > CONFIG.approvalLimit;
  await db().from('invoices').update({
    status: overLimit ? 'Awaiting manager approval' : status, pending_status: overLimit ? status : null,
    review_list: null, approved_amount: approved, held_amount: held,
    next_action: overLimit ? `Above the ₹5,00,000 approval limit — manager sign-off required.` : 'Ready for payment run.',
  }).eq('id', inv.id);
  if (!overLimit) await applyLedger(inv);
}

export const POST = route(async (req: Request, { params }: IdActionCtx) => {
  const { id, action } = await params;
  const inv = await getInvoice(id);
  const body = (await req.json().catch(() => ({}))) as EditRequest & { reason?: string };
  const reason = body.reason?.trim();

  switch (action) {
    case 'edit': {
      assertEditable(inv);
      const corrected: ExtractedInvoice = JSON.parse(JSON.stringify(inv.corrected ?? inv.extracted ?? emptyExtraction()));
      const rec = corrected as unknown as Record<string, { value: unknown; confidence: number }>;
      for (const [k, raw] of Object.entries(body.fields ?? {})) {
        if (!(k in rec) || k === 'lines') continue;
        const value = raw === '' || raw == null ? null : NUMERIC.has(k) ? Number(String(raw).replace(/[^0-9.\-]/g, '')) : String(raw).trim();
        if (value !== null && typeof value === 'number' && !isFinite(value)) throw new HttpError(400, `${k} must be a number`);
        const old = rec[k].value;
        if (old === value) continue;
        rec[k] = { value, confidence: 1 }; // clerk-verified
        await audit({ invoice_id: id, action: 'field_edit', field: k, old_value: old, new_value: value });
      }
      if (body.lines) {
        const lines = body.lines.map((l) => ({ ...l, confidence: 1 }));
        if (JSON.stringify(lines.map(({ confidence: _c, ...x }) => x)) !== JSON.stringify(corrected.lines.map(({ confidence: _c, ...x }) => x))) {
          await audit({ invoice_id: id, action: 'field_edit', field: 'lines', old_value: corrected.lines, new_value: lines });
          corrected.lines = lines;
        }
      }
      await db().from('invoices').update({ corrected }).eq('id', id);
      await runInvoice(id, 'recheck');
      break;
    }
    case 'rerun':
      assertEditable(inv);
      await audit({ invoice_id: id, action: 'rerun' });
      await runInvoice(id, 'recheck');
      break;
    case 'approve':
      assertEditable(inv);
      if (inv.reason_codes.some((r) => r.severity === 'Critical') || inv.status === 'Rejected') throw new HttpError(409, 'Critical issues or rejections need an Override with a reason');
      if (inv.status === "Couldn't read") throw new HttpError(409, 'Enter the fields and re-run checks first');
      await approve(inv);
      await audit({ invoice_id: id, action: 'approve', old_value: inv.status, reason: reason ?? null });
      break;
    case 'override':
      assertEditable(inv);
      if (!reason) throw new HttpError(400, 'A reason is required to override');
      await approve(inv);
      await audit({ invoice_id: id, action: 'override', old_value: inv.status, new_value: 'Approved', reason });
      break;
    case 'reject':
      if (inv.status === 'Queued' || inv.status === 'Processing') throw new HttpError(409, 'Invoice is still in the queue');
      if (APPROVED.has(inv.status)) throw new HttpError(409, 'Already approved');
      if (!reason) throw new HttpError(400, 'A reason is required to reject');
      await db().from('invoices').update({ status: 'Rejected', review_list: null, pending_status: null, next_action: `Rejected by clerk: ${reason}` }).eq('id', id);
      await audit({ invoice_id: id, action: 'reject', old_value: inv.status, new_value: 'Rejected', reason });
      break;
    case 'manager-approve': {
      if (inv.status !== 'Awaiting manager approval') throw new HttpError(409, 'Invoice is not awaiting manager approval');
      const status = inv.pending_status ?? 'Approved';
      await db().from('invoices').update({ status, pending_status: null, next_action: 'Manager approved — ready for payment run.' }).eq('id', id);
      await applyLedger(inv);
      await audit({ invoice_id: id, action: 'manager_approve', old_value: inv.status, new_value: status, reason: reason ?? null });
      break;
    }
    case 'save-alias': {
      const rc = inv.reason_codes.find((r) => r.code === 'VENDOR_NAME_VARIANT');
      if (!inv.vendor_id || !rc?.found) throw new HttpError(409, 'No vendor name variant to save');
      const { data: v } = await db().from('vendors').select('aliases').eq('id', inv.vendor_id).single();
      const aliases: string[] = v?.aliases ?? [];
      if (!aliases.includes(rc.found)) await db().from('vendors').update({ aliases: [...aliases, rc.found] }).eq('id', inv.vendor_id);
      await audit({ invoice_id: id, vendor_id: inv.vendor_id, action: 'alias_add', field: 'aliases', new_value: rc.found });
      if (!APPROVED.has(inv.status)) await runInvoice(id, 'recheck');
      break;
    }
    default:
      throw new HttpError(404, `Unknown action ${action}`);
  }
  return getInvoice(id);
});
