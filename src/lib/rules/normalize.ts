// Normalisation + similarity helpers used by vendor, match and duplicate checks.
// Pure functions, no I/O. scripts/generate_samples.py mirrors normalizeVendorName + similarity
// so the look-alike sample is built against the exact same metric.

import { INVOICE_NUMBER_PREFIXES, VENDOR_NAME_STOPWORDS, GST_STATE_CODES } from '@/config';

/** "Shree Ganesh Steels Pvt. Ltd." → "shree ganesh steels" */
export function normalizeVendorName(name: string | null | undefined): string {
  if (!name) return '';
  let s = ' ' + name.toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
  for (const w of VENDOR_NAME_STOPWORDS) s = s.split(` ${w} `).join(' ');
  return s.replace(/\s+/g, ' ').trim();
}

/** "INV-0042" = "inv/42" = "Bill No. 42" → "42" */
export function normalizeInvoiceNumber(num: string | null | undefined): string {
  if (!num) return '';
  let s = num.toLowerCase().trim();
  // Strip known prefixes (with any following separators), repeatedly.
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of INVOICE_NUMBER_PREFIXES) {
      // Prefix must be followed by a separator or digit, so "nova-12" keeps its "no".
      const re = new RegExp(`^${p.replace(/ /g, '[\\s.]*')}(?=[\\s.:#/\\-_0-9])[\\s.:#/\\-_]*`);
      if (re.test(s) && s.replace(re, '').length > 0) {
        s = s.replace(re, '');
        changed = true;
      }
    }
  }
  s = s.replace(/[^a-z0-9]/g, '');
  s = s.replace(/^0+(?=.)/, '');
  return s;
}

/** "PO-1002" = "po 1002" = "PO/01002" → "1002" */
export function normalizePoNumber(po: string | null | undefined): string {
  if (!po) return '';
  return po.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^PO/, '').replace(/^0+(?=.)/, '');
}

export function normalizeText(s: string | null | undefined): string {
  return (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** Similarity 0–1 = 1 − levenshtein / longer length, on already-normalised strings. */
export function similarity(a: string, b: string): number {
  if (!a && !b) return 1;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

/** GSTIN format: 2-digit state code + 10-char PAN (AAAAA9999A) + entity digit + 'Z' + checksum char. */
export function validateGstinFormat(gstin: string | null | undefined): { valid: boolean; reason?: string } {
  if (!gstin) return { valid: false, reason: 'missing' };
  const g = gstin.toUpperCase().replace(/\s/g, '');
  if (g.length !== 15) return { valid: false, reason: `${g.length} characters, expected 15` };
  if (!GST_STATE_CODES[g.slice(0, 2)]) return { valid: false, reason: `invalid state code ${g.slice(0, 2)}` };
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(g.slice(2, 12))) return { valid: false, reason: `invalid PAN segment ${g.slice(2, 12)}` };
  if (!/^[1-9A-Z]Z[0-9A-Z]$/.test(g.slice(12))) return { valid: false, reason: `invalid suffix ${g.slice(12)}` };
  return { valid: true };
}

export function cleanGstin(g: string | null | undefined): string {
  return (g ?? '').toUpperCase().replace(/\s/g, '');
}

export function cleanAccount(a: string | null | undefined): string {
  return (a ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
}
