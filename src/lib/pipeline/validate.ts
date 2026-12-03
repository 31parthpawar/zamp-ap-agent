// Stage 4 — Validate. Runs every check and collects all issues (never stops at the first one).
import { CONFIG } from '@/config';
import { cleanGstin } from '@/lib/rules/normalize';
import type { CheckResult, ExtractedInvoice, ReasonCode, Severity, Vendor } from '@/types';
import type { MasterData } from '@/lib/server/data';
import { inr, pct, plural, round2 } from './fmt';

export interface ValidateResult {
  reasons: ReasonCode[];
  checks: CheckResult[];
  messages: { text: string; level: 'info' | 'ok' | 'warn' | 'error' }[];
}

const tol = CONFIG.amountTolerance;
const near = (a: number, b: number) => Math.abs(a - b) <= tol;

/** Today in IST as YYYY-MM-DD (deterministic within a day). */
export function todayIST(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Vendor's GST rate for an HSN: exact code, else the longest shared prefix (min 4 digits). */
export function vendorRateFor(hsn: string | null, vendorId: string, md: MasterData): number | null {
  if (!hsn) return null;
  const items = md.items.filter((i) => i.vendor_id === vendorId);
  const exact = items.find((i) => i.hsn === hsn);
  if (exact) return exact.gst_rate;
  const pref = items.find((i) => i.hsn.length >= 4 && (hsn.startsWith(i.hsn) || i.hsn.startsWith(hsn)) && Math.min(hsn.length, i.hsn.length) >= 4);
  return pref ? pref.gst_rate : null;
}

export function validate(inv: ExtractedInvoice, vendor: Vendor | null, md: MasterData): ValidateResult {
  const r: ValidateResult = { reasons: [], checks: [], messages: [] };
  const fail = (code: string, severity: Severity, name: string, message: string, expected: string | null, found: string | null, field: string | null = null) => {
    r.checks.push({ name, passed: false, severity, expected, found });
    r.reasons.push({ code, severity, stage: 'validate', message, expected, found, field });
  };
  const pass = (name: string, expected: string | null, found: string | null) => r.checks.push({ name, passed: true, expected, found });

  // Required fields
  const required: [keyof ExtractedInvoice, string][] = [['invoice_number', 'Invoice number'], ['invoice_date', 'Invoice date'], ['total', 'Total']];
  for (const [k, label] of required) {
    const f = inv[k] as { value: unknown };
    if (f.value == null || f.value === '') fail('FIELD_MISSING', 'Major', `${label} present`, `${label} is missing.`, 'present', null, k);
    else pass(`${label} present`, 'present', String(f.value));
  }
  if (!inv.lines.length) fail('FIELD_MISSING', 'Major', 'Line items present', 'No line items found.', '≥ 1 line', '0 lines', 'lines');
  else pass('Line items present', '≥ 1 line', plural(inv.lines.length, 'line'));

  // PO number
  if (!inv.po_number.value) fail('PO_MISSING', 'Major', 'PO number present', 'No PO number on the invoice — cannot match to an order. Ask the vendor for the PO.', 'PO number', null, 'po_number');
  else pass('PO number present', 'PO number', inv.po_number.value);

  // Buyer GSTIN
  const buyer = cleanGstin(inv.buyer_gstin.value);
  if (buyer === cleanGstin(md.company.gstin)) pass('Buyer GSTIN = our GSTIN', md.company.gstin, buyer);
  else fail('BUYER_GSTIN_MISMATCH', 'Major', 'Buyer GSTIN = our GSTIN', `Invoice is billed to GSTIN ${buyer || '—'}, not ours (${md.company.gstin}).`, md.company.gstin, buyer || null, 'buyer_gstin');

  // HSN on each line (one Minor for all lines missing HSN)
  const noHsn = inv.lines.map((l, i) => (l.hsn ? null : i + 1)).filter((x): x is number => x != null);
  if (noHsn.length) fail('HSN_MISSING', 'Minor', 'HSN on every line', `HSN code missing on line ${noHsn.join(', ')}.`, 'HSN on every line', `missing on line ${noHsn.join(', ')}`, 'lines');
  else if (inv.lines.length) pass('HSN on every line', 'HSN on every line', 'all present');

  // Dates
  const date = inv.invoice_date.value;
  if (date && !isNaN(Date.parse(date))) {
    const today = todayIST();
    const age = daysBetween(date, today);
    if (age < 0) fail('DATE_FUTURE', 'Major', 'Invoice date not in future', `Invoice date ${date} is in the future.`, `≤ ${today}`, date, 'invoice_date');
    else pass('Invoice date not in future', `≤ ${today}`, date);
    if (age > CONFIG.staleInvoiceDays) fail('DATE_STALE', 'Minor', `Invoice ≤ ${CONFIG.staleInvoiceDays} days old`, `Invoice is ${age} days old (limit ${CONFIG.staleInvoiceDays}).`, `≤ ${CONFIG.staleInvoiceDays} days`, `${age} days`, 'invoice_date');
    else if (age >= 0) pass(`Invoice ≤ ${CONFIG.staleInvoiceDays} days old`, `≤ ${CONFIG.staleInvoiceDays} days`, `${age} days`);
  }

  // Invoice number length
  const num = inv.invoice_number.value;
  if (num && num.length > CONFIG.maxInvoiceNumberLength) fail('INVOICE_NO_LENGTH', 'Minor', `Invoice no. ≤ ${CONFIG.maxInvoiceNumberLength} chars`, `Invoice number has ${num.length} characters (GST limit ${CONFIG.maxInvoiceNumberLength}).`, `≤ ${CONFIG.maxInvoiceNumberLength}`, `${num.length}`, 'invoice_number');
  else if (num) pass(`Invoice no. ≤ ${CONFIG.maxInvoiceNumberLength} chars`, `≤ ${CONFIG.maxInvoiceNumberLength}`, `${num.length}`);

  // Maths: qty × rate = amount (per line)
  let lineMathOk = 0;
  inv.lines.forEach((l, i) => {
    if (l.qty == null || l.rate == null || l.amount == null) return;
    const exp = round2(l.qty * l.rate);
    if (near(exp, l.amount)) lineMathOk++;
    else fail('MATH_LINE', 'Major', `Line ${i + 1}: qty × rate = amount`, `Line ${i + 1}: ${l.qty} × ${l.rate} = ${inr(exp)}, but the invoice shows ${inr(l.amount)}.`, inr(exp), inr(l.amount), 'lines');
  });
  if (inv.lines.length && lineMathOk === inv.lines.length) pass('qty × rate = amount (all lines)', 'all lines', `${lineMathOk} of ${inv.lines.length} OK`);

  // Sum of lines = taxable
  const taxable = inv.taxable_value.value;
  const sum = round2(inv.lines.reduce((s, l) => s + (l.amount ?? 0), 0));
  if (taxable != null && inv.lines.length) {
    if (near(sum, taxable)) pass('Sum of lines = taxable value', inr(sum), inr(taxable));
    else fail('MATH_SUBTOTAL', 'Major', 'Sum of lines = taxable value', `Line items add up to ${inr(sum)}, but taxable value is ${inr(taxable)}.`, inr(sum), inr(taxable), 'taxable_value');
  } else if (taxable == null) fail('FIELD_MISSING', 'Major', 'Taxable value present', 'Taxable value is missing.', 'present', null, 'taxable_value');

  // Taxable × rate = tax, per component
  const comps: [string, number | null, number | null, string][] = [
    ['CGST', inv.cgst_rate.value, inv.cgst_amount.value, 'cgst_amount'],
    ['SGST', inv.sgst_rate.value, inv.sgst_amount.value, 'sgst_amount'],
    ['IGST', inv.igst_rate.value, inv.igst_amount.value, 'igst_amount'],
  ];
  for (const [label, rate, amt, field] of comps) {
    if (rate == null && amt == null) continue;
    if (taxable == null || rate == null || amt == null) {
      fail('GST_MATH', 'Major', `${label}: taxable × rate = tax`, `${label} rate or amount missing.`, 'rate and amount', `${pct(rate)} / ${inr(amt)}`, field);
      continue;
    }
    const exp = round2((taxable * rate) / 100);
    if (near(exp, amt)) pass(`${label}: taxable × rate = tax`, inr(exp), inr(amt));
    else fail('GST_MATH', 'Major', `${label}: taxable × rate = tax`, `${label} @ ${pct(rate)} on ${inr(taxable)} should be ${inr(exp)}, invoice shows ${inr(amt)}.`, inr(exp), inr(amt), field);
  }

  // Taxable + tax = total
  const tax = round2((inv.cgst_amount.value ?? 0) + (inv.sgst_amount.value ?? 0) + (inv.igst_amount.value ?? 0));
  const total = inv.total.value;
  if (taxable != null && total != null) {
    const exp = round2(taxable + tax);
    if (near(exp, total)) pass('Taxable + tax = total', inr(exp), inr(total));
    else fail('MATH_TOTAL', 'Major', 'Taxable + tax = total', `${inr(taxable)} + tax ${inr(tax)} = ${inr(exp)}, but total is ${inr(total)}.`, inr(exp), inr(total), 'total');
  }

  // GST rate = vendor's rate for that HSN
  const invRate = inv.igst_rate.value != null ? inv.igst_rate.value : (inv.cgst_rate.value ?? 0) + (inv.sgst_rate.value ?? 0);
  if (vendor && (inv.igst_rate.value != null || inv.cgst_rate.value != null || inv.sgst_rate.value != null)) {
    const seen = new Set<string>();
    for (const l of inv.lines) {
      if (!l.hsn || seen.has(l.hsn)) continue;
      seen.add(l.hsn);
      const vr = vendorRateFor(l.hsn, vendor.id, md);
      if (vr == null) { r.messages.push({ text: `No GST rate on record for HSN ${l.hsn} — rate check skipped for this item`, level: 'info' }); continue; }
      if (Math.abs(vr - invRate) < 0.001) pass(`GST rate for HSN ${l.hsn}`, pct(vr), pct(invRate));
      else fail('GST_RATE_MISMATCH', 'Major', `GST rate for HSN ${l.hsn}`, `GST charged at ${pct(invRate)} for HSN ${l.hsn}; vendor's agreed rate is ${pct(vr)}.`, pct(vr), pct(invRate), inv.igst_rate.value != null ? 'igst_rate' : 'cgst_rate');
    }
  }

  // Tax type: same state → CGST+SGST, different → IGST
  const vendorState = vendor?.state_code ?? (cleanGstin(inv.vendor_gstin.value).slice(0, 2) || null);
  const hasIgst = (inv.igst_amount.value ?? 0) > 0 || (inv.igst_rate.value ?? 0) > 0;
  const hasCs = (inv.cgst_amount.value ?? 0) > 0 || (inv.sgst_amount.value ?? 0) > 0 || (inv.cgst_rate.value ?? 0) > 0 || (inv.sgst_rate.value ?? 0) > 0;
  if (vendorState) {
    const same = vendorState === md.company.state_code;
    const expected = same ? 'CGST + SGST' : 'IGST';
    const found = hasIgst && hasCs ? 'IGST + CGST/SGST' : hasIgst ? 'IGST' : hasCs ? 'CGST + SGST' : 'no GST';
    if ((same && hasCs && !hasIgst) || (!same && hasIgst && !hasCs)) pass('Tax type matches supply', expected, found);
    else if (hasIgst || hasCs) {
      fail('GST_TAX_TYPE', 'Major', 'Tax type matches supply',
        same
          ? `Vendor and buyer are both in state ${vendorState} (intra-state) — CGST + SGST should be charged, not ${found}.`
          : `Vendor (state ${vendorState}) and buyer (state ${md.company.state_code}) are in different states — IGST should be charged, not ${found}.`,
        expected, found, hasIgst ? 'igst_amount' : 'cgst_amount');
    }
  }

  // CGST = SGST (only when either is charged)
  if (hasCs) {
    const c = inv.cgst_amount.value ?? 0;
    const s = inv.sgst_amount.value ?? 0;
    if (near(c, s) && inv.cgst_rate.value === inv.sgst_rate.value) pass('CGST = SGST', inr(c), inr(s));
    else fail('GST_CGST_SGST', 'Major', 'CGST = SGST', `CGST (${pct(inv.cgst_rate.value)}, ${inr(c)}) and SGST (${pct(inv.sgst_rate.value)}, ${inr(s)}) must be equal.`, inr(c), inr(s), 'sgst_amount');
  }

  // Key field confidence
  const key: [keyof ExtractedInvoice, string][] = [['total', 'Total'], ['invoice_number', 'Invoice number'], ['vendor_gstin', 'Vendor GSTIN'], ['po_number', 'PO number']];
  for (const [k, label] of key) {
    const f = inv[k] as { value: unknown; confidence: number };
    if (f.value == null) continue;
    if (f.confidence < CONFIG.lowConfidence) {
      fail('LOW_CONFIDENCE', 'Major', `${label} read confidence`, `${label} was read with low confidence (${Math.round(f.confidence * 100)}%) — verify this field.`, `≥ ${Math.round(CONFIG.lowConfidence * 100)}%`, `${Math.round(f.confidence * 100)}% ("${f.value}")`, k);
    } else pass(`${label} read confidence`, `≥ ${Math.round(CONFIG.lowConfidence * 100)}%`, `${Math.round(f.confidence * 100)}%`);
  }

  return r;
}
