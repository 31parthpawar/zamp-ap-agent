// Mock data for developing the UI without the backend (NEXT_PUBLIC_USE_MOCK=1).
// Mirrors supabase/seed.sql + samples/EXPECTED.md so the mock demo looks like the real one.
// Stage messages here are hand-built from the same values the real pipeline would print.

import type {
  AuditEntry, CheckResult, Company, ExtractedInvoice, ExtractedLine, Field, Grn, GrnLine, InvoiceRecord,
  InvoiceStatus, MatchLineRow, PoLine, PurchaseOrder, QueueState, ReasonCode, ReviewList, StageMessage,
  StageName, StageState, StageStatus, Vendor, VendorBankAccount, VendorEmail, VendorItem,
} from '@/types';
import { STAGES } from '@/types';
import { CONFIG } from '@/config';
import { inr, maskAccount, num } from '@/lib/format';

// ---------- Master data (same as seed) ----------

export const mockCompany: Company = {
  legal_name: 'Meridale Engineering Works Pvt. Ltd.',
  gstin: '27AAKCM4821H1Z3',
  state_code: '27',
  address: 'Plot C-17, MIDC Chakan, Pune 410501',
};

export const mockVendors: Vendor[] = [
  { id: 'V001', legal_name: 'Kaveri Corrugated Packaging Solutions Pvt. Ltd.', aliases: [], gstin: '29AAGCK7315M1ZP', state_code: '29', status: 'active', address: 'Peenya Industrial Area, Bengaluru 560058', contact_name: 'Ramya Hegde', contact_email: 'ramya.hegde@example.com', contact_phone: '+91 80 4110 2290', payment_terms: 'Net 30' },
  { id: 'V002', legal_name: 'Bhavani Alloy Castings Pvt. Ltd.', aliases: [], gstin: '24AADCB5520Q1Z8', state_code: '24', status: 'active', address: 'GIDC Naroda, Ahmedabad 382330', contact_name: 'Nirav Desai', contact_email: 'nirav.desai@example.com', contact_phone: '+91 79 2282 4410', payment_terms: 'Net 45' },
  { id: 'V003', legal_name: 'Nilgiri Electro Controls LLP', aliases: [], gstin: '33AAPFN6634D1ZK', state_code: '33', status: 'active', address: 'SIDCO Industrial Estate, Coimbatore 641021', contact_name: 'Karthik Subramanian', contact_email: 'karthik.s@example.com', contact_phone: '+91 422 267 1180', payment_terms: 'Net 30' },
  { id: 'V004', legal_name: 'Purandar Fasteners Pvt. Ltd.', aliases: [], gstin: '27AACCP9081R1Z4', state_code: '27', status: 'active', address: 'Bhosari MIDC, Pune 411026', contact_name: 'Snehal Kulkarni', contact_email: 'snehal.kulkarni@example.com', contact_phone: '+91 20 2712 6630', payment_terms: 'Net 30' },
  { id: 'V005', legal_name: 'Raisina Safetywear Pvt. Ltd.', aliases: [], gstin: '07AAHCR2247L1ZX', state_code: '07', status: 'active', address: 'Okhla Industrial Area Phase II, New Delhi 110020', contact_name: 'Aditi Malhotra', contact_email: 'aditi.malhotra@example.com', contact_phone: '+91 11 4105 7720', payment_terms: 'Net 30' },
];

export const mockBankAccounts: VendorBankAccount[] = [
  { id: 1, vendor_id: 'V001', account_number: '50200048317265', ifsc: 'HDFC0001882', bank_name: 'HDFC Bank', is_primary: true },
  { id: 2, vendor_id: 'V002', account_number: '004105012947', ifsc: 'ICIC0000041', bank_name: 'ICICI Bank', is_primary: true },
  { id: 3, vendor_id: 'V003', account_number: '38716204592', ifsc: 'SBIN0007163', bank_name: 'State Bank of India', is_primary: true },
  { id: 4, vendor_id: 'V004', account_number: '921020038164572', ifsc: 'UTIB0001594', bank_name: 'Axis Bank', is_primary: true },
  { id: 5, vendor_id: 'V005', account_number: '0943002100075512', ifsc: 'PUNB0094300', bank_name: 'Punjab National Bank', is_primary: true },
];

export const mockVendorItems: VendorItem[] = [
  { id: 1, vendor_id: 'V001', hsn: '48191010', description: '5-ply corrugated carton 600x400x400 mm', gst_rate: 5 },
  { id: 2, vendor_id: 'V001', hsn: '48089000', description: 'Corrugated partition insert set (12 cell)', gst_rate: 5 },
  { id: 3, vendor_id: 'V001', hsn: '48239090', description: 'Paper edge protector 50x50x1000 mm', gst_rate: 5 },
  { id: 4, vendor_id: 'V002', hsn: '73259999', description: 'SG iron pump housing casting, drg. MEW-PH-220', gst_rate: 18 },
  { id: 5, vendor_id: 'V003', hsn: '85371000', description: 'DOL starter panel 7.5 kW, IP54', gst_rate: 18 },
  { id: 6, vendor_id: 'V003', hsn: '85365090', description: 'Push-button switch 22 mm, 1NO+1NC', gst_rate: 18 },
  { id: 7, vendor_id: 'V004', hsn: '73181500', description: 'Hex bolt M16x80 Gr 10.9 (box of 100)', gst_rate: 18 },
  { id: 8, vendor_id: 'V004', hsn: '73181600', description: 'Hex nut M16 Gr 10 (box of 200)', gst_rate: 18 },
  { id: 9, vendor_id: 'V004', hsn: '73182200', description: 'Plain washer M16 (box of 500)', gst_rate: 18 },
  { id: 10, vendor_id: 'V005', hsn: '65061090', description: 'Safety helmet HDPE, ratchet type', gst_rate: 18 },
  { id: 11, vendor_id: 'V005', hsn: '61161000', description: 'Cut-resistant gloves, level 5', gst_rate: 18 },
  { id: 12, vendor_id: 'V005', hsn: '62113390', description: 'Flame-retardant coverall, navy', gst_rate: 18 },
  { id: 13, vendor_id: 'V005', hsn: '64034000', description: 'Safety shoe S3, steel toe', gst_rate: 18 },
];

export const mockPurchaseOrders: PurchaseOrder[] = [
  { po_number: 'PO-1001', vendor_id: 'V001', po_date: '2026-10-14', status: 'open', payment_mode: 'full_order', total: 105840 },
  { po_number: 'PO-1002', vendor_id: 'V002', po_date: '2026-10-20', status: 'open', payment_mode: 'full_order', total: 148000 },
  { po_number: 'PO-1005', vendor_id: 'V003', po_date: '2026-10-16', status: 'open', payment_mode: 'full_order', total: 129000 },
  { po_number: 'PO-1007', vendor_id: 'V005', po_date: '2026-10-18', status: 'open', payment_mode: 'full_order', total: 96350 },
  { po_number: 'PO-1008', vendor_id: 'V004', po_date: '2026-10-29', status: 'open', payment_mode: 'per_delivery', total: 245000 },
  { po_number: 'PO-1009', vendor_id: 'V004', po_date: '2026-10-30', status: 'open', payment_mode: 'full_order', total: 78750 },
  { po_number: 'PO-1010', vendor_id: 'V005', po_date: '2026-11-04', status: 'open', payment_mode: 'full_order', total: 635593.22 },
];

export const mockPoLines: PoLine[] = [
  { po_number: 'PO-1001', line_no: 1, hsn: '48191010', description: '5-ply corrugated carton 600x400x400 mm', qty_ordered: 1200, unit: 'Nos', rate: 64.5, qty_billed: 1200 },
  { po_number: 'PO-1001', line_no: 2, hsn: '48089000', description: 'Corrugated partition insert set (12 cell)', qty_ordered: 800, unit: 'Nos', rate: 18.75, qty_billed: 800 },
  { po_number: 'PO-1001', line_no: 3, hsn: '48239090', description: 'Paper edge protector 50x50x1000 mm', qty_ordered: 600, unit: 'Nos', rate: 22.4, qty_billed: 600 },
  { po_number: 'PO-1002', line_no: 1, hsn: '73259999', description: 'SG iron pump housing casting, drg. MEW-PH-220', qty_ordered: 100, unit: 'Nos', rate: 1480, qty_billed: 50 },
  { po_number: 'PO-1005', line_no: 1, hsn: '85371000', description: 'DOL starter panel 7.5 kW, IP54', qty_ordered: 6, unit: 'Nos', rate: 18600, qty_billed: 0 },
  { po_number: 'PO-1005', line_no: 2, hsn: '85365090', description: 'Push-button switch 22 mm, 1NO+1NC', qty_ordered: 120, unit: 'Nos', rate: 145, qty_billed: 0 },
  { po_number: 'PO-1007', line_no: 1, hsn: '65061090', description: 'Safety helmet HDPE, ratchet type', qty_ordered: 150, unit: 'Nos', rate: 385, qty_billed: 0 },
  { po_number: 'PO-1007', line_no: 2, hsn: '61161000', description: 'Cut-resistant gloves, level 5', qty_ordered: 400, unit: 'Pairs', rate: 96.5, qty_billed: 0 },
  { po_number: 'PO-1008', line_no: 1, hsn: '73181500', description: 'Hex bolt M16x80 Gr 10.9 (box of 100)', qty_ordered: 100, unit: 'Box', rate: 2450, qty_billed: 60 },
  { po_number: 'PO-1009', line_no: 1, hsn: '73181600', description: 'Hex nut M16 Gr 10 (box of 200)', qty_ordered: 40, unit: 'Box', rate: 1320, qty_billed: 0 },
  { po_number: 'PO-1009', line_no: 2, hsn: '73182200', description: 'Plain washer M16 (box of 500)', qty_ordered: 30, unit: 'Box', rate: 865, qty_billed: 0 },
  { po_number: 'PO-1010', line_no: 1, hsn: '62113390', description: 'Flame-retardant coverall, navy', qty_ordered: 180, unit: 'Nos', rate: 1870, qty_billed: 0 },
  { po_number: 'PO-1010', line_no: 2, hsn: '65061090', description: 'Safety helmet HDPE, ratchet type', qty_ordered: 300, unit: 'Nos', rate: 365, qty_billed: 0 },
  { po_number: 'PO-1010', line_no: 3, hsn: '64034000', description: 'Safety shoe S3, steel toe', qty_ordered: 119, unit: 'Pairs', rate: 1592.38, qty_billed: 0 },
];

export const mockGrns: Grn[] = [
  { grn_number: 'GRN-3001', po_number: 'PO-1001', received_date: '2026-10-28' },
  { grn_number: 'GRN-3002', po_number: 'PO-1002', received_date: '2026-11-03' },
  { grn_number: 'GRN-3003', po_number: 'PO-1002', received_date: '2026-11-13' },
  { grn_number: 'GRN-3004', po_number: 'PO-1005', received_date: '2026-10-30' },
  { grn_number: 'GRN-3005', po_number: 'PO-1007', received_date: '2026-10-31' },
  { grn_number: 'GRN-3006', po_number: 'PO-1008', received_date: '2026-11-14' },
  { grn_number: 'GRN-3007', po_number: 'PO-1009', received_date: '2026-11-12' },
  { grn_number: 'GRN-3008', po_number: 'PO-1010', received_date: '2026-11-17' },
];

export const mockGrnLines: GrnLine[] = [
  { grn_number: 'GRN-3001', po_line_no: 1, qty_received: 1200, qty_accepted: 1200 },
  { grn_number: 'GRN-3001', po_line_no: 2, qty_received: 800, qty_accepted: 800 },
  { grn_number: 'GRN-3001', po_line_no: 3, qty_received: 600, qty_accepted: 600 },
  { grn_number: 'GRN-3002', po_line_no: 1, qty_received: 50, qty_accepted: 50 },
  { grn_number: 'GRN-3003', po_line_no: 1, qty_received: 50, qty_accepted: 50 },
  { grn_number: 'GRN-3004', po_line_no: 1, qty_received: 6, qty_accepted: 6 },
  { grn_number: 'GRN-3004', po_line_no: 2, qty_received: 120, qty_accepted: 120 },
  { grn_number: 'GRN-3005', po_line_no: 1, qty_received: 150, qty_accepted: 150 },
  { grn_number: 'GRN-3005', po_line_no: 2, qty_received: 400, qty_accepted: 400 },
  { grn_number: 'GRN-3006', po_line_no: 1, qty_received: 62, qty_accepted: 60 },
  { grn_number: 'GRN-3007', po_line_no: 1, qty_received: 40, qty_accepted: 40 },
  { grn_number: 'GRN-3007', po_line_no: 2, qty_received: 30, qty_accepted: 30 },
  { grn_number: 'GRN-3008', po_line_no: 1, qty_received: 180, qty_accepted: 180 },
  { grn_number: 'GRN-3008', po_line_no: 2, qty_received: 300, qty_accepted: 300 },
  { grn_number: 'GRN-3008', po_line_no: 3, qty_received: 119, qty_accepted: 119 },
];

// ---------- Sample specs → full InvoiceRecords ----------

type LineSpec = [hsn: string, description: string, qty: number, unit: string, rate: number];

interface SampleSpec {
  file: string;
  vendor_id: string | null;
  vendor_name: string;
  gstin: string;
  address: string;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  terms: string;
  po: string | null;
  scan: boolean;
  lines: LineSpec[];
  tax: 'igst' | 'cgst_sgst';
  gst_rate: number;
  bank: [account: string, ifsc: string];
  codes: ReasonCode[];
  stop_after?: StageName; // later stages are skipped (impersonation)
  status: InvoiceStatus;
  review_list?: ReviewList | null;
  pending_status?: InvoiceStatus | null;
  billed_before?: number[]; // per invoice line, for the match table
  dup_message?: string;
  duplicate_of?: string | null;
  low_conf?: Partial<Record<keyof ExtractedInvoice, number>>;
  explanation: string;
  next_action: string;
  email?: VendorEmail | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

const specs: SampleSpec[] = [
  {
    file: '01_happy_path.pdf', vendor_id: 'V001', vendor_name: 'Kaveri Corrugated Packaging Solutions Pvt. Ltd.', gstin: '29AAGCK7315M1ZP',
    address: 'Peenya Industrial Area, Bengaluru 560058', invoice_number: 'KCP/26-27/0318', invoice_date: '2026-11-04', due_date: '2026-12-04', terms: 'Net 30',
    po: 'PO-1001', scan: false, tax: 'igst', gst_rate: 5, bank: ['50200048317265', 'HDFC0001882'],
    lines: [
      ['48191010', '5-ply corrugated carton 600x400x400 mm', 1200, 'Nos', 64.5],
      ['48089000', 'Corrugated partition insert set (12 cell)', 800, 'Nos', 18.75],
      ['48239090', 'Paper edge protector 50x50x1000 mm', 600, 'Nos', 22.4],
    ],
    codes: [], status: 'Approved',
    explanation: 'Every check passed: the vendor and its bank account are on record, the GST and arithmetic are correct, and all three lines match PO-1001 and the goods accepted under GRN-3001. The invoice is approved for payment.',
    next_action: 'Ready for the next payment run. PO-1001 ledger updated.',
  },
  {
    file: '02_split_part1.pdf', vendor_id: 'V002', vendor_name: 'Bhavani Alloy Castings Pvt. Ltd.', gstin: '24AADCB5520Q1Z8',
    address: 'GIDC Naroda, Ahmedabad 382330', invoice_number: 'INV-0042', invoice_date: '2026-11-05', due_date: '2026-12-20', terms: 'Net 45',
    po: 'PO-1002', scan: false, tax: 'igst', gst_rate: 18, bank: ['004105012947', 'ICIC0000041'],
    lines: [['73259999', 'SG iron pump housing casting, drg. MEW-PH-220', 50, 'Nos', 1480]],
    codes: [], status: 'Approved',
    explanation: 'The invoice bills 50 of the 100 castings on PO-1002, and 100 have been received and accepted with none billed yet. All vendor, GST and arithmetic checks passed, so it is approved.',
    next_action: 'Ready for the next payment run. PO-1002 line 1 billed 0 → 50.',
  },
  {
    file: '03_split_part2.pdf', vendor_id: 'V002', vendor_name: 'Bhavani Alloy Castings Pvt. Ltd.', gstin: '24AADCB5520Q1Z8',
    address: 'GIDC Naroda, Ahmedabad 382330', invoice_number: 'INV-0057', invoice_date: '2026-11-15', due_date: '2026-12-30', terms: 'Net 45',
    po: 'PO-1002', scan: false, tax: 'igst', gst_rate: 18, bank: ['004105012947', 'ICIC0000041'], billed_before: [50],
    lines: [['73259999', 'SG iron pump housing casting, drg. MEW-PH-220', 50, 'Nos', 1480]],
    codes: [], status: 'Approved',
    dup_message: 'INV-0057 vs INV-0042: same PO, item and qty, 10 days apart — unbilled accepted qty 50 covers it (GRN-3003). Legitimate split invoice.',
    explanation: 'This looks like INV-0042 (same PO, item and quantity), but it has a different number and the second delivery under GRN-3003 covers it, so it is a legitimate split invoice. All other checks passed.',
    next_action: 'Ready for the next payment run. PO-1002 line 1 billed 50 → 100 (fully billed).',
  },
  {
    file: '04_duplicate_scan.pdf', vendor_id: 'V002', vendor_name: 'Bhavani Alloy Castings Pvt. Ltd.', gstin: '24AADCB5520Q1Z8',
    address: 'GIDC Naroda, Ahmedabad 382330', invoice_number: '42', invoice_date: '2026-11-05', due_date: '2026-12-20', terms: 'Net 45',
    po: 'PO-1002', scan: true, tax: 'igst', gst_rate: 18, bank: ['004105012947', 'ICIC0000041'],
    lines: [['73259999', 'SG iron pump housing casting, drg. MEW-PH-220', 50, 'Nos', 1480]],
    codes: [{ code: 'DUPLICATE_INVOICE_NUMBER', severity: 'Critical', stage: 'duplicate', message: 'Invoice number "42" normalises to the same number as INV-0042, already processed for this vendor.', expected: 'A new invoice number', found: '42 = INV-0042 (02_split_part1.pdf)', field: 'invoice_number' }],
    status: 'Rejected', duplicate_of: 'mock-02', low_conf: { invoice_number: 0.78 },
    dup_message: 'Invoice number "42" → normalised "42" = INV-0042 (02_split_part1.pdf, Approved) — duplicate',
    explanation: 'This is a scanned copy of invoice INV-0042, which has already been processed and approved; the number is written as "42" but normalises to the same value. It is rejected so the same invoice is not paid twice.',
    next_action: 'No action needed. Override only if the vendor confirms in writing that this is a different invoice.',
  },
  {
    file: '05_bank_changed.pdf', vendor_id: 'V003', vendor_name: 'Nilgiri Electro Controls LLP', gstin: '33AAPFN6634D1ZK',
    address: 'SIDCO Industrial Estate, Coimbatore 641021', invoice_number: 'NEC/1187/26-27', invoice_date: '2026-11-10', due_date: '2026-12-10', terms: 'Net 30',
    po: 'PO-1005', scan: false, tax: 'igst', gst_rate: 18, bank: ['9813470026', 'KKBK0008341'],
    lines: [
      ['85371000', 'DOL starter panel 7.5 kW, IP54', 6, 'Nos', 18600],
      ['85365090', 'Push-button switch 22 mm, 1NO+1NC', 120, 'Nos', 145],
    ],
    codes: [{ code: 'BANK_MISMATCH', severity: 'Critical', stage: 'vendor', message: 'Bank account on the invoice is not an approved account for this vendor — possible payment fraud. Payment blocked.', expected: '•••• 4592 / SBIN0007163', found: '•••• 0026 / KKBK0008341', field: 'vendor_bank_account' }],
    status: 'Needs review', review_list: 'Critical',
    explanation: 'The invoice matches PO-1005 and the goods received exactly, but it asks for payment to a Kotak account that is not on record for Nilgiri Electro Controls. A changed bank account is a common payment-fraud pattern, so payment is blocked until the vendor confirms.',
    next_action: 'Send the verification email to the contact on record and call them on the number on file. Do not use contact details printed on the invoice.',
    email: { kind: 'bank_verification', to_name: 'Karthik Subramanian', to_email: 'karthik.s@example.com', subject: 'Please confirm your payment details — invoice NEC/1187/26-27', body: 'Dear Karthik,\n\nWe have received invoice NEC/1187/26-27 dated 10 Nov 2026. The bank details on this invoice differ from the account we hold for Nilgiri Electro Controls LLP.\n\nBefore we release payment, please confirm your current bank details by replying to this email or calling us on the number we have on file. If you did not change your bank details, please let us know immediately.\n\nRegards,\nAccounts Payable\nMeridale Engineering Works Pvt. Ltd.' },
  },
  {
    file: '06_lookalike_vendor.pdf', vendor_id: null, vendor_name: 'Kaveri Corrugated Packing Solutions Pvt. Ltd.', gstin: '29AAKCK7351N1ZQ',
    address: 'Bommasandra Industrial Area, Bengaluru 560099', invoice_number: 'KCP/26-27/0341', invoice_date: '2026-11-21', due_date: '2026-12-21', terms: 'Net 30',
    po: 'PO-1001', scan: false, tax: 'igst', gst_rate: 5, bank: ['073663400001289', 'YESB0000736'],
    lines: [
      ['48191010', '5-ply corrugated carton 600x400x400 mm', 900, 'Nos', 64.5],
      ['48089000', 'Corrugated partition insert set (12 cell)', 1500, 'Nos', 18.75],
    ],
    codes: [{ code: 'VENDOR_IMPERSONATION', severity: 'Critical', stage: 'vendor', message: 'GSTIN is not on record and the vendor name is 94.6% similar to a known vendor — possible impersonation. Pipeline stopped.', expected: 'Kaveri Corrugated Packaging Solutions Pvt. Ltd. / 29AAGCK7315M1ZP', found: 'Kaveri Corrugated Packing Solutions Pvt. Ltd. / 29AAKCK7351N1ZQ', field: 'vendor_gstin' }],
    stop_after: 'vendor', status: 'Needs review', review_list: 'Critical',
    explanation: 'The invoice comes from "Kaveri Corrugated Packing Solutions", whose GSTIN is not on record, but the name is 94.6% similar to our vendor Kaveri Corrugated Packaging Solutions. This is a typical impersonation pattern, so processing stopped at the vendor check and nothing will be paid.',
    next_action: 'Do not contact the sender. Confirm with Ramya Hegde (contact on record for Kaveri Corrugated Packaging) whether they issued this invoice.',
  },
  {
    file: '07_scan_no_po.pdf', vendor_id: 'V005', vendor_name: 'Raisina Safetywear Pvt. Ltd.', gstin: '07AAHCR2247L1ZX',
    address: 'Okhla Industrial Area Phase II, New Delhi 110020', invoice_number: 'RSW/2026/1478', invoice_date: '2026-11-09', due_date: '2026-12-09', terms: 'Net 30',
    po: null, scan: true, tax: 'igst', gst_rate: 18, bank: ['0943002100075512', 'PUNB0094300'],
    lines: [
      ['65061090', 'Safety helmet HDPE, ratchet type', 150, 'Nos', 385],
      ['61161000', 'Cut-resistant gloves, level 5', 400, 'Pairs', 96.5],
    ],
    codes: [{ code: 'PO_MISSING', severity: 'Major', stage: 'validate', message: 'No PO number on the invoice — cannot run the 3-way match.', expected: 'PO number', found: 'none', field: 'po_number' }],
    status: 'Needs review', review_list: 'Major', low_conf: { vendor_bank_account: 0.66, total: 0.81 },
    explanation: 'This scanned invoice from Raisina Safetywear is otherwise correct, but it has no PO number, so it cannot be matched to an order and goods receipt. Invoices without a PO are never auto-approved.',
    next_action: 'Ask the vendor for the PO number (email drafted). If you know it (likely PO-1007), enter it and re-run checks.',
    email: { kind: 'request', to_name: 'Aditi Malhotra', to_email: 'aditi.malhotra@example.com', subject: 'PO number needed — invoice RSW/2026/1478', body: 'Dear Aditi,\n\nWe have received your invoice RSW/2026/1478 dated 09 Nov 2026 for ₹1,13,693.00. The invoice does not show our purchase order number, so we cannot match it to an order and goods receipt.\n\nPlease reply with the PO number, or send a revised invoice that includes it.\n\nRegards,\nAccounts Payable\nMeridale Engineering Works Pvt. Ltd.' },
  },
  {
    file: '08_partial_delivery.pdf', vendor_id: 'V004', vendor_name: 'Purandar Fasteners Pvt. Ltd.', gstin: '27AACCP9081R1Z4',
    address: 'Bhosari MIDC, Pune 411026', invoice_number: 'PF/26-27/0912', invoice_date: '2026-11-18', due_date: '2026-12-18', terms: 'Net 30',
    po: 'PO-1008', scan: false, tax: 'cgst_sgst', gst_rate: 18, bank: ['921020038164572', 'UTIB0001594'],
    lines: [['73181500', 'Hex bolt M16x80 Gr 10.9 (box of 100)', 100, 'Box', 2450]],
    codes: [], status: 'Partially approved',
    explanation: 'The invoice bills all 100 boxes on PO-1008, but only 60 have been received and accepted. Because PO-1008 is paid per delivery, 60 boxes are approved now and the remaining 40 are held until they are delivered.',
    next_action: 'Pay ₹1,73,460.00 now; ₹1,15,640.00 is held until the remaining 40 boxes are received.',
    email: { kind: 'partial_note', to_name: 'Snehal Kulkarni', to_email: 'snehal.kulkarni@example.com', subject: 'Invoice PF/26-27/0912 — partially approved', body: 'Dear Snehal,\n\nInvoice PF/26-27/0912 has been approved for 60 units delivered (₹1,73,460.00 incl. GST); the remaining 40 will be paid on delivery.\n\nRegards,\nAccounts Payable\nMeridale Engineering Works Pvt. Ltd.' },
  },
  {
    file: '09_gst_error.pdf', vendor_id: 'V004', vendor_name: 'Purandar Fasteners Pvt. Ltd.', gstin: '27AACCP9081R1Z4',
    address: 'Bhosari MIDC, Pune 411026', invoice_number: 'PF/26-27/0937', invoice_date: '2026-11-20', due_date: '2026-12-20', terms: 'Net 30',
    po: 'PO-1009', scan: false, tax: 'igst', gst_rate: 18, bank: ['921020038164572', 'UTIB0001594'],
    lines: [
      ['73181600', 'Hex nut M16 Gr 10 (box of 200)', 40, 'Box', 1320],
      ['73182200', 'Plain washer M16 (box of 500)', 30, 'Box', 865],
    ],
    codes: [{ code: 'GST_TAX_TYPE', severity: 'Major', stage: 'validate', message: 'Vendor and buyer are both in Maharashtra (27), so CGST + SGST applies, but the invoice charges IGST.', expected: 'CGST 9% + SGST 9%', found: 'IGST 18% (₹14,175.00)', field: 'igst_amount' }],
    status: 'Needs review', review_list: 'Major',
    explanation: 'Purandar Fasteners and Meridale are both registered in Maharashtra, so the invoice should charge CGST and SGST, but it charges IGST. The rate and amounts are otherwise correct and the invoice matches PO-1009, so only a corrected invoice is needed.',
    next_action: 'Ask the vendor for a corrected invoice with CGST 9% + SGST 9% (email drafted).',
    email: { kind: 'request', to_name: 'Snehal Kulkarni', to_email: 'snehal.kulkarni@example.com', subject: 'Corrected invoice needed — PF/26-27/0937 (GST type)', body: 'Dear Snehal,\n\nInvoice PF/26-27/0937 dated 20 Nov 2026 charges IGST @ 18%. As both Purandar Fasteners and Meridale Engineering Works are registered in Maharashtra, the supply is intra-state and should carry CGST @ 9% + SGST @ 9%.\n\nPlease send a corrected invoice so we can process payment.\n\nRegards,\nAccounts Payable\nMeridale Engineering Works Pvt. Ltd.' },
  },
  {
    file: '10_over_limit.pdf', vendor_id: 'V005', vendor_name: 'Raisina Safetywear Pvt. Ltd.', gstin: '07AAHCR2247L1ZX',
    address: 'Okhla Industrial Area Phase II, New Delhi 110020', invoice_number: 'RSW/2026/1503', invoice_date: '2026-11-24', due_date: '2026-12-24', terms: 'Net 30',
    po: 'PO-1010', scan: false, tax: 'igst', gst_rate: 18, bank: ['0943002100075512', 'PUNB0094300'],
    lines: [
      ['62113390', 'Flame-retardant coverall, navy', 180, 'Nos', 1870],
      ['65061090', 'Safety helmet HDPE, ratchet type', 300, 'Nos', 365],
      ['64034000', 'Safety shoe S3, steel toe', 119, 'Pairs', 1592.38],
    ],
    codes: [], status: 'Awaiting manager approval', pending_status: 'Approved',
    explanation: 'All checks passed and the invoice matches PO-1010 and GRN-3008 exactly. Because the total of ₹7,50,000.00 is above the ₹5,00,000.00 approval limit, it needs a manager’s sign-off before it is ready for payment.',
    next_action: 'Manager to review and approve. No vendor email needed.',
  },
];

const f = <T,>(value: T | null, confidence = 0.97): Field<T> => ({ value, confidence });
const stageLabel = (n: StageName) => STAGES.find((s) => s.name === n)!.label;
const fakeHash = (s: string) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0).toString(16).padStart(8, '0') + 'c3e91f2a7b05d4e6a1f08b3c9d27e54f6a8b1c0d3e5f7a9b';
};

function totals(spec: SampleSpec) {
  const amounts = spec.lines.map(([, , q, , r]) => round2(q * r));
  const taxable = round2(amounts.reduce((a, b) => a + b, 0));
  const tax = round2((taxable * spec.gst_rate) / 100);
  return { amounts, taxable, tax, total: round2(taxable + tax) };
}

function buildExtracted(spec: SampleSpec): ExtractedInvoice {
  const { amounts, taxable, tax, total } = totals(spec);
  const cap = spec.scan ? CONFIG.scanConfidenceCap : 0.97;
  const c = (k: keyof ExtractedInvoice, base = cap) => spec.low_conf?.[k] ?? base;
  const half = round2(tax / 2);
  const lines: ExtractedLine[] = spec.lines.map(([hsn, description, qty, unit, rate], i) => ({
    description, hsn, qty, unit, rate, amount: amounts[i], confidence: spec.scan ? 0.82 : 0.96,
  }));
  return {
    vendor_name: f(spec.vendor_name, c('vendor_name')),
    vendor_address: f(spec.address, c('vendor_address', spec.scan ? 0.8 : 0.93)),
    vendor_gstin: f(spec.gstin, c('vendor_gstin')),
    vendor_bank_account: f(spec.bank[0], c('vendor_bank_account')),
    vendor_ifsc: f(spec.bank[1], c('vendor_ifsc')),
    buyer_name: f(mockCompany.legal_name, c('buyer_name')),
    buyer_gstin: f(mockCompany.gstin, c('buyer_gstin')),
    invoice_number: f(spec.invoice_number, c('invoice_number')),
    invoice_date: f(spec.invoice_date, c('invoice_date')),
    po_number: f(spec.po, spec.po ? c('po_number') : 0.9),
    place_of_supply: f('Maharashtra (27)', c('place_of_supply')),
    due_date: f(spec.due_date, c('due_date')),
    payment_terms: f(spec.terms, c('payment_terms')),
    lines,
    taxable_value: f(taxable, c('taxable_value')),
    cgst_rate: f(spec.tax === 'cgst_sgst' ? spec.gst_rate / 2 : null, c('cgst_rate')),
    cgst_amount: f(spec.tax === 'cgst_sgst' ? half : null, c('cgst_amount')),
    sgst_rate: f(spec.tax === 'cgst_sgst' ? spec.gst_rate / 2 : null, c('sgst_rate')),
    sgst_amount: f(spec.tax === 'cgst_sgst' ? half : null, c('sgst_amount')),
    igst_rate: f(spec.tax === 'igst' ? spec.gst_rate : null, c('igst_rate')),
    igst_amount: f(spec.tax === 'igst' ? tax : null, c('igst_amount')),
    total: f(total, c('total')),
  };
}

function buildMatch(spec: SampleSpec): MatchLineRow[] | null {
  if (!spec.po || spec.stop_after) return null;
  const po = mockPurchaseOrders.find((p) => p.po_number === spec.po)!;
  return spec.lines.map(([hsn, description, qty, , rate], i) => {
    const pl = mockPoLines.find((l) => l.po_number === spec.po && l.hsn === hsn)!;
    const grnNos = mockGrns.filter((g) => g.po_number === spec.po).map((g) => g.grn_number);
    const accepted = mockGrnLines.filter((g) => grnNos.includes(g.grn_number) && g.po_line_no === pl.line_no).reduce((a, g) => a + g.qty_accepted, 0);
    const billed = spec.billed_before?.[i] ?? 0;
    const billable = accepted - billed;
    const partial = qty > billable && po.payment_mode === 'per_delivery';
    return {
      invoice_line: i + 1, description, hsn, po_line_no: pl.line_no, ordered: pl.qty_ordered, received_accepted: accepted,
      already_billed: billed, billable_now: billable, invoiced: qty, invoice_rate: rate, po_rate: pl.rate,
      approve_qty: partial ? billable : qty,
      result: partial ? `Partial: ${billable} of ${qty} billable now` : 'Pass', severity: null,
    };
  });
}

/** Builds the stage list with code-style messages and the checks that ran. */
function buildStages(spec: SampleSpec, rec: Pick<InvoiceRecord, 'score' | 'status' | 'review_list'>, startMs: number): StageState[] {
  const { taxable, tax, total } = totals(spec);
  const vendor = mockVendors.find((v) => v.id === spec.vendor_id);
  const bankRec = mockBankAccounts.find((b) => b.vendor_id === spec.vendor_id && b.is_primary);
  const codesIn = (s: StageName) => spec.codes.filter((c) => c.stage === s);
  const has = (code: string) => spec.codes.some((c) => c.code === code);
  const stopIdx = spec.stop_after ? STAGES.findIndex((s) => s.name === spec.stop_after) : 99;
  const ok = (name: string, expected: string, found: string): CheckResult => ({ name, passed: true, expected, found });
  const fail = (c: ReasonCode): CheckResult => ({ name: c.message.split(' — ')[0].split('. ')[0], passed: false, severity: c.severity, expected: c.expected ?? null, found: c.found ?? null });

  const sameState = spec.gstin.slice(0, 2) === mockCompany.state_code;
  const taxFound = spec.tax === 'igst' ? `IGST ${spec.gst_rate}%` : `CGST ${spec.gst_rate / 2}% + SGST ${spec.gst_rate / 2}%`;
  const taxExpected = sameState ? `CGST ${spec.gst_rate / 2}% + SGST ${spec.gst_rate / 2}%` : `IGST ${spec.gst_rate}%`;
  const match = buildMatch(spec);
  const po = mockPurchaseOrders.find((p) => p.po_number === spec.po);
  const grns = mockGrns.filter((g) => g.po_number === spec.po).map((g) => g.grn_number);

  type Msg = [text: string, level?: StageMessage['level']];
  const content: Record<StageName, { msgs: Msg[]; checks: CheckResult[]; ms: number }> = {
    upload: {
      ms: 300,
      msgs: [[`Received ${spec.file} (${80 + spec.file.length * 3} KB)`], [`SHA-256 ${fakeHash(spec.file).slice(0, 12)}… — file not seen before`, 'ok']],
      checks: [ok('File hash not seen before', 'new file', 'new file')],
    },
    read: {
      ms: 4200,
      msgs: [
        spec.scan ? ['No text layer — scanned image; field confidence capped at 85%', 'warn'] : [`Text layer found (${1700 + spec.lines.length * 140} characters) — text PDF`],
        [`Gemini extracted 22 fields and ${spec.lines.length} line item${spec.lines.length > 1 ? 's' : ''} from invoice ${spec.invoice_number}`, 'ok'],
        ...(spec.scan ? [] : [[`22 of 22 values found in the PDF text`, 'ok'] as Msg]),
        ...(spec.po ? [] : [['PO number not printed on the document — left empty (never guessed)', 'warn'] as Msg]),
        [`Lines sum to taxable value ${inr(taxable)}; total ${inr(total)}`, 'ok'],
      ],
      checks: [],
    },
    vendor: {
      ms: 600,
      msgs: has('VENDOR_IMPERSONATION')
        ? [
            [`GSTIN ${spec.gstin} format valid (Karnataka) but not on record`, 'warn'],
            [`"${spec.vendor_name}" is 94.6% similar to "Kaveri Corrugated Packaging Solutions Pvt. Ltd." (threshold 85%)`, 'error'],
            ['Possible impersonation — pipeline stopped. No vendor email will be drafted.', 'error'],
          ]
        : [
            [`GSTIN ${spec.gstin} valid and on record → ${vendor?.legal_name} (${vendor?.id})`, 'ok'],
            has('BANK_MISMATCH')
              ? [`Bank a/c ${maskAccount(spec.bank[0])} / ${spec.bank[1]} is not on record (approved: ${maskAccount(bankRec?.account_number)} / ${bankRec?.ifsc}) — payment blocked, continuing checks`, 'error']
              : [`Bank a/c ${maskAccount(spec.bank[0])} / ${spec.bank[1]} matches primary account on record`, 'ok'],
          ],
      checks: [
        ok('GSTIN format', '15 chars, valid state code + PAN', spec.gstin),
        ...codesIn('vendor').map(fail),
        ...(has('VENDOR_IMPERSONATION') ? [] : [
          ok('Vendor on record (GSTIN)', vendor?.gstin ?? '', spec.gstin),
          ok('Vendor name', vendor?.legal_name ?? '', spec.vendor_name),
          ok('Vendor active', 'active', 'active'),
          ...(has('BANK_MISMATCH') ? [] : [ok('Bank account + IFSC on record', `${maskAccount(bankRec?.account_number)} / ${bankRec?.ifsc}`, `${maskAccount(spec.bank[0])} / ${spec.bank[1]}`)]),
        ]),
      ],
    },
    validate: {
      ms: 350,
      msgs: [
        [`Ran 15 checks — ${codesIn('validate').length === 0 ? 'all passed' : `${codesIn('validate').length} failed`}`, codesIn('validate').length ? 'warn' : 'ok'],
        ...codesIn('validate').map((c): Msg => [`${c.severity}: ${c.message}`, 'warn']),
        [`Vendor state ${spec.gstin.slice(0, 2)} ${sameState ? '=' : '≠'} our state 27 → ${taxExpected} expected, ${taxFound} charged`, has('GST_TAX_TYPE') ? 'warn' : 'ok'],
        [`Taxable ${inr(taxable)} + tax ${inr(tax)} = ${inr(total)} (±₹1)`, 'ok'],
      ],
      checks: [
        ...codesIn('validate').map(fail),
        ok('Invoice no., date, total, lines present', 'present', 'present'),
        ...(has('PO_MISSING') ? [] : [ok('PO number present', 'present', spec.po ?? '')]),
        ok('Buyer GSTIN = our GSTIN', mockCompany.gstin, mockCompany.gstin),
        ok('HSN on every line', `${spec.lines.length} of ${spec.lines.length}`, `${spec.lines.length} of ${spec.lines.length}`),
        ok('Invoice date not in future', '≤ 2026-12-03', spec.invoice_date),
        ok('Invoice date ≤ 180 days old', '≥ 2026-06-06', spec.invoice_date),
        ok('qty × rate = amount (±₹1)', `${spec.lines.length} lines`, `${spec.lines.length} lines match`),
        ok('Σ lines = taxable value', inr(taxable), inr(taxable)),
        ok('Taxable × rate = tax', inr(tax), inr(tax)),
        ok('Taxable + tax = total', inr(total), inr(total)),
        ok('GST rate = vendor rate for HSN', `${spec.gst_rate}%`, `${spec.gst_rate}%`),
        ...(has('GST_TAX_TYPE') ? [] : [ok('Tax type by state', taxExpected, taxFound)]),
      ],
    },
    match: {
      ms: 500,
      msgs: !spec.po
        ? [['No PO number — 3-way match cannot run (already flagged in Validate)', 'warn']]
        : [
            [`${spec.po} found (${po?.status}, ${po?.payment_mode === 'per_delivery' ? 'paid per delivery' : 'paid on full order'}, ${vendor?.legal_name})`, 'ok'],
            [`${grns.join(', ')} on record for ${spec.po}`, 'ok'],
            ...(match ?? []).map((m): Msg => [
              `Line ${m.invoice_line} (HSN ${m.hsn}): ${num(m.received_accepted)} accepted − ${num(m.already_billed)} billed = ${num(m.billable_now)} billable now; invoiced ${num(m.invoiced)} @ ${inr(m.invoice_rate)} (PO ${inr(m.po_rate)}) → ${m.result}`,
              m.result === 'Pass' ? 'ok' : 'warn',
            ]),
          ],
      checks: !spec.po ? [] : [
        ok('PO found', spec.po, spec.po),
        ok('PO belongs to vendor', vendor?.id ?? '', vendor?.id ?? ''),
        ok('PO open', 'open', po?.status ?? ''),
        ok('GRN on record', '≥ 1 GRN', grns.join(', ')),
        ok('Lines paired to PO (HSN, description)', `${spec.lines.length}`, `${spec.lines.length}`),
        ok('Rates equal PO', 'PO rate', 'PO rate'),
      ],
    },
    duplicate: {
      ms: 300,
      msgs: [
        spec.dup_message
          ? [spec.dup_message, has('DUPLICATE_INVOICE_NUMBER') ? 'error' : 'ok']
          : [`Compared with processed invoices from this vendor in the last 90 days — no duplicates`, 'ok'],
      ],
      checks: has('DUPLICATE_INVOICE_NUMBER')
        ? [ok('Same file hash', 'no match', 'no match'), ...codesIn('duplicate').map(fail)]
        : [ok('Same file hash', 'no match', 'no match'), ok('Same normalised invoice number', 'no match', 'no match'), ok('Same PO + items + qty, close dates', 'covered by GRN or no match', spec.dup_message ? 'covered by GRN-3003' : 'no match')],
    },
    decide: {
      ms: 1800,
      msgs: [
        [`Score ${rec.score}/100 (${spec.codes.filter((c) => c.severity === 'Major').length} Major, ${spec.codes.filter((c) => c.severity === 'Minor').length} Minor, ${spec.codes.filter((c) => c.severity === 'Critical').length} Critical)`],
        ...(spec.pending_status ? [[`Total ${inr(total)} > approval limit ${inr(CONFIG.approvalLimit)} → needs manager sign-off`, 'warn'] as Msg] : []),
        [`Decision: ${rec.status}${rec.review_list ? ` — ${rec.review_list} list` : ''}`, rec.status.startsWith('Approved') ? 'ok' : rec.status === 'Partially approved' ? 'ok' : 'warn'],
        ['Explanation written by AI from reason codes; decision unchanged', 'info'],
      ],
      checks: [],
    },
  };

  let t = startMs;
  return STAGES.map((s, i): StageState => {
    if (i > stopIdx) return { name: s.name, label: s.label, status: 'skipped', started_at: null, ended_at: null, messages: [], checks: [] };
    const c = content[s.name];
    const flagged = codesIn(s.name).length > 0 || (s.name === 'match' && !spec.po);
    const status: StageStatus = s.name === 'match' && !spec.po ? 'skipped' : flagged ? 'flagged' : 'done';
    const start = t;
    const step = c.ms / Math.max(1, c.msgs.length);
    const messages = c.msgs.map(([text, level = 'info'], j): StageMessage => ({ at: new Date(start + step * (j + 0.5)).toISOString(), text, level }));
    t += c.ms + 40;
    return { name: s.name, label: stageLabel(s.name), status, started_at: new Date(start).toISOString(), ended_at: new Date(start + c.ms).toISOString(), messages, checks: c.checks };
  });
}

function scoreOf(codes: ReasonCode[]) {
  const s = CONFIG.score;
  return s.start - codes.filter((c) => c.severity === 'Minor').length * s.minorPenalty - codes.filter((c) => c.severity === 'Major').length * s.majorPenalty;
}

/** Full processed InvoiceRecord for a sample file. */
export function buildSampleRecord(spec: SampleSpec, id: string, createdMs: number): InvoiceRecord {
  const { total } = totals(spec);
  const score = scoreOf(spec.codes);
  const match = buildMatch(spec);
  const partial = spec.status === 'Partially approved' && match;
  const approvedTaxable = partial ? match.reduce((a, m) => a + m.approve_qty * (m.invoice_rate ?? 0), 0) : 0;
  const approved = partial ? round2(approvedTaxable * (1 + spec.gst_rate / 100)) : spec.status.startsWith('Approved') ? total : null;
  const rec = { score, status: spec.status, review_list: spec.review_list ?? null };
  const stages = buildStages(spec, rec, createdMs + 2000);
  return {
    id, file_name: spec.file, file_hash: fakeHash(spec.file), file_url: null,
    status: spec.status, review_list: spec.review_list ?? null, pending_status: spec.pending_status ?? null,
    score, is_scan: spec.scan, vendor_id: spec.vendor_id, invoice_number: spec.invoice_number,
    invoice_number_norm: spec.invoice_number.toLowerCase().replace(/[^a-z0-9]/g, ''),
    invoice_date: spec.invoice_date, due_date: spec.due_date, total_amount: total,
    extracted: buildExtracted(spec), corrected: null, reason_codes: spec.codes, stages, match_table: match,
    explanation: spec.explanation, next_action: spec.next_action, vendor_email_draft: spec.email ?? null,
    matched_po: spec.stop_after ? null : spec.po, approved_amount: approved,
    held_amount: partial ? round2(total - (approved ?? 0)) : null,
    duplicate_of: spec.duplicate_of ?? null, error: null, queue_position: 0,
    processed_at: stages[stages.length - 1].ended_at ?? new Date(createdMs).toISOString(),
    created_at: new Date(createdMs).toISOString(),
  };
}

export function specFor(file: string): SampleSpec {
  return specs.find((s) => s.file === file) ?? { ...specs[0], file };
}

/** A not-yet-run invoice: all stages pending. */
export function queuedRecord(id: string, file: string, createdMs: number, position: number): InvoiceRecord {
  return {
    id, file_name: file, file_hash: fakeHash(file), file_url: null, status: 'Queued', review_list: null, pending_status: null,
    score: null, is_scan: null, vendor_id: null, invoice_number: null, invoice_number_norm: null, invoice_date: null,
    due_date: null, total_amount: null, extracted: null, corrected: null, reason_codes: [],
    stages: STAGES.map((s) => ({ name: s.name, label: s.label, status: 'pending', started_at: null, ended_at: null, messages: [], checks: [] })),
    match_table: null, explanation: null, next_action: null, vendor_email_draft: null, matched_po: null,
    approved_amount: null, held_amount: null, duplicate_of: null, error: null, queue_position: position,
    processed_at: null, created_at: new Date(createdMs).toISOString(),
  };
}

// ---------- Initial mock state ----------

const T0 = Date.parse('2026-12-03T09:30:00+05:30');
const initialDone = ['01_happy_path.pdf', '02_split_part1.pdf', '04_duplicate_scan.pdf', '05_bank_changed.pdf', '06_lookalike_vendor.pdf', '07_scan_no_po.pdf', '08_partial_delivery.pdf', '09_gst_error.pdf'];

export function initialMockInvoices(): InvoiceRecord[] {
  const done = initialDone.map((file, i) => buildSampleRecord(specFor(file), `mock-${file.slice(0, 2)}`, T0 + i * 60_000));
  return [
    ...done,
    queuedRecord('mock-10', '10_over_limit.pdf', T0 + 9 * 60_000, 1),
    queuedRecord('mock-03', '03_split_part2.pdf', T0 + 10 * 60_000, 2),
  ];
}

export const mockQueueState: QueueState = 'running';

export const mockAudit: AuditEntry[] = [
  { id: 1, invoice_id: 'mock-07', vendor_id: null, action: 'field_edit', field: 'vendor_ifsc', old_value: 'PUNB0O94300', new_value: 'PUNB0094300', reason: null, created_at: new Date(T0 + 30 * 60_000).toISOString() },
  { id: 2, invoice_id: 'mock-07', vendor_id: null, action: 'rerun', field: null, old_value: null, new_value: null, reason: 'Re-ran checks after edit', created_at: new Date(T0 + 30 * 60_000 + 2000).toISOString() },
];
