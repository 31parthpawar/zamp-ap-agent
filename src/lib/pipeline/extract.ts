// Stage 2 — Read invoice (AI). Gemini reads; code then re-checks every confidence:
// text PDFs → is the value actually in the PDF text? scans → capped lower.
import 'server-only';
import { extractText } from 'unpdf';
import { CONFIG } from '@/config';
import { db } from '@/lib/db';
import { geminiExtract, EXTRACTION_FIELDS } from './gemini';
import type { ExtractedInvoice, ExtractedLine, Field } from '@/types';

export interface PdfText {
  text: string;
  isScan: boolean;
  chars: number;
}

/** Text layer present? (Scans have none or almost none.) */
export async function readPdfText(bytes: Uint8Array): Promise<PdfText> {
  try {
    const { text } = await extractText(new Uint8Array(bytes), { mergePages: true });
    const chars = text.replace(/\s/g, '').length;
    return { text, isScan: chars < 50, chars };
  } catch {
    return { text: '', isScan: true, chars: 0 };
  }
}

// ---------- Normalising raw model output ----------

const clamp01 = (n: unknown) => (typeof n === 'number' && isFinite(n) ? Math.max(0, Math.min(1, n)) : 0);

function toNum(v: unknown): number | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ''));
  return isFinite(n) && String(v).match(/\d/) ? n : null;
}
function toStr(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s === '' || s.toLowerCase() === 'null' ? null : s;
}

const NUMERIC = new Set(['taxable_value', 'cgst_rate', 'cgst_amount', 'sgst_rate', 'sgst_amount', 'igst_rate', 'igst_amount', 'total']);

/** Validates the shape and coerces types. Returns null if the output is unusable. */
export function normaliseExtraction(raw: unknown): ExtractedInvoice | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.lines)) return null;
  const out: Record<string, unknown> = {};
  for (const k of EXTRACTION_FIELDS) {
    const f = (r[k] ?? {}) as { value?: unknown; confidence?: unknown };
    const value = NUMERIC.has(k) ? toNum(f.value) : toStr(f.value);
    out[k] = { value, confidence: value == null ? clamp01(f.confidence ?? 1) : clamp01(f.confidence) };
  }
  out.lines = (r.lines as Record<string, unknown>[]).map((l) => ({
    description: toStr(l.description), hsn: toStr(l.hsn), qty: toNum(l.qty), unit: toStr(l.unit),
    rate: toNum(l.rate), amount: toNum(l.amount), confidence: clamp01(l.confidence),
  }));
  const inv = out as unknown as ExtractedInvoice;
  // Nothing useful read at all → treat as invalid output
  if (!inv.invoice_number.value && inv.total.value == null && !inv.vendor_name.value && inv.lines.length === 0) return null;
  return inv;
}

/** Empty extraction (for "Couldn't read" → manual entry). */
export function emptyExtraction(): ExtractedInvoice {
  const e: Record<string, unknown> = {};
  for (const k of EXTRACTION_FIELDS) e[k] = { value: null, confidence: 0 };
  e.lines = [];
  return e as unknown as ExtractedInvoice;
}

// ---------- Code-side confidence checks ----------

const compact = (s: string) => s.toLowerCase().replace(/[\s,]/g, '');

function numberInText(n: number, text: string): boolean {
  const forms = new Set([n.toFixed(2), String(n)]);
  if (Number.isInteger(n)) forms.add(n.toFixed(0));
  return [...forms].some((f) => text.includes(f));
}

export interface ConfidenceReport {
  checked: number;
  found: number;
  notFound: string[]; // field keys not found in the text
  lineSumOk: boolean | null;
}

/**
 * Text PDF: each value must appear in the PDF text, else confidence is capped (possible hallucination).
 * Scan: every confidence capped at scanConfidenceCap. Dates are skipped (the model reformats them).
 */
export function applyConfidenceRules(inv: ExtractedInvoice, pdf: PdfText): ConfidenceReport {
  const text = compact(pdf.text);
  const report: ConfidenceReport = { checked: 0, found: 0, notFound: [], lineSumOk: null };
  const cap = (f: { confidence: number }, c: number) => (f.confidence = Math.min(f.confidence, c));

  for (const k of EXTRACTION_FIELDS) {
    const f = (inv as unknown as Record<string, Field<string | number>>)[k];
    if (f.value == null) continue;
    if (pdf.isScan) { cap(f, CONFIG.scanConfidenceCap); continue; }
    if (k === 'invoice_date' || k === 'due_date') continue;
    report.checked++;
    const ok = typeof f.value === 'number' ? numberInText(f.value, text) : text.includes(compact(f.value));
    if (ok) report.found++;
    else { report.notFound.push(k); cap(f, CONFIG.notInTextConfidenceCap); }
  }

  inv.lines.forEach((l: ExtractedLine, i) => {
    if (pdf.isScan) { l.confidence = Math.min(l.confidence, CONFIG.scanConfidenceCap); return; }
    report.checked++;
    const descOk = !l.description || text.includes(compact(l.description));
    const amtOk = l.amount == null || numberInText(l.amount, text);
    if (descOk && amtOk) report.found++;
    else { report.notFound.push(`line ${i + 1}`); l.confidence = Math.min(l.confidence, CONFIG.notInTextConfidenceCap); }
  });

  // Do lines sum to the taxable value? If not, the line read is suspect.
  const taxable = inv.taxable_value.value;
  if (taxable != null && inv.lines.length && inv.lines.every((l) => l.amount != null)) {
    const sum = inv.lines.reduce((s, l) => s + (l.amount ?? 0), 0);
    report.lineSumOk = Math.abs(sum - taxable) <= CONFIG.amountTolerance;
    if (!report.lineSumOk) inv.lines.forEach((l) => (l.confidence = Math.min(l.confidence, 0.6)));
  }
  return report;
}

// ---------- Cached extraction ----------

export interface ExtractionResult {
  raw: ExtractedInvoice | null;
  fromCache: boolean;
  attempts: number;
  model?: string;
  error?: string;
  notInvoice?: string; // set when the model says the document is not an invoice (value = what it looks like)
}

type CachedExtraction = ExtractedInvoice & { _model?: string; _not_invoice?: string };

/** Model extraction for this file, from cache if seen before (same file = same extraction). */
export async function extractWithCache(fileHash: string, bytes: Uint8Array): Promise<ExtractionResult> {
  const sb = db();
  const { data: hit } = await sb.from('extraction_cache').select('extracted').eq('file_hash', fileHash).maybeSingle();
  if (hit?.extracted) {
    const { _model, _not_invoice, ...inv } = hit.extracted as CachedExtraction;
    if (_not_invoice) return { raw: null, fromCache: true, attempts: 0, model: _model, notInvoice: _not_invoice };
    return { raw: inv as ExtractedInvoice, fromCache: true, attempts: 0, model: _model };
  }

  const b64 = Buffer.from(bytes).toString('base64');
  let lastErr = '';
  const maxAttempts = 1 + CONFIG.extractionRetries;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const { raw, model } = await geminiExtract(b64);
      // Not an invoice → a valid answer, not a failure: cache it and don't retry
      const r = raw as { is_invoice?: unknown; document_type?: unknown } | null;
      if (r && r.is_invoice === false) {
        const docType = String(r.document_type ?? '').trim() || 'unknown document';
        await sb.from('extraction_cache').upsert({ file_hash: fileHash, extracted: { _not_invoice: docType, _model: model } });
        return { raw: null, fromCache: false, attempts: attempt, model, notInvoice: docType };
      }
      const inv = normaliseExtraction(raw);
      if (inv) {
        await sb.from('extraction_cache').upsert({ file_hash: fileHash, extracted: { ...inv, _model: model } });
        return { raw: inv, fromCache: false, attempts: attempt, model };
      }
      lastErr = 'model output did not match the schema';
    } catch (e) {
      // API failure after all model fallbacks: don't spend the retry (it is for invalid output)
      lastErr = (e as Error).message;
      break;
    }
  }
  return { raw: null, fromCache: false, attempts: maxAttempts, error: lastErr };
}
