// Stage 6 — Duplicate check against already-processed invoices (any status) from the same
// vendor in the last 90 days. Queued / processing invoices are never compared. Pure function.
import { CONFIG } from '@/config';
import { levenshtein, normalizeInvoiceNumber, normalizePoNumber } from '@/lib/rules/normalize';
import type { CheckResult, ExtractedInvoice, InvoiceRecord, MatchLineRow, ReasonCode } from '@/types';
import type { MasterData } from '@/lib/server/data';
import { inr } from './fmt';

export interface DuplicateResult {
  duplicateOf: string | null; // set → Rejected as duplicate
  relatedTo: string | null; // possible duplicate (Major) → shown side by side
  reasons: ReasonCode[];
  checks: CheckResult[];
  messages: { text: string; level: 'info' | 'ok' | 'warn' | 'error' }[];
  compared: number;
}

const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const sameMonth = (a: string | null, b: string | null) => !!a && !!b && a.slice(0, 7) === b.slice(0, 7);
const label = (c: InvoiceRecord) => `${c.invoice_number ?? c.file_name} (${c.invoice_date ?? '—'}, ${c.status})`;
const linesOf = (c: InvoiceRecord) => (c.corrected ?? c.extracted)?.lines ?? [];
const lineKey = (l: { hsn: string | null; description: string | null; qty: number | null }) => `${l.hsn ?? l.description ?? ''}|${l.qty ?? 0}`;

/** Which GRN covers this invoice's units (FIFO: earlier GRNs are consumed by already-billed qty first). */
function coveringGrn(po: string, rows: MatchLineRow[], md: MasterData): string | null {
  const names = new Set<string>();
  const grns = md.grns.filter((g) => g.po_number === po); // ordered by received_date
  for (const row of rows) {
    if (row.po_line_no == null) continue;
    const need = (row.already_billed ?? 0) + (row.invoiced ?? 0);
    let cum = 0;
    for (const g of grns) {
      cum += md.grnLines.filter((x) => x.grn_number === g.grn_number && x.po_line_no === row.po_line_no).reduce((s, x) => s + x.qty_accepted, 0);
      if (cum >= need) { names.add(g.grn_number); break; }
    }
  }
  return names.size ? [...names].join(', ') : null;
}

export function checkDuplicates(
  self: { id: string; file_hash: string; vendor_id: string | null },
  inv: ExtractedInvoice,
  matchRows: MatchLineRow[],
  matchedPo: string | null,
  candidates: InvoiceRecord[], // processed invoices, same vendor or same file hash, excluding self
  md: MasterData,
): DuplicateResult {
  const r: DuplicateResult = { duplicateOf: null, relatedTo: null, reasons: [], checks: [], messages: [], compared: 0 };
  const say = (text: string, level: DuplicateResult['messages'][0]['level'] = 'info') => r.messages.push({ text, level });
  const date = inv.invoice_date.value;
  const norm = normalizeInvoiceNumber(inv.invoice_number.value);
  const total = inv.total.value;

  // 1. Same file (any vendor)
  const hashHit = candidates.find((c) => c.file_hash === self.file_hash);
  if (hashHit) {
    r.duplicateOf = hashHit.id;
    r.checks.push({ name: 'Same file', passed: false, severity: 'Critical', expected: 'new file', found: `identical file to ${label(hashHit)}` });
    r.reasons.push({ code: 'DUPLICATE_FILE', severity: 'Critical', stage: 'duplicate', message: `This exact file was already processed as ${label(hashHit)}.`, expected: 'new invoice', found: `same file hash as ${hashHit.invoice_number ?? hashHit.file_name}` });
    say(`Identical file already processed: ${label(hashHit)} — duplicate`, 'error');
    return r;
  }

  const pool = candidates.filter(
    (c) => c.vendor_id === self.vendor_id && (!date || !c.invoice_date || days(date, c.invoice_date) <= CONFIG.duplicateLookbackDays),
  );
  r.compared = pool.length;
  say(`Comparing against ${pool.length} processed invoice${pool.length === 1 ? '' : 's'} from this vendor in the last ${CONFIG.duplicateLookbackDays} days`);
  r.checks.push({ name: 'Same file hash', passed: true, expected: 'not seen', found: 'not seen' });

  // 2. Same normalised invoice number
  const numHit = norm ? pool.find((c) => (c.invoice_number_norm ?? normalizeInvoiceNumber(c.invoice_number)) === norm) : undefined;
  if (numHit) {
    r.duplicateOf = numHit.id;
    r.checks.push({ name: 'Same invoice number', passed: false, severity: 'Critical', expected: 'new number', found: `"${inv.invoice_number.value}" = "${numHit.invoice_number}"` });
    r.reasons.push({ code: 'DUPLICATE_NUMBER', severity: 'Critical', stage: 'duplicate', message: `Invoice number "${inv.invoice_number.value}" is the same as already-processed ${label(numHit)} (both normalise to "${norm}").`, expected: 'new invoice number', found: `"${inv.invoice_number.value}" = "${numHit.invoice_number}"`, field: 'invoice_number' });
    say(`"${inv.invoice_number.value}" = "${numHit.invoice_number}" after normalising (both "${norm}") — duplicate of ${label(numHit)}`, 'error');
    return r;
  }
  r.checks.push({ name: 'Same invoice number', passed: true, expected: 'new number', found: norm || '—' });

  const myLines = inv.lines.map(lineKey).sort().join(';');
  const myPo = normalizePoNumber(inv.po_number.value);
  let flagged = 0;
  for (const c of pool) {
    const cNorm = c.invoice_number_norm ?? normalizeInvoiceNumber(c.invoice_number);
    const cTotal = c.total_amount == null ? null : Number(c.total_amount);
    const sameAmt = total != null && cTotal != null && Math.abs(total - cTotal) <= CONFIG.amountTolerance;
    const cPo = normalizePoNumber(c.matched_po ?? (c.corrected ?? c.extracted)?.po_number.value);
    const sameItems = myLines.length > 0 && linesOf(c).map(lineKey).sort().join(';') === myLines;
    const close = !!date && !!c.invoice_date && days(date, c.invoice_date) <= CONFIG.splitInvoiceMaxDaysApart;

    // 3/4. Same PO + items + qty + close dates, different number → split or possible duplicate
    if (myPo && cPo === myPo && sameItems && close) {
      const covered = matchRows.length > 0 && matchRows.every((row) => row.po_line_no != null && (row.invoiced ?? 0) <= (row.billable_now ?? 0));
      if (covered && matchedPo) {
        const grn = coveringGrn(matchedPo, matchRows, md);
        r.checks.push({ name: `Split vs duplicate (${c.invoice_number})`, passed: true, expected: 'unbilled delivery covers it', found: `covered by ${grn}` });
        say(`Same PO, items and qty as ${label(c)}, but unbilled accepted goods cover it — legitimate split invoice, covered by ${grn}`, 'ok');
      } else {
        flagged++;
        r.checks.push({ name: `Split vs duplicate (${c.invoice_number})`, passed: false, severity: 'Major', expected: 'unbilled delivery covers it', found: 'no unbilled delivery' });
        r.reasons.push({ code: 'POSSIBLE_DUPLICATE', severity: 'Major', stage: 'duplicate', message: `Same PO, items and quantities as ${label(c)} with no unbilled delivery to cover it — possible duplicate. Compare side by side and confirm or dismiss.`, expected: 'unbilled goods receipt', found: `matches ${c.invoice_number}` });
        r.relatedTo ??= c.id;
        say(`Same PO, items and qty as ${label(c)} and no unbilled delivery covers it — possible duplicate`, 'error');
      }
      continue;
    }

    // 5. Number differs by one character, same amount and date → scan misread?
    if (norm && cNorm && levenshtein(norm, cNorm) === 1 && sameAmt && c.invoice_date === date) {
      flagged++;
      r.checks.push({ name: `One-character number difference (${c.invoice_number})`, passed: false, severity: 'Major', expected: 'different invoice', found: `"${inv.invoice_number.value}" vs "${c.invoice_number}", same amount and date` });
      r.reasons.push({ code: 'POSSIBLE_DUPLICATE_MISREAD', severity: 'Major', stage: 'duplicate', message: `Invoice number differs from ${label(c)} by one character, with the same amount (${inr(total)}) and date — possibly the same invoice misread.`, expected: 'distinct invoice', found: `"${inv.invoice_number.value}" vs "${c.invoice_number}"`, field: 'invoice_number' });
      r.relatedTo ??= c.id;
      say(`"${inv.invoice_number.value}" vs "${c.invoice_number}" differ by one character with same amount and date — possible duplicate (misread)`, 'error');
      continue;
    }

    // 6. Same amount, different number and billing period → recurring bill
    if (sameAmt && !sameMonth(date, c.invoice_date)) {
      say(`Same amount as ${label(c)} but a different number and billing period — recurring bill, OK`, 'ok');
    }
  }

  if (!flagged) say(pool.length ? `No duplicates among ${pool.length} compared` : 'No earlier invoices from this vendor — no duplicates', 'ok');
  return r;
}
