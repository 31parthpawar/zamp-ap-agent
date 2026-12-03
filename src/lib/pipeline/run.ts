// Orchestrator: runs stages 2–7 for one invoice, streaming code-generated messages
// with real values into invoices.stages (the SSE route pushes them to the browser).
//   mode 'full'    → queue run: read the PDF with AI, then all checks (paced for watching)
//   mode 'recheck' → clerk edited fields / re-run: never re-extracts; re-runs vendor check onwards
import 'server-only';
import { CONFIG } from '@/config';
import { db, must } from '@/lib/db';
import { loadMasterData } from '@/lib/server/data';
import { applyLedger } from '@/lib/server/ledger';
import { normalizeInvoiceNumber } from '@/lib/rules/normalize';
import type { ExtractedInvoice, InvoiceRecord, ReasonCode, StageStatus } from '@/types';
import { Tracker } from './tracker';
import { applyConfidenceRules, emptyExtraction, extractWithCache, readPdfText } from './extract';
import { checkVendor } from './vendor';
import { validate } from './validate';
import { match, type MatchResult } from './match';
import { checkDuplicates } from './duplicate';
import { computeScore, decideStatus, explain, nextAction, vendorEmail } from './decide';
import { inr, plural, qty } from './fmt';

const FINAL_APPROVED = new Set(['Approved', 'Approved with note', 'Partially approved']);
const stageStatus = (reasons: ReasonCode[]): StageStatus => (reasons.length ? 'flagged' : 'done');
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

function dueDateFor(inv: ExtractedInvoice, terms: string | null | undefined): string | null {
  if (inv.due_date.value && !isNaN(Date.parse(inv.due_date.value))) return inv.due_date.value;
  const d = inv.invoice_date.value;
  const days = Number((inv.payment_terms.value ?? terms ?? '').match(/(\d+)/)?.[1] ?? NaN);
  if (!d || isNaN(Date.parse(d)) || isNaN(days)) return null;
  return new Date(Date.parse(d) + days * 86_400_000).toISOString().slice(0, 10);
}

export async function runInvoice(id: string, mode: 'full' | 'recheck'): Promise<void> {
  const sb = db();
  const row = must(await sb.from('invoices').select('*').eq('id', id).single(), 'load invoice') as InvoiceRecord & { ledger_applied: unknown };
  const t = new Tracker(id, row.stages ?? [], mode === 'full');
  let extracted: ExtractedInvoice | null = row.extracted;
  let isScan = row.is_scan;

  // ---------- Stage 2: Read invoice (AI) ----------
  if (mode === 'full') {
    t.resetFrom('read');
    await t.start('read');
    const file = await sb.storage.from(CONFIG.storageBucket).download(row.file_url ?? '');
    if (file.error || !file.data) throw new Error(`Could not load PDF from storage: ${file.error?.message ?? 'missing'}`);
    const bytes = new Uint8Array(await file.data.arrayBuffer());
    const pdf = await readPdfText(bytes);
    isScan = pdf.isScan;
    await t.msg(pdf.isScan
      ? `No text layer (${pdf.chars} characters) — scanned document; confidence capped at ${Math.round(CONFIG.scanConfidenceCap * 100)}%`
      : `Text layer found (${pdf.chars.toLocaleString('en-IN')} characters) — text PDF; every value will be checked against the text`);
    await t.msg(`Sending PDF to Gemini (${CONFIG.gemini.model}, temperature 0, JSON schema)…`);
    const res = await extractWithCache(row.file_hash, bytes);
    if (res.notInvoice) {
      // Not an invoice: reject straight away — no retry, no checks
      const via = res.fromCache ? ' (saved result for this file)' : res.model !== CONFIG.gemini.model ? ` (${CONFIG.gemini.model} was busy — used pinned fallback)` : '';
      await t.msg(`${res.model ?? 'Model'}${via}: this document is not an invoice — it looks like a ${res.notInvoice}`, 'error');
      await t.end('failed');
      for (const s of ['vendor', 'validate', 'match', 'duplicate'] as const) await t.skip(s, 'Skipped — not an invoice');
      await t.start('decide');
      await t.msg('Rule: Not an invoice → Rejected (no checks run, no vendor email)', 'error');
      await t.end('flagged');
      await t.flush({
        status: 'Rejected', review_list: null, pending_status: null, score: null, is_scan: isScan, extracted: emptyExtraction(),
        error: 'Not an invoice', processed_at: new Date().toISOString(),
        reason_codes: [{ code: 'NOT_AN_INVOICE', severity: 'Major', stage: 'read', message: `The uploaded document is not an invoice — it looks like a ${res.notInvoice}.`, expected: 'Tax invoice', found: res.notInvoice, field: null }],
        explanation: `The uploaded file is not an invoice (it looks like a ${res.notInvoice}), so it was rejected without running any checks. Nothing will be paid.`,
        next_action: 'No payment. If this really is an invoice, enter its fields manually in Review & edit and re-run checks; otherwise upload the correct document.',
        vendor_email_draft: null, approved_amount: null, held_amount: null, match_table: null, matched_po: null, duplicate_of: null,
      });
      return;
    }
    if (!res.raw) {
      await t.msg(`Model output invalid after ${plural(res.attempts, 'attempt')} (${res.error}) — needs manual entry`, 'error');
      await t.end('failed');
      for (const s of ['vendor', 'validate', 'match', 'duplicate', 'decide'] as const) await t.skip(s, 'Skipped — invoice could not be read');
      await t.flush({
        status: "Couldn't read", is_scan: isScan, extracted: emptyExtraction(), error: res.error ?? 'extraction failed', processed_at: new Date().toISOString(),
        next_action: 'Enter the fields manually from the PDF in Review & edit, then re-run checks.', explanation: 'The invoice could not be read automatically, so no checks were run.',
        reason_codes: [], score: null, review_list: null,
      });
      return;
    }
    await t.msg(res.fromCache
      ? `Same file read before (hash ${row.file_hash.slice(0, 10)}…) — reusing the saved extraction${res.model ? ` from ${res.model}` : ''}, so the result is identical`
      : `${res.model} responded${res.attempts > 1 ? ` on attempt ${res.attempts}` : ''}${res.model !== CONFIG.gemini.model ? ` (${CONFIG.gemini.model} was busy — used pinned fallback)` : ''}; extraction saved for this file hash`, 'ok');
    extracted = clone(res.raw);
    const rep = applyConfidenceRules(extracted, pdf);
    const filled = Object.values(extracted).filter((f) => f && typeof f === 'object' && 'value' in f && (f as { value: unknown }).value != null).length;
    await t.msg(`Extracted ${filled} fields and ${plural(extracted.lines.length, 'line item')}: ${extracted.vendor_name.value ?? '—'}, invoice ${extracted.invoice_number.value ?? '—'}, total ${inr(extracted.total.value)}`, 'ok');
    if (!pdf.isScan) await t.msg(`${rep.found} of ${rep.checked} values found in the PDF text${rep.notFound.length ? ` — not found: ${rep.notFound.join(', ')} (confidence lowered)` : ''}`, rep.notFound.length ? 'warn' : 'ok');
    if (rep.lineSumOk === true) await t.msg(`Line items add up to the taxable value ${inr(extracted.taxable_value.value)}`, 'ok');
    if (rep.lineSumOk === false) await t.msg(`Line items do not add up to the taxable value ${inr(extracted.taxable_value.value)} — line confidence lowered`, 'warn');
    const low = (['total', 'invoice_number', 'vendor_gstin', 'po_number', 'vendor_bank_account', 'vendor_ifsc'] as const)
      .filter((k) => extracted![k].value != null && extracted![k].confidence < CONFIG.lowConfidence);
    if (low.length) await t.msg(`Low confidence on: ${low.join(', ')}`, 'warn');
    if (!extracted.po_number.value) await t.msg('No PO number printed on the invoice (left empty — never guessed)', 'warn');
    await t.end(low.length || rep.lineSumOk === false ? 'flagged' : 'done');
    await sb.from('invoices').update({ extracted, is_scan: isScan }).eq('id', id);
  } else {
    if (!extracted && !row.corrected) extracted = emptyExtraction();
    t.resetFrom('vendor');
    const read = t.stages.find((s) => s.name === 'read')!;
    const edited = row.corrected ? 'with the clerk’s corrected fields' : 'with the original extraction';
    read.messages = [...read.messages.filter((m) => !m.text.startsWith('Re-run')), { at: new Date().toISOString(), text: `Re-run ${edited} — the PDF is not read again`, level: 'info' }];
    if (read.status === 'failed') read.status = 'done';
  }

  const inv: ExtractedInvoice = row.corrected ?? extracted!;
  const md = await loadMasterData();
  const reasons: ReasonCode[] = [];

  // ---------- Stage 3: Vendor and bank ----------
  await t.start('vendor');
  const vr = checkVendor(inv, md);
  for (const m of vr.messages) await t.msg(m.text, m.level);
  vr.checks.forEach((c) => t.check(c));
  reasons.push(...vr.reasons);
  await t.end(vr.stop ? 'failed' : stageStatus(vr.reasons));

  let mr: MatchResult | null = null;
  let duplicateOf: string | null = null;
  let relatedTo: string | null = null;

  if (vr.stop) {
    for (const s of ['validate', 'match', 'duplicate'] as const) await t.skip(s, 'Skipped — the vendor check stopped the pipeline');
  } else {
    // ---------- Stage 4: Validate ----------
    await t.start('validate');
    const val = validate(inv, vr.vendor, md);
    val.checks.forEach((c) => t.check(c));
    const passed = val.checks.filter((c) => c.passed).length;
    await t.msg(`${val.checks.length} checks run — ${passed} passed, ${val.checks.length - passed} failed`, val.reasons.length ? 'warn' : 'ok');
    for (const m of val.messages) await t.msg(m.text, m.level);
    for (const rc of val.reasons) await t.msg(`${rc.severity}: ${rc.message}`, rc.severity === 'Minor' ? 'warn' : 'error');
    if (!val.reasons.some((r) => r.code.startsWith('GST_'))) {
      const same = (vr.vendor?.state_code ?? '') === md.company.state_code;
      await t.msg(`${same ? 'Same state' : 'Inter-state'} supply (${vr.vendor?.state_code ?? '—'} → ${md.company.state_code}) → ${same ? 'CGST + SGST' : 'IGST'} charged correctly`, 'ok');
    }
    reasons.push(...val.reasons);
    await t.end(stageStatus(val.reasons));

    // ---------- Stage 5: 3-way match ----------
    if (!inv.po_number.value) {
      await t.skip('match', 'Skipped — no PO number to match against (flagged in validation)');
    } else {
      await t.start('match');
      mr = match(inv, vr.vendor, md);
      for (const m of mr.messages) await t.msg(m.text, m.level);
      mr.checks.forEach((c) => t.check(c));
      reasons.push(...mr.reasons);
      await t.end(mr.reasons.length ? 'flagged' : 'done');
    }

    // ---------- Stage 6: Duplicate check ----------
    await t.start('duplicate');
    const orFilter = vr.vendor ? `vendor_id.eq.${vr.vendor.id},file_hash.eq.${row.file_hash}` : `file_hash.eq.${row.file_hash}`;
    const { data: cands } = await sb.from('invoices').select('*')
      .neq('id', id).not('status', 'in', '("Queued","Processing","Couldn\'t read")').or(orFilter);
    const dr = checkDuplicates({ id, file_hash: row.file_hash, vendor_id: vr.vendor?.id ?? null }, inv, mr?.rows ?? [], mr?.po?.po_number ?? null, (cands ?? []) as InvoiceRecord[], md);
    for (const m of dr.messages) await t.msg(m.text, m.level);
    dr.checks.forEach((c) => t.check(c));
    reasons.push(...dr.reasons);
    duplicateOf = dr.duplicateOf;
    relatedTo = dr.relatedTo;
    await t.end(dr.reasons.length ? 'flagged' : 'done');
  }

  // ---------- Stage 7: Score and decide ----------
  await t.start('decide');
  const { majors, minors } = computeScore(reasons);
  const criticals = reasons.filter((r) => r.severity === 'Critical').length;
  const d = decideStatus(reasons, vr.stop, mr, inv);
  await t.msg(`Score ${d.score} = 100 − ${majors} Major × ${CONFIG.score.majorPenalty} − ${minors} Minor × ${CONFIG.score.minorPenalty}${criticals ? `; ${plural(criticals, 'Critical issue')} (always blocks)` : ''}`);
  await t.msg(`Rule: ${d.rule} → ${d.status}${d.review_list ? ` (${d.review_list} list)` : ''}${d.pending_status ? `; becomes ${d.pending_status} after manager approval` : ''}`, d.review_list || d.status === 'Rejected' ? 'error' : d.status === 'Approved' ? 'ok' : 'warn');
  if (d.status === 'Partially approved' || d.pending_status === 'Partially approved') await t.msg(`Approved ${inr(d.approved_amount)}, held ${inr(d.held_amount)}`, 'warn');

  const similarTo = vr.stop === 'impersonation' ? reasons.find((r) => r.code === 'VENDOR_IMPERSONATION')?.expected?.split(' · ')[0] ?? null : null;
  const dueDate = dueDateFor(inv, vr.vendor?.payment_terms);
  const action = nextAction(d, reasons, vr.stop, vr.vendor, similarTo, mr, dueDate);
  const email = await vendorEmail(d, reasons, vr.stop, vr.vendor, inv, md.company, mr);
  if (email) await t.msg(`Drafted ${email.kind === 'bank_verification' ? 'bank verification email' : email.kind === 'partial_note' ? 'partial-approval note' : 'vendor email'} to ${email.to_name ?? 'contact'} <${email.to_email ?? '—'}> (contact on record)`);
  const explanation = await explain(d, reasons, inv, vr.vendor?.legal_name ?? null);
  await t.msg('Explanation written from the reason codes (AI cannot change the decision)', 'ok');
  await t.end(d.review_list || d.status === 'Rejected' ? 'flagged' : 'done');

  const update = {
    status: d.status, review_list: d.review_list, pending_status: d.pending_status, score: d.score,
    is_scan: isScan, vendor_id: vr.vendor?.id ?? null,
    invoice_number: inv.invoice_number.value, invoice_number_norm: normalizeInvoiceNumber(inv.invoice_number.value) || null,
    invoice_date: inv.invoice_date.value && !isNaN(Date.parse(inv.invoice_date.value)) ? inv.invoice_date.value : null,
    due_date: dueDate, total_amount: inv.total.value,
    reason_codes: reasons, match_table: mr?.rows ?? null, matched_po: mr?.po?.po_number ?? null,
    explanation, next_action: action, vendor_email_draft: email,
    approved_amount: d.approved_amount, held_amount: d.held_amount,
    duplicate_of: duplicateOf ?? relatedTo, error: null, processed_at: new Date().toISOString(),
  };
  await t.flush(update);

  // Ledger moves only on approval (auto-approved here; otherwise on clerk/manager approval)
  if (FINAL_APPROVED.has(d.status)) {
    await applyLedger({ id, matched_po: update.matched_po, match_table: update.match_table, ledger_applied: row.ledger_applied });
    if (mr?.rows.length) await logLedgerMessage(t, mr);
  }
}

async function logLedgerMessage(t: Tracker, mr: MatchResult) {
  const decide = t.stages.find((s) => s.name === 'decide')!;
  const moved = mr.rows.filter((r) => r.po_line_no != null && r.approve_qty > 0).map((r) => `line ${r.po_line_no} +${qty(r.approve_qty)}`);
  if (!moved.length) return;
  decide.messages.push({ at: new Date().toISOString(), text: `Ledger updated on ${mr.po?.po_number}: ${moved.join(', ')} billed`, level: 'ok' });
  await t.flush();
}
