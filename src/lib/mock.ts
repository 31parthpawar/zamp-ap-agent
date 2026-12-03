// Mock data for building the UI before the pipeline is wired up. Typed against src/types.ts.
// Values are illustrative only; real data comes from the API in milestone 3.

import type {
  AuditEntry, CheckResult, ExtractedInvoice, Field, Grn, GrnLine, InvoiceRecord, MatchLineRow,
  PoLine, PurchaseOrder, ReasonCode, StageMessage, StageName, StageState, StageStatus, Vendor,
  VendorBankAccount, VendorItem, QueueState,
} from '@/types';
import { STAGES } from '@/types';

const f = <T,>(value: T | null, confidence = 0.98): Field<T> => ({ value, confidence });
const t0 = Date.parse('2026-12-03T10:00:00+05:30');
const iso = (offsetMs: number) => new Date(t0 + offsetMs).toISOString();
const msg = (offset: number, text: string, level: StageMessage['level'] = 'info'): StageMessage => ({ at: iso(offset), text, level });

function stage(name: StageName, status: StageStatus, start: number, dur: number, messages: StageMessage[], checks: CheckResult[] = []): StageState {
  const label = STAGES.find((s) => s.name === name)!.label;
  return {
    name, label, status,
    started_at: status === 'pending' ? null : iso(start),
    ended_at: status === 'pending' || status === 'running' ? null : iso(start + dur),
    messages, checks,
  };
}

function extracted(over: Partial<ExtractedInvoice> = {}): ExtractedInvoice {
  return {
    vendor_name: f('Deccan Fasteners Pvt Ltd'),
    vendor_address: f('Plot 14, MIDC Bhosari, Pune 411026'),
    vendor_gstin: f('27AAGCD4821K1Z5'),
    vendor_bank_account: f('50200034571209'),
    vendor_ifsc: f('HDFC0000123'),
    buyer_name: f('Kaveri Home Retail Pvt Ltd'),
    buyer_gstin: f('27AAFCK9012M1Z3'),
    invoice_number: f('DF/26-27/0318'),
    invoice_date: f('2026-11-12'),
    po_number: f('PO-1001'),
    place_of_supply: f('27 - Maharashtra'),
    due_date: f('2026-12-12'),
    payment_terms: f('Net 30'),
    lines: [
      { description: 'Hex bolt M12 x 50 (zinc)', hsn: '7318', qty: 2000, unit: 'pcs', rate: 18.5, amount: 37000, confidence: 0.97 },
      { description: 'Spring washer M12', hsn: '7318', qty: 2000, unit: 'pcs', rate: 2.25, amount: 4500, confidence: 0.96 },
    ],
    taxable_value: f(41500),
    cgst_rate: f(9), cgst_amount: f(3735),
    sgst_rate: f(9), sgst_amount: f(3735),
    igst_rate: f<number>(null, 0.99), igst_amount: f<number>(null, 0.99),
    total: f(48970),
    ...over,
  };
}

const happyStages: StageState[] = [
  stage('upload', 'done', 0, 120, [msg(0, 'Received 01_happy_path.pdf (84 KB)'), msg(80, 'File hash 3f9a…c21e — not seen before', 'ok')]),
  stage('read', 'done', 200, 4200, [
    msg(200, 'Text layer found (1,912 characters) — text PDF'),
    msg(4100, 'Extracted 22 fields and 2 line items; 22 of 22 values found in PDF text', 'ok'),
    msg(4300, 'Lines sum to taxable value Rs. 41,500.00', 'ok'),
  ]),
  stage('vendor', 'done', 4500, 300, [
    msg(4500, 'GSTIN 27AAGCD4821K1Z5 valid (Maharashtra) and on record → Deccan Fasteners Pvt Ltd', 'ok'),
    msg(4700, 'Bank account ••••1209 / HDFC0000123 matches primary account on record', 'ok'),
  ], [
    { name: 'GSTIN format', passed: true, expected: '15 chars, valid state + PAN', found: '27AAGCD4821K1Z5' },
    { name: 'Vendor on record', passed: true, expected: 'Deccan Fasteners', found: 'Deccan Fasteners Pvt Ltd' },
    { name: 'Bank account', passed: true, expected: '••••1209 / HDFC0000123', found: '••••1209 / HDFC0000123' },
  ]),
  stage('validate', 'done', 4800, 200, [msg(4800, '15 checks run — all passed', 'ok'), msg(4950, 'Same state (27) → CGST 9% + SGST 9% correct', 'ok')], [
    { name: 'Buyer GSTIN = our GSTIN', passed: true, expected: '27AAFCK9012M1Z3', found: '27AAFCK9012M1Z3' },
    { name: 'Taxable + tax = total', passed: true, expected: '48,970.00', found: '48,970.00' },
  ]),
  stage('match', 'done', 5000, 400, [
    msg(5000, 'PO-1001 found (open, full order, Deccan Fasteners)', 'ok'),
    msg(5200, 'GRN-2001 accepted 2,000 of 2,000 units on both lines; 0 already billed', 'ok'),
    msg(5350, '2 of 2 lines matched on HSN + description, rates equal PO', 'ok'),
  ]),
  stage('duplicate', 'done', 5400, 200, [msg(5400, 'Checked 0 processed invoices from this vendor in the last 90 days — no duplicates', 'ok')]),
  stage('decide', 'done', 5600, 1500, [msg(5600, 'Score 100 (0 Major, 0 Minor) → Approved', 'ok')]),
];

const happyMatch: MatchLineRow[] = [
  { invoice_line: 1, description: 'Hex bolt M12 x 50 (zinc)', hsn: '7318', po_line_no: 1, ordered: 2000, received_accepted: 2000, already_billed: 0, billable_now: 2000, invoiced: 2000, invoice_rate: 18.5, po_rate: 18.5, approve_qty: 2000, result: 'Pass', severity: null },
  { invoice_line: 2, description: 'Spring washer M12', hsn: '7318', po_line_no: 2, ordered: 2000, received_accepted: 2000, already_billed: 0, billable_now: 2000, invoiced: 2000, invoice_rate: 2.25, po_rate: 2.25, approve_qty: 2000, result: 'Pass', severity: null },
];

const base = {
  file_url: null, pending_status: null, is_scan: false, corrected: null, match_table: null,
  vendor_email_draft: null, matched_po: null, approved_amount: null, held_amount: null,
  duplicate_of: null, error: null, processed_at: null, explanation: null, next_action: null,
  invoice_number_norm: null, due_date: null,
} as const;

const bankCodes: ReasonCode[] = [
  { code: 'BANK_MISMATCH', severity: 'Critical', stage: 'vendor', message: 'Bank account on invoice is not an approved account for this vendor — possible payment fraud. Payment blocked.', expected: '••••7781 / ICIC0004410', found: '••••0093 / SBIN0011245', field: 'vendor_bank_account' },
];

const pendingStages = (running: StageName | null): StageState[] =>
  STAGES.map((s, i) => {
    const idx = running ? STAGES.findIndex((x) => x.name === running) : -1;
    if (i < idx) return stage(s.name, 'done', i * 500, 400, [msg(i * 500, `${s.label} complete`, 'ok')]);
    if (i === idx) return stage(s.name, 'running', i * 500, 0, [msg(i * 500, 'Checking 2 of 3 lines against PO-1008…')]);
    return stage(s.name, 'pending', 0, 0, []);
  });

export const mockInvoices: InvoiceRecord[] = [
  {
    ...base, id: 'inv-1', file_name: '01_happy_path.pdf', file_hash: '3f9a…c21e', status: 'Approved', review_list: null,
    score: 100, vendor_id: 'V001', invoice_number: 'DF/26-27/0318', invoice_date: '2026-11-12', due_date: '2026-12-12',
    total_amount: 48970, extracted: extracted(), reason_codes: [], stages: happyStages, match_table: happyMatch,
    matched_po: 'PO-1001', approved_amount: 48970, held_amount: 0,
    explanation: 'All checks passed: the vendor and bank account are on record, the maths and GST are correct, and every line matches PO-1001 and goods received under GRN-2001. Approved for payment.',
    next_action: 'Ready for payment run.', queue_position: 1, processed_at: iso(7100), created_at: iso(0),
  },
  {
    ...base, id: 'inv-5', file_name: '05_bank_changed.pdf', file_hash: 'aa01…', status: 'Needs review', review_list: 'Critical',
    score: 100, vendor_id: 'V003', invoice_number: 'SKE-2611-07', invoice_date: '2026-11-18', due_date: '2026-12-18', total_amount: 212400,
    extracted: extracted({ vendor_name: f('Sahyadri Kitchen Equipments'), invoice_number: f('SKE-2611-07'), vendor_bank_account: f('33018870093'), vendor_ifsc: f('SBIN0011245') }),
    reason_codes: bankCodes, stages: happyStages.map((s) => (s.name === 'vendor' ? { ...s, status: 'flagged' as const } : s)), match_table: happyMatch,
    matched_po: 'PO-1005',
    explanation: 'The invoice matches PO-1005 and the goods received, but it asks for payment to a bank account that is not on record for this vendor. This is a common payment-fraud pattern, so payment is blocked until the vendor confirms.',
    next_action: 'Call the vendor contact on record to confirm bank details. Do not use contact details printed on the invoice.',
    vendor_email_draft: { kind: 'bank_verification', to_name: 'Rohit Kulkarni', to_email: 'accounts@sahyadri-kitchen.example.com', subject: 'Please confirm your payment details', body: 'Dear Rohit,\n\nWe received invoice SKE-2611-07. Before we process payment, please confirm your current bank details by replying from this address or calling us. We have not changed any details on our side.\n\nRegards,\nAccounts Payable' },
    queue_position: 5, processed_at: iso(60000), created_at: iso(50000),
  },
  {
    ...base, id: 'inv-8', file_name: '08_partial_delivery.pdf', file_hash: 'bb08…', status: 'Partially approved', review_list: null,
    score: 100, vendor_id: 'V004', invoice_number: 'NT/1187', invoice_date: '2026-11-20', due_date: '2026-12-20', total_amount: 141600,
    extracted: extracted({ vendor_name: f('Nilgiri Textiles'), invoice_number: f('NT/1187'), po_number: f('PO-1008') }),
    reason_codes: [], stages: happyStages,
    match_table: [{ invoice_line: 1, description: 'Cotton bedsheet, queen', hsn: '6304', po_line_no: 1, ordered: 100, received_accepted: 60, already_billed: 0, billable_now: 60, invoiced: 100, invoice_rate: 1200, po_rate: 1200, approve_qty: 60, result: 'Partial: 60 of 100 billable', severity: null }],
    matched_po: 'PO-1008', approved_amount: 84960, held_amount: 56640,
    explanation: 'The invoice bills 100 units but only 60 have been received and accepted. Because PO-1008 is paid per delivery, 60 units are approved and 40 are held until they arrive.',
    next_action: 'Pay Rs. 84,960.00 now; Rs. 56,640.00 held until the remaining 40 units are received.',
    vendor_email_draft: { kind: 'partial_note', to_name: 'Meena Raghavan', to_email: 'billing@nilgiri-textiles.example.com', subject: 'Invoice NT/1187 — partially approved', body: 'Dear Meena,\n\nInvoice NT/1187 has been approved for 60 units delivered; the remaining 40 will be paid on delivery.\n\nRegards,\nAccounts Payable' },
    queue_position: 8, processed_at: iso(90000), created_at: iso(80000),
  },
  {
    ...base, id: 'inv-4', file_name: '04_duplicate_scan.pdf', file_hash: 'cc04…', status: 'Rejected', review_list: null, is_scan: true,
    score: 100, vendor_id: 'V002', invoice_number: '42', invoice_date: '2026-11-10', total_amount: 59000,
    extracted: extracted({ invoice_number: f('42', 0.82) }), stages: happyStages,
    reason_codes: [{ code: 'DUPLICATE_NUMBER', severity: 'Critical', stage: 'duplicate', message: 'Same invoice number as an already processed invoice from this vendor (normalised "42").', expected: 'new invoice number', found: '42 = INV-0042 (inv-2)' }],
    duplicate_of: 'inv-2',
    explanation: 'This is a scan of invoice INV-0042, which was already processed. The number is written as "42" but is the same invoice, so it is rejected to prevent paying twice.',
    next_action: 'No action needed. Override only if the vendor confirms this is a different invoice.',
    queue_position: 4, processed_at: iso(40000), created_at: iso(30000),
  },
  {
    ...base, id: 'inv-9', file_name: '09_gst_error.pdf', file_hash: 'dd09…', status: 'Processing', review_list: null,
    score: null, vendor_id: null, invoice_number: null, invoice_date: null, total_amount: null, extracted: null,
    reason_codes: [], stages: pendingStages('match'), queue_position: 9, created_at: iso(100000),
  },
  {
    ...base, id: 'inv-10', file_name: '10_over_limit.pdf', file_hash: 'ee10…', status: 'Queued', review_list: null,
    score: null, vendor_id: null, invoice_number: null, invoice_date: null, total_amount: null, extracted: null,
    reason_codes: [], stages: pendingStages(null), queue_position: 10, created_at: iso(101000),
  },
];

export const mockQueueState: QueueState = 'running';

export const mockVendors: Vendor[] = [
  { id: 'V001', legal_name: 'Deccan Fasteners Pvt Ltd', aliases: ['Deccan Fasteners'], gstin: '27AAGCD4821K1Z5', state_code: '27', status: 'active', address: 'Plot 14, MIDC Bhosari, Pune', contact_name: 'Anil Deshpande', contact_email: 'accounts@deccan-fasteners.example.com', contact_phone: '+91 20 4000 1100', payment_terms: 'Net 30' },
  { id: 'V003', legal_name: 'Sahyadri Kitchen Equipments', aliases: [], gstin: '24AAKFS7710P1Z8', state_code: '24', status: 'active', address: 'GIDC Vatva, Ahmedabad', contact_name: 'Rohit Kulkarni', contact_email: 'accounts@sahyadri-kitchen.example.com', contact_phone: '+91 79 2600 3300', payment_terms: 'Net 45' },
  { id: 'V004', legal_name: 'Nilgiri Textiles', aliases: [], gstin: '33AAEFN5521Q1Z2', state_code: '33', status: 'deactivated', address: 'Tiruppur, Tamil Nadu', contact_name: 'Meena Raghavan', contact_email: 'billing@nilgiri-textiles.example.com', contact_phone: '+91 421 230 4400', payment_terms: 'Net 30' },
];

export const mockBankAccounts: VendorBankAccount[] = [
  { id: 1, vendor_id: 'V001', account_number: '50200034571209', ifsc: 'HDFC0000123', bank_name: 'HDFC Bank', is_primary: true },
  { id: 2, vendor_id: 'V003', account_number: '002101557781', ifsc: 'ICIC0004410', bank_name: 'ICICI Bank', is_primary: true },
];

export const mockVendorItems: VendorItem[] = [
  { id: 1, vendor_id: 'V001', hsn: '7318', description: 'Bolts, nuts, washers', gst_rate: 18 },
  { id: 2, vendor_id: 'V004', hsn: '6304', description: 'Bed linen', gst_rate: 18 },
];

export const mockPurchaseOrders: PurchaseOrder[] = [
  { po_number: 'PO-1001', vendor_id: 'V001', po_date: '2026-10-20', status: 'open', payment_mode: 'full_order', total: 41500 },
  { po_number: 'PO-1008', vendor_id: 'V004', po_date: '2026-10-28', status: 'open', payment_mode: 'per_delivery', total: 120000 },
];

export const mockPoLines: PoLine[] = [
  { po_number: 'PO-1001', line_no: 1, hsn: '7318', description: 'Hex bolt M12 x 50 (zinc)', qty_ordered: 2000, unit: 'pcs', rate: 18.5, qty_billed: 2000 },
  { po_number: 'PO-1001', line_no: 2, hsn: '7318', description: 'Spring washer M12', qty_ordered: 2000, unit: 'pcs', rate: 2.25, qty_billed: 2000 },
  { po_number: 'PO-1008', line_no: 1, hsn: '6304', description: 'Cotton bedsheet, queen', qty_ordered: 100, unit: 'pcs', rate: 1200, qty_billed: 60 },
];

export const mockGrns: Grn[] = [
  { grn_number: 'GRN-2001', po_number: 'PO-1001', received_date: '2026-11-08' },
  { grn_number: 'GRN-2008', po_number: 'PO-1008', received_date: '2026-11-17' },
];

export const mockGrnLines: GrnLine[] = [
  { grn_number: 'GRN-2001', po_line_no: 1, qty_received: 2000, qty_accepted: 2000 },
  { grn_number: 'GRN-2001', po_line_no: 2, qty_received: 2000, qty_accepted: 2000 },
  { grn_number: 'GRN-2008', po_line_no: 1, qty_received: 62, qty_accepted: 60 },
];

export const mockAudit: AuditEntry[] = [
  { id: 1, invoice_id: 'inv-5', vendor_id: null, action: 'field_edit', field: 'vendor_ifsc', old_value: 'SBIN0O11245', new_value: 'SBIN0011245', reason: null, created_at: iso(70000) },
  { id: 2, invoice_id: 'inv-4', vendor_id: null, action: 'reject', field: null, old_value: null, new_value: null, reason: 'Duplicate of INV-0042', created_at: iso(72000) },
];
