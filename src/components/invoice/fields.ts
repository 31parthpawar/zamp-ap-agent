// Labels and grouping for extracted invoice fields (UI only).

import type { ExtractedFieldKey, ExtractedInvoice, InvoiceRecord } from '@/types';
import { CONFIG } from '@/config';

export const FIELD_LABELS: Record<ExtractedFieldKey, string> = {
  vendor_name: 'Vendor name',
  vendor_address: 'Vendor address',
  vendor_gstin: 'Vendor GSTIN',
  vendor_bank_account: 'Bank account',
  vendor_ifsc: 'IFSC',
  buyer_name: 'Buyer name',
  buyer_gstin: 'Buyer GSTIN',
  invoice_number: 'Invoice number',
  invoice_date: 'Invoice date',
  po_number: 'PO number',
  place_of_supply: 'Place of supply',
  due_date: 'Due date',
  payment_terms: 'Payment terms',
  taxable_value: 'Taxable value',
  cgst_rate: 'CGST rate %',
  cgst_amount: 'CGST amount',
  sgst_rate: 'SGST rate %',
  sgst_amount: 'SGST amount',
  igst_rate: 'IGST rate %',
  igst_amount: 'IGST amount',
  total: 'Total',
};

export const FIELD_GROUPS: { title: string; keys: ExtractedFieldKey[] }[] = [
  { title: 'Vendor', keys: ['vendor_name', 'vendor_gstin', 'vendor_address', 'vendor_bank_account', 'vendor_ifsc'] },
  { title: 'Invoice', keys: ['invoice_number', 'invoice_date', 'po_number', 'due_date', 'payment_terms', 'place_of_supply'] },
  { title: 'Buyer', keys: ['buyer_name', 'buyer_gstin'] },
  { title: 'Amounts', keys: ['taxable_value', 'cgst_rate', 'cgst_amount', 'sgst_rate', 'sgst_amount', 'igst_rate', 'igst_amount', 'total'] },
];

export const NUMERIC_FIELDS = new Set<ExtractedFieldKey>([
  'taxable_value', 'cgst_rate', 'cgst_amount', 'sgst_rate', 'sgst_amount', 'igst_rate', 'igst_amount', 'total',
]);

export const MONEY_FIELDS = new Set<ExtractedFieldKey>(['taxable_value', 'cgst_amount', 'sgst_amount', 'igst_amount', 'total']);

export const DATE_FIELDS = new Set<ExtractedFieldKey>(['invoice_date', 'due_date']);

/** The extraction the checks run on: clerk corrections win over the AI read. */
export function currentFields(inv: InvoiceRecord): ExtractedInvoice | null {
  return inv.corrected ?? inv.extracted;
}

/** Fields the clerk should verify: low confidence, or named by a reason code. */
export function flaggedFields(inv: InvoiceRecord): Map<string, string> {
  const out = new Map<string, string>();
  const ex = currentFields(inv);
  if (ex) {
    for (const k of Object.keys(FIELD_LABELS) as ExtractedFieldKey[]) {
      const c = ex[k].confidence;
      if (ex[k].value != null && c < CONFIG.lowConfidence) out.set(k, `Low confidence (${Math.round(c * 100)}%)`);
    }
  }
  for (const rc of inv.reason_codes) {
    if (rc.field) out.set(rc.field, `${rc.severity}: ${rc.message}`);
  }
  return out;
}
