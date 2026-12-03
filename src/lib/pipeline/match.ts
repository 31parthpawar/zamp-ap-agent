// Stage 5 — 3-way match: invoice vs PO vs GRN. Pure function.
// Per line: billable now = Σ qty_accepted (all GRNs on the PO line) − qty_billed (ledger).
import { CONFIG } from '@/config';
import { normalizePoNumber, normalizeText, similarity } from '@/lib/rules/normalize';
import type { CheckResult, ExtractedInvoice, MatchLineRow, PoLine, PurchaseOrder, ReasonCode, Severity, Vendor } from '@/types';
import type { MasterData } from '@/lib/server/data';
import { inr, qty, round2 } from './fmt';

export interface MatchResult {
  po: PurchaseOrder | null;
  rows: MatchLineRow[];
  reasons: ReasonCode[];
  checks: CheckResult[];
  messages: { text: string; level: 'info' | 'ok' | 'warn' | 'error' }[];
  partial: boolean;
  approvedTaxable: number | null; // taxable value of approve_qty across lines (for partial approval)
}

export function findPo(poNumber: string | null, md: MasterData): PurchaseOrder | null {
  const n = normalizePoNumber(poNumber);
  return n ? md.pos.find((p) => normalizePoNumber(p.po_number) === n) ?? null : null;
}

export const acceptedFor = (po: string, lineNo: number, md: MasterData) => {
  const grnNos = new Set(md.grns.filter((g) => g.po_number === po).map((g) => g.grn_number));
  return md.grnLines.filter((g) => grnNos.has(g.grn_number) && g.po_line_no === lineNo).reduce((s, g) => s + g.qty_accepted, 0);
};

/** Pair an invoice line to a PO line: by HSN first, then normalised description. */
function pairLine(desc: string | null, hsn: string | null, candidates: PoLine[]): PoLine | null {
  const nd = normalizeText(desc);
  const byHsn = hsn ? candidates.filter((l) => l.hsn === hsn) : [];
  if (byHsn.length === 1) return byHsn[0];
  if (byHsn.length > 1) return byHsn.sort((a, b) => similarity(nd, normalizeText(b.description)) - similarity(nd, normalizeText(a.description)))[0];
  const byDesc = candidates.find((l) => normalizeText(l.description) === nd);
  if (byDesc) return byDesc;
  const best = candidates.map((l) => ({ l, s: similarity(nd, normalizeText(l.description)) })).sort((a, b) => b.s - a.s)[0];
  return best && best.s >= 0.8 ? best.l : null;
}

export function match(inv: ExtractedInvoice, vendor: Vendor | null, md: MasterData): MatchResult {
  const r: MatchResult = { po: null, rows: [], reasons: [], checks: [], messages: [], partial: false, approvedTaxable: null };
  const say = (text: string, level: MatchResult['messages'][0]['level'] = 'info') => r.messages.push({ text, level });
  const fail = (code: string, severity: Severity, name: string, message: string, expected: string | null, found: string | null, field: string | null = null) => {
    r.checks.push({ name, passed: false, severity, expected, found });
    r.reasons.push({ code, severity, stage: 'match', message, expected, found, field });
  };

  const poNo = inv.po_number.value;
  const po = findPo(poNo, md);
  if (!po) {
    fail('PO_NOT_FOUND', 'Major', 'PO on record', `PO "${poNo}" was not found.`, 'existing PO', poNo, 'po_number');
    say(`PO "${poNo}" not found in purchase orders`, 'error');
    return r;
  }
  r.po = po;
  const lines = md.poLines.filter((l) => l.po_number === po.po_number);
  const ordered = lines.reduce((s, l) => s + l.qty_ordered, 0);
  const billed = lines.reduce((s, l) => s + l.qty_billed, 0);
  const vendorName = md.vendors.find((v) => v.id === po.vendor_id)?.legal_name ?? po.vendor_id;
  say(`${po.po_number} found (${po.status}, ${po.payment_mode === 'per_delivery' ? 'paid per delivery' : 'paid on full order'}, ${vendorName}) — ${qty(billed)} of ${qty(ordered)} units already billed`, 'ok');

  if (vendor && po.vendor_id !== vendor.id) {
    fail('PO_VENDOR_MISMATCH', 'Major', 'PO belongs to this vendor', `${po.po_number} belongs to ${vendorName}, not ${vendor.legal_name}.`, vendor.legal_name, vendorName, 'po_number');
    say(`${po.po_number} belongs to ${vendorName}, not ${vendor.legal_name}`, 'error');
    return r;
  }
  r.checks.push({ name: 'PO belongs to this vendor', passed: true, expected: vendor?.legal_name ?? null, found: vendorName });

  if (po.status !== 'open') fail('PO_CLOSED', 'Major', 'PO is open', `${po.po_number} is ${po.status}.`, 'open', po.status, 'po_number');
  else if (lines.length && lines.every((l) => l.qty_billed >= l.qty_ordered)) fail('PO_FULLY_BILLED', 'Major', 'PO not fully billed', `${po.po_number} is already fully billed (${qty(billed)} of ${qty(ordered)}).`, `< ${qty(ordered)} billed`, qty(billed), 'po_number');
  else r.checks.push({ name: 'PO is open', passed: true, expected: 'open', found: po.status });

  const grns = md.grns.filter((g) => g.po_number === po.po_number);
  if (!grns.length) {
    fail('NO_GRN', 'Major', 'Goods received (GRN)', `No goods receipt for ${po.po_number} — invoice billed before delivery.`, 'GRN on record', 'none');
    say(`No GRN for ${po.po_number} — billed before delivery`, 'error');
  } else {
    const desc = grns.map((g) => {
      const acc = md.grnLines.filter((x) => x.grn_number === g.grn_number).reduce((s, x) => s + x.qty_accepted, 0);
      return `${g.grn_number} (${g.received_date}, ${qty(acc)} accepted)`;
    });
    say(`${grns.length === 1 ? '1 GRN' : `${grns.length} GRNs`}: ${desc.join('; ')}`, 'ok');
  }

  // Per-line match
  const unpaired = [...lines];
  let approvedTaxable = 0;
  inv.lines.forEach((il, i) => {
    const pl = pairLine(il.description, il.hsn, unpaired);
    const invQty = il.qty ?? 0;
    if (!pl) {
      r.rows.push({ invoice_line: i + 1, description: il.description, hsn: il.hsn, po_line_no: null, ordered: null, received_accepted: null, already_billed: null, billable_now: null, invoiced: il.qty, invoice_rate: il.rate, po_rate: null, approve_qty: 0, result: 'Not on PO', severity: 'Major' });
      fail('LINE_NOT_ON_PO', 'Major', `Line ${i + 1} on PO`, `Line ${i + 1} "${il.description ?? '—'}" (${inr(il.amount)}) is not on ${po.po_number}.`, 'line on PO', il.description, 'lines');
      say(`Line ${i + 1} "${il.description ?? '—'}" has no matching PO line (${inr(il.amount)})`, 'error');
      return;
    }
    unpaired.splice(unpaired.indexOf(pl), 1);
    const accepted = acceptedFor(po.po_number, pl.line_no, md);
    const billable = round2(accepted - pl.qty_billed);
    const remaining = round2(pl.qty_ordered - pl.qty_billed);
    const issues: string[] = [];
    let severity = null as Severity | null;
    let approveQty = invQty;
    const rank: Record<Severity, number> = { Info: 0, Minor: 1, Major: 2, Critical: 3 };
    const bump = (s: Severity) => { if (!severity || rank[s] > rank[severity]) severity = s; };

    // Rate
    if (il.rate != null && il.rate > pl.rate + CONFIG.rateTolerance) {
      issues.push(`Rate higher than PO (${inr(il.rate)} vs ${inr(pl.rate)})`); bump('Major');
      fail('RATE_HIGHER', 'Major', `Line ${i + 1} rate = PO rate`, `Line ${i + 1}: rate ${inr(il.rate)} is higher than PO rate ${inr(pl.rate)} — overcharge.`, inr(pl.rate), inr(il.rate), 'lines');
    } else if (il.rate != null && il.rate < pl.rate - CONFIG.rateTolerance) {
      issues.push(`Rate lower than PO (${inr(il.rate)} vs ${inr(pl.rate)})`); bump('Major');
      fail('RATE_LOWER', 'Major', `Line ${i + 1} rate = PO rate`, `Line ${i + 1}: rate ${inr(il.rate)} is lower than PO rate ${inr(pl.rate)} — vendor may re-bill the difference.`, inr(pl.rate), inr(il.rate), 'lines');
    } else r.checks.push({ name: `Line ${i + 1} rate = PO rate`, passed: true, expected: inr(pl.rate), found: inr(il.rate) });

    // Quantity
    if (invQty > remaining) {
      issues.push(`Billing more than ordered (${qty(invQty)} > ${qty(remaining)} remaining)`); bump('Major');
      approveQty = Math.max(0, Math.min(billable, remaining));
      fail('QTY_OVER_ORDER', 'Major', `Line ${i + 1} qty ≤ ordered − billed`, `Line ${i + 1}: invoiced ${qty(invQty)}, but only ${qty(remaining)} of ${qty(pl.qty_ordered)} ordered remain unbilled.`, `≤ ${qty(remaining)}`, qty(invQty), 'lines');
    } else if (invQty <= billable) {
      r.checks.push({ name: `Line ${i + 1} qty ≤ billable now`, passed: true, expected: `≤ ${qty(billable)}`, found: qty(invQty) });
    } else if (po.payment_mode === 'per_delivery') {
      approveQty = Math.max(0, billable);
      r.partial = true;
      issues.push(`Partial: ${qty(approveQty)} of ${qty(invQty)} billable`);
      // Info only (no points, no block) — listed on the decision card so the held amount is explained
      r.reasons.push({
        code: 'PARTIAL_DELIVERY', severity: 'Info', stage: 'match',
        message: `Line ${i + 1}: invoiced ${qty(invQty)} but only ${qty(billable)} delivered and not yet billed (${qty(accepted)} accepted − ${qty(pl.qty_billed)} billed). ${po.po_number} is paid per delivery, so ${qty(approveQty)} are approved and ${qty(invQty - approveQty)} held until delivered.`,
        expected: `≤ ${qty(billable)} (billable now)`, found: qty(invQty), field: 'lines',
      });
      r.checks.push({ name: `Line ${i + 1} qty ≤ billable now`, passed: false, severity: null, expected: `≤ ${qty(billable)}`, found: `${qty(invQty)} → approve ${qty(approveQty)}, hold ${qty(invQty - approveQty)}` });
    } else {
      issues.push(`${qty(invQty - billable)} not yet received (paid on full order)`); bump('Minor');
      r.reasons.push({ code: 'QTY_NOT_YET_RECEIVED', severity: 'Minor', stage: 'match', message: `Line ${i + 1}: invoiced ${qty(invQty)} but only ${qty(billable)} received and unbilled (PO paid on full order).`, expected: `≤ ${qty(billable)}`, found: qty(invQty), field: 'lines' });
      r.checks.push({ name: `Line ${i + 1} qty ≤ billable now`, passed: false, severity: 'Minor', expected: `≤ ${qty(billable)}`, found: qty(invQty) });
    }

    approvedTaxable += approveQty * (il.rate ?? pl.rate);
    const result = issues.length ? issues.join('; ') : 'Pass';
    r.rows.push({ invoice_line: i + 1, description: il.description, hsn: il.hsn, po_line_no: pl.line_no, ordered: pl.qty_ordered, received_accepted: accepted, already_billed: pl.qty_billed, billable_now: billable, invoiced: il.qty, invoice_rate: il.rate, po_rate: pl.rate, approve_qty: approveQty, result, severity });
    say(
      `Line ${i + 1} (HSN ${il.hsn ?? '—'}) → PO line ${pl.line_no}: invoiced ${qty(invQty)}, billable now ${qty(billable)} (${qty(accepted)} accepted − ${qty(pl.qty_billed)} billed), rate ${inr(il.rate)} vs PO ${inr(pl.rate)} — ${result}`,
      severity === 'Major' ? 'error' : severity || issues.length ? 'warn' : 'ok',
    );
  });

  r.approvedTaxable = round2(approvedTaxable);
  if (r.partial) {
    say(`${po.po_number} is paid per delivery → approve delivered quantity, hold the rest`, 'warn');
  }
  return r;
}
