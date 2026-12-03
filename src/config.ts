// All business thresholds in one place. Change a rule here, not in the pipeline code.

export const CONFIG = {
  // Scoring (stage 7)
  score: {
    start: 100,
    minorPenalty: 10,
    majorPenalty: 25,
    approveMin: 90, // 90–100 → Approved
    noteMin: 70, // 70–89 → Approved with note; below → Needs review: Low score
  },

  // Invoices above this (₹) need manager sign-off after an approve / partial approve.
  approvalLimit: 500_000,

  // Validation (stage 4)
  staleInvoiceDays: 180, // older → Minor
  maxInvoiceNumberLength: 16, // longer → Minor
  amountTolerance: 1, // ±₹1 for rounding on every money check
  lowConfidence: 0.7, // key field below this → Major "verify this field"

  // Extraction confidence (stage 2) — confidence is re-checked by code, never trusted blindly
  scanConfidenceCap: 0.85, // scanned PDFs: no field can be more confident than this
  notInTextConfidenceCap: 0.5, // text PDFs: value not found in the PDF text → capped here
  extractionRetries: 1, // invalid model output → retry once → Couldn't read

  // Vendor check (stage 3)
  nameSimilarityThreshold: 0.85, // GSTIN not on record + name ≥ this similar to a known vendor → impersonation
  nameVariantThreshold: 0.6, // GSTIN on record: name ≥ this similar (or contains the other) = "slightly different" (Minor), below = Major

  // 3-way match (stage 5)
  rateTolerance: 0.01, // unit rate vs PO rate (₹); quantities are exact

  // Duplicate check (stage 6)
  duplicateLookbackDays: 90,
  splitInvoiceMaxDaysApart: 30, // "close dates" for the split-invoice rule

  // Queue / streaming
  uiPollActiveMs: 2500, // shell refresh while an invoice is queued / processing (visible tab only)
  uiPollIdleMs: 30_000, // shell refresh when the queue is empty (only to notice other tabs' changes)
  queueBusyBackoffMs: 4000, // QueueRunner wait after a tick found nothing to claim
  streamPollMs: 400, // SSE route DB poll interval while processing (×4 while still queued)
  messagePacingMs: 250, // pause after each live step message so the run is watchable (queue runs only, not re-runs)

  // AI
  gemini: {
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash',
    // Used only if the primary is overloaded/unavailable (503/429). Pinned versions, never "latest" aliases.
    fallbackModels: ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
    temperature: 0,
    primaryTimeoutMs: 12_000, // primary model gets 12 s, then we fail over
    fallbackTimeoutMs: 30_000, // per request on a fallback model
    totalBudgetMs: 60_000, // across all models, so a run finishes inside the 120 s function limit
  },

  storageBucket: 'invoices',
} as const;

// Legal-form words stripped when normalising vendor names (lowercase).
export const VENDOR_NAME_STOPWORDS = ['private limited', 'pvt ltd', 'pvt', 'private', 'limited', 'ltd', 'llp'];

// Prefixes stripped when normalising invoice numbers ("INV-0042" = "inv/42" = "42").
export const INVOICE_NUMBER_PREFIXES = ['invoice no', 'invoice', 'inv no', 'inv', 'bill no', 'bill', 'no'];

// Valid GST state codes (01–38, plus 97 other territory, 99 centre jurisdiction).
export const GST_STATE_CODES: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
  '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
  '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
  '97': 'Other Territory', '99': 'Centre Jurisdiction',
};
