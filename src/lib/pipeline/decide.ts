// Stage 7 — Score and decide. The status is pure code (decideStatus); AI only writes the
// explanation and the vendor email afterwards and can never change the decision.
import 'server-only';
import { CONFIG } from '@/config';
import type { Company, ExtractedInvoice, InvoiceStatus, ReasonCode, ReviewList, Vendor, VendorEmail } from '@/types';
import { cachedText } from './gemini';
import { inr, qty, round2 } from './fmt';
import type { StopKind } from './vendor';
import type { MatchResult } from './match';

export interface StatusDecision {
  status: InvoiceStatus;
  review_list: ReviewList | null;
  pending_status: InvoiceStatus | null;
  score: number;
  approved_amount: number | null;
  held_amount: number | null;
  rule: string; // which rule fired, for the live message
}

export function computeScore(reasons: ReasonCode[]): { score: number; majors: number; minors: number } {
  const majors = reasons.filter((r) => r.severity === 'Major').length;
  const minors = reasons.filter((r) => r.severity === 'Minor').length;
  const score = Math.max(0, CONFIG.score.start - CONFIG.score.majorPenalty * majors - CONFIG.score.minorPenalty * minors);
  return { score, majors, minors };
}

const DUP_CODES = new Set(['DUPLICATE_FILE', 'DUPLICATE_NUMBER']);

/** Status rules from the spec, first rule that applies wins. */
export function decideStatus(
  reasons: ReasonCode[],
  stop: StopKind | null,
  match: Pick<MatchResult, 'partial' | 'approvedTaxable'> | null,
  inv: ExtractedInvoice,
): StatusDecision {
  const { score } = computeScore(reasons);
  const total = inv.total.value ?? 0;
  const base = { score, pending_status: null, approved_amount: null, held_amount: null };

  if (stop === 'impersonation') return { ...base, status: 'Needs review', review_list: 'Critical', rule: 'Stopped at vendor check: possible impersonation' };
  if (stop) return { ...base, status: 'Rejected', review_list: null, rule: stop === 'deactivated' ? 'Stopped: vendor deactivated' : 'Stopped: vendor not on record' };
  if (reasons.some((r) => DUP_CODES.has(r.code))) return { ...base, status: 'Rejected', review_list: null, rule: 'Duplicate invoice' };
  if (reasons.some((r) => r.severity === 'Critical')) return { ...base, status: 'Needs review', review_list: 'Critical', rule: 'Critical issue' };
  if (reasons.some((r) => r.severity === 'Major')) return { ...base, status: 'Needs review', review_list: 'Major', rule: 'Major issue' };
  if (score < CONFIG.score.noteMin) return { ...base, status: 'Needs review', review_list: 'Low score', rule: `Score below ${CONFIG.score.noteMin}` };

  let status: InvoiceStatus;
  let approved = total;
  let held = 0;
  let rule: string;
  if (match?.partial) {
    status = 'Partially approved';
    const taxable = inv.taxable_value.value ?? 0;
    approved = taxable > 0 ? round2((total * (match.approvedTaxable ?? 0)) / taxable) : 0;
    held = round2(total - approved);
    rule = 'Partial delivery on a per-delivery PO';
  } else if (score >= CONFIG.score.approveMin) {
    status = 'Approved'; rule = `Score ${score} ≥ ${CONFIG.score.approveMin}`;
  } else {
    status = 'Approved with note'; rule = `Score ${score} between ${CONFIG.score.noteMin} and ${CONFIG.score.approveMin - 1}`;
  }
  if (approved > CONFIG.approvalLimit) {
    return { score, status: 'Awaiting manager approval', review_list: null, pending_status: status, approved_amount: approved, held_amount: held, rule: `${inr(approved)} is above the ${inr(CONFIG.approvalLimit)} approval limit` };
  }
  return { score, status, review_list: null, pending_status: null, approved_amount: approved, held_amount: held, rule };
}

// ---------- Next action (code) ----------

const ACTION_BY_CODE: [string, string][] = [
  ['LOW_CONFIDENCE', 'Check the highlighted fields against the PDF, correct any misreads and re-run checks.'],
  ['PO_MISSING', 'Send the drafted email asking the vendor for the PO number; then enter it and re-run checks.'],
  ['PO_NOT_FOUND', 'Confirm the PO number with procurement or the vendor; correct it and re-run checks.'],
  ['PO_VENDOR_MISMATCH', 'The PO belongs to another vendor — confirm the PO number with the vendor.'],
  ['PO_CLOSED', 'The PO is closed or cancelled — check with procurement before paying.'],
  ['PO_FULLY_BILLED', 'The PO is already fully billed — likely a duplicate or over-billing; check with procurement.'],
  ['NO_GRN', 'No goods receipt yet — confirm delivery with the warehouse before paying.'],
  ['QTY_OVER_ORDER', 'Invoice bills more than ordered — ask the vendor for a corrected invoice.'],
  ['LINE_NOT_ON_PO', 'Invoice has a charge that is not on the PO — reject that line or get procurement approval.'],
  ['RATE_HIGHER', 'Rate is above the PO rate — send the drafted email asking for a corrected invoice.'],
  ['RATE_LOWER', 'Rate is below the PO rate — confirm with the vendor so they do not re-bill the difference.'],
  ['GST_TAX_TYPE', 'Wrong tax type — send the drafted email asking for a corrected invoice.'],
  ['GST_RATE_MISMATCH', 'Wrong GST rate — send the drafted email asking for a corrected invoice.'],
  ['GST_MATH', 'GST amounts do not add up — send the drafted email asking for a corrected invoice.'],
  ['GST_CGST_SGST', 'CGST and SGST differ — send the drafted email asking for a corrected invoice.'],
  ['MATH_LINE', 'Line maths are wrong — check for a misread first, then ask the vendor for a corrected invoice.'],
  ['MATH_SUBTOTAL', 'Line items do not add up to the taxable value — check for a misread, then ask the vendor.'],
  ['MATH_TOTAL', 'Total does not add up — check for a misread, then ask the vendor.'],
  ['BUYER_GSTIN_MISMATCH', 'Invoice is billed to the wrong GSTIN — send the drafted email asking for a corrected invoice.'],
  ['FIELD_MISSING', 'Required details are missing — enter them from the PDF if visible, else ask the vendor.'],
  ['GSTIN_MISSING', 'Vendor GSTIN missing — ask the vendor for a corrected invoice.'],
  ['GSTIN_INVALID', 'Vendor GSTIN looks invalid — check for a misread, then ask the vendor.'],
  ['VENDOR_NAME_MISMATCH', 'GSTIN belongs to a different vendor name — confirm with the vendor on record before paying.'],
  ['POSSIBLE_DUPLICATE', 'Compare with the earlier invoice side by side; reject if it is the same, otherwise approve.'],
  ['POSSIBLE_DUPLICATE_MISREAD', 'Compare with the earlier invoice side by side; reject if it is the same, otherwise approve.'],
  ['DATE_FUTURE', 'Invoice is dated in the future — check for a misread, then ask the vendor.'],
];

export function nextAction(d: StatusDecision, reasons: ReasonCode[], stop: StopKind | null, vendor: Vendor | null, similarTo: string | null, match: MatchResult | null, dueDate: string | null): string {
  const has = (c: string) => reasons.some((r) => r.code === c);
  const contact = vendor ? `${vendor.contact_name ?? 'the vendor contact'} (${vendor.contact_email ?? 'on record'})` : 'the vendor contact on record';
  if (stop === 'impersonation') return `Do not pay. Call ${similarTo ?? 'the real vendor'} on the phone number on record to check whether they sent this invoice. Do not use any contact details printed on the invoice.`;
  if (stop === 'unknown_vendor') return 'Vendor is not on record. Start vendor onboarding (verify GSTIN, bank account and contacts) before this invoice can be processed.';
  if (stop === 'deactivated') return 'Vendor is deactivated. Check with procurement; do not pay unless the vendor is reactivated.';
  if (has('DUPLICATE_FILE') || has('DUPLICATE_NUMBER')) return 'No payment — this invoice was already processed. Override only if the vendor confirms it is a separate invoice.';
  if (has('BANK_MISMATCH')) return `Payment blocked. Send the verification email to ${contact} (contact on record only) and confirm by phone. Any bank change needs manager approval on the Vendors page.`;
  if (d.status === 'Awaiting manager approval') return `Above the ${inr(CONFIG.approvalLimit)} approval limit — manager sign-off required before payment of ${inr(d.approved_amount)}.`;
  if (d.status === 'Needs review') {
    for (const [code, action] of ACTION_BY_CODE) if (has(code)) return action;
    return 'Review the notes; approve if acceptable, otherwise ask the vendor for a corrected invoice.';
  }
  if (d.status === 'Partially approved') {
    const heldQty = match?.rows.reduce((s, r) => s + Math.max(0, (r.invoiced ?? 0) - r.approve_qty), 0) ?? 0;
    return `Pay ${inr(d.approved_amount)} now; ${inr(d.held_amount)} (${qty(heldQty)} units) is held until the rest is delivered on ${match?.po?.po_number ?? 'the PO'}.`;
  }
  if (has('BANK_MISSING')) return `Ready for payment${dueDate ? ` by ${dueDate}` : ''} — pay to the primary bank account on record.`;
  return `Ready for payment run${dueDate ? ` (due ${dueDate})` : ''}.`;
}

// ---------- Vendor email (AI-drafted where allowed) ----------

const EMAIL_CODES = new Set([
  'PO_MISSING', 'FIELD_MISSING', 'GSTIN_MISSING', 'GSTIN_INVALID', 'BUYER_GSTIN_MISMATCH', 'DATE_FUTURE',
  'MATH_LINE', 'MATH_SUBTOTAL', 'MATH_TOTAL', 'GST_MATH', 'GST_RATE_MISMATCH', 'GST_TAX_TYPE', 'GST_CGST_SGST',
  'RATE_HIGHER', 'RATE_LOWER', 'QTY_OVER_ORDER', 'LINE_NOT_ON_PO',
]);

export async function vendorEmail(
  d: StatusDecision, reasons: ReasonCode[], stop: StopKind | null, vendor: Vendor | null, inv: ExtractedInvoice, company: Company, match: MatchResult | null,
): Promise<VendorEmail | null> {
  // Never for impersonation / unknown vendor / duplicates / approval limit (internal matters)
  if (!vendor || stop || reasons.some((r) => DUP_CODES.has(r.code))) return null;
  const to = { to_name: vendor.contact_name, to_email: vendor.contact_email };
  const invNo = inv.invoice_number.value ?? '(no number)';
  const greeting = `Dear ${vendor.contact_name ?? 'Sir/Madam'},`;
  const sign = `Regards,\nAccounts Payable\n${company.legal_name}`;

  // Bank mismatch → verification email, code-written so it never repeats the new account number
  if (reasons.some((r) => r.code === 'BANK_MISMATCH')) {
    return {
      kind: 'bank_verification', ...to,
      subject: `Please confirm your payment details — invoice ${invNo}`,
      body: `${greeting}\n\nWe have received your invoice ${invNo} dated ${inv.invoice_date.value ?? '—'} for ${inr(inv.total.value)}. The bank details on this invoice are different from the details we hold for ${vendor.legal_name}.\n\nBefore we make any payment, please confirm your current bank account details by replying to this email from your registered address, and expect a call from our team on your registered phone number. If you have not changed your bank account, please let us know immediately.\n\nWe will not update payment details based on an invoice alone.\n\n${sign}`,
    };
  }

  const issues = reasons.filter((r) => EMAIL_CODES.has(r.code) && r.severity !== 'Minor');
  if (issues.length && d.status === 'Needs review') {
    const onlyPo = issues.every((r) => r.code === 'PO_MISSING');
    const subject = onlyPo ? `PO number needed for invoice ${invNo}` : `Correction needed — invoice ${invNo}`;
    const facts = issues.map((r) => `- ${r.message}${r.expected || r.found ? ` (expected: ${r.expected ?? '—'}; found: ${r.found ?? '—'})` : ''}`).join('\n');
    const fallback = `${greeting}\n\nThank you for invoice ${invNo} dated ${inv.invoice_date.value ?? '—'} for ${inr(inv.total.value)}. We are unable to process it yet because of the following:\n\n${facts}\n\n${onlyPo ? 'Please reply with the purchase order number this invoice relates to.' : 'Please send a corrected invoice (with a credit note against the original if it has already been filed).'}\n\n${sign}`;
    const prompt = `Write the body of a short, polite, professional email from the accounts payable team of ${company.legal_name} to a vendor contact, ${vendor.contact_name ?? 'the vendor'} at ${vendor.legal_name}, about invoice ${invNo} dated ${inv.invoice_date.value ?? 'unknown'} for ${inr(inv.total.value)}.
The invoice cannot be processed because of these issues (state each one clearly with the expected and found values):
${facts}
${onlyPo ? 'Ask them to reply with the purchase order number.' : 'Ask them to send a corrected invoice.'}
Start with "${greeting}" and end with:
${sign}
Plain text only, no markdown, no subject line, under 160 words. Do not invent any facts, numbers or deadlines.`;
    const body = await cachedText('email', { prompt }, prompt, fallback);
    return { kind: 'request', ...to, subject, body };
  }

  // Partial approval note (fixed wording from the spec)
  if (d.status === 'Partially approved') {
    const approvedQty = match?.rows.reduce((s, r) => s + r.approve_qty, 0) ?? 0;
    const heldQty = match?.rows.reduce((s, r) => s + Math.max(0, (r.invoiced ?? 0) - r.approve_qty), 0) ?? 0;
    return {
      kind: 'partial_note', ...to,
      subject: `Invoice ${invNo} — approved for delivered quantity`,
      body: `${greeting}\n\nInvoice ${invNo} against ${match?.po?.po_number ?? 'your PO'} has been approved for ${qty(approvedQty)} units delivered (${inr(d.approved_amount)}); the remaining ${qty(heldQty)} units (${inr(d.held_amount)}) will be paid on delivery.\n\n${sign}`,
    };
  }
  return null;
}

// ---------- Explanation (AI, cached; fallback is code-written) ----------

export async function explain(d: StatusDecision, reasons: ReasonCode[], inv: ExtractedInvoice, vendorName: string | null): Promise<string> {
  const lines = reasons.map((r) => `- [${r.severity}] ${r.message}`).join('\n') || '- No issues: every check passed.';
  const amounts = d.status === 'Partially approved' || d.pending_status === 'Partially approved' ? ` Approved ${inr(d.approved_amount)}, held ${inr(d.held_amount)}.` : '';
  const fallback = reasons.length
    ? `Decision: ${d.status}${d.review_list ? ` (${d.review_list})` : ''}, score ${d.score}. ${reasons.slice(0, 3).map((r) => r.message).join(' ')}${amounts}`
    : `All checks passed for invoice ${inv.invoice_number.value ?? ''} from ${vendorName ?? 'the vendor'}: vendor and bank on record, maths and GST correct, and quantities match the PO and goods received. Decision: ${d.status}.${amounts}`;
  const prompt = `You explain an accounts-payable decision to a finance clerk. The decision was made by deterministic rules and is final — do not question, soften or change it, and do not add facts.
Invoice ${inv.invoice_number.value ?? '(no number)'} from ${vendorName ?? inv.vendor_name.value ?? 'unknown vendor'}, total ${inr(inv.total.value)}.
Decision: ${d.status}${d.review_list ? ` — review list: ${d.review_list}` : ''}${d.pending_status ? ` (will become ${d.pending_status} after manager approval)` : ''}. Score ${d.score}/100. Rule applied: ${d.rule}.${amounts}
Findings:
${lines}
Write 2–3 plain-English sentences: what was found and why this decision follows. No markdown, no bullet points, no greeting.`;
  return cachedText('explain', { prompt }, prompt, fallback);
}
