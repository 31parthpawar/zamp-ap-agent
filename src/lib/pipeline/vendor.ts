// Stage 3 — Vendor and bank check. Pure function: inputs → findings. No I/O.
import { CONFIG, GST_STATE_CODES } from '@/config';
import { cleanAccount, cleanGstin, normalizeVendorName, similarity, validateGstinFormat } from '@/lib/rules/normalize';
import type { CheckResult, ExtractedInvoice, ReasonCode, Vendor, VendorBankAccount } from '@/types';
import type { MasterData } from '@/lib/server/data';
import { mask } from './fmt';

export type StopKind = 'impersonation' | 'unknown_vendor' | 'deactivated';

export interface VendorResult {
  vendor: Vendor | null;
  stop: StopKind | null;
  reasons: ReasonCode[];
  checks: CheckResult[];
  messages: { text: string; level: 'info' | 'ok' | 'warn' | 'error' }[];
  bankBlocked: boolean;
  nameVariant: string | null; // invoice name to offer as alias
}

/** Best name match across legal names + aliases. */
function bestNameMatch(name: string, vendors: Vendor[]) {
  const n = normalizeVendorName(name);
  let best: { vendor: Vendor; score: number; matched: string } | null = null;
  for (const v of vendors) {
    for (const cand of [v.legal_name, ...(v.aliases ?? [])]) {
      const score = similarity(n, normalizeVendorName(cand));
      if (!best || score > best.score) best = { vendor: v, score, matched: cand };
    }
  }
  return best;
}

const pctStr = (s: number) => `${Math.round(s * 100)}%`;

export function checkVendor(inv: ExtractedInvoice, md: MasterData): VendorResult {
  const r: VendorResult = { vendor: null, stop: null, reasons: [], checks: [], messages: [], bankBlocked: false, nameVariant: null };
  const say = (text: string, level: VendorResult['messages'][0]['level'] = 'info') => r.messages.push({ text, level });
  const reason = (rc: Omit<ReasonCode, 'stage'>) => r.reasons.push({ ...rc, stage: 'vendor' });

  const name = inv.vendor_name.value ?? '';
  const gstin = cleanGstin(inv.vendor_gstin.value);

  // GSTIN format
  if (gstin) {
    const fmt = validateGstinFormat(gstin);
    r.checks.push({ name: 'GSTIN format', passed: fmt.valid, severity: fmt.valid ? null : 'Major', expected: '15 chars: state code + PAN + entity + Z + check', found: gstin });
    if (fmt.valid) say(`GSTIN ${gstin} format valid (state ${gstin.slice(0, 2)} – ${GST_STATE_CODES[gstin.slice(0, 2)]})`, 'ok');
    else {
      say(`GSTIN ${gstin} is not a valid format: ${fmt.reason}`, 'warn');
      reason({ code: 'GSTIN_INVALID', severity: 'Major', message: `Vendor GSTIN format is invalid (${fmt.reason}).`, expected: '15-character GSTIN', found: gstin, field: 'vendor_gstin' });
    }
  }

  const byGstin = gstin ? md.vendors.find((v) => cleanGstin(v.gstin) === gstin) ?? null : null;
  const best = name ? bestNameMatch(name, md.vendors) : null;

  if (byGstin) {
    r.vendor = byGstin;
    say(`GSTIN on record → ${byGstin.legal_name} (${byGstin.id})`, 'ok');
    if (byGstin.status === 'deactivated') {
      r.stop = 'deactivated';
      r.checks.push({ name: 'Vendor active', passed: false, severity: 'Critical', expected: 'active', found: 'deactivated' });
      reason({ code: 'VENDOR_DEACTIVATED', severity: 'Critical', message: `${byGstin.legal_name} is deactivated — invoices from this vendor are not accepted.`, expected: 'active vendor', found: 'deactivated' });
      say(`${byGstin.legal_name} is deactivated — stopping`, 'error');
      return r;
    }
    // Name vs record
    const n = normalizeVendorName(name);
    const names = [byGstin.legal_name, ...(byGstin.aliases ?? [])].map(normalizeVendorName);
    const sim = Math.max(...names.map((x) => similarity(n, x)));
    if (names.includes(n)) {
      r.checks.push({ name: 'Vendor name matches record', passed: true, expected: byGstin.legal_name, found: name });
      say(`Name "${name}" matches the record`, 'ok');
    } else if (n && (sim >= CONFIG.nameVariantThreshold || names.some((x) => x.includes(n) || n.includes(x)))) {
      r.nameVariant = name;
      r.checks.push({ name: 'Vendor name matches record', passed: false, severity: 'Minor', expected: byGstin.legal_name, found: name });
      reason({ code: 'VENDOR_NAME_VARIANT', severity: 'Minor', message: `Vendor name differs slightly from the record (${pctStr(sim)} similar); GSTIN matches. Can be saved as an alias.`, expected: byGstin.legal_name, found: name, field: 'vendor_name' });
      say(`Name "${name}" differs slightly from "${byGstin.legal_name}" (${pctStr(sim)}) — GSTIN matches, offer to save alias`, 'warn');
    } else {
      r.checks.push({ name: 'Vendor name matches record', passed: false, severity: 'Major', expected: byGstin.legal_name, found: name || '—' });
      reason({ code: 'VENDOR_NAME_MISMATCH', severity: 'Major', message: `GSTIN belongs to ${byGstin.legal_name}, but the invoice is in a completely different name.`, expected: byGstin.legal_name, found: name || '—', field: 'vendor_name' });
      say(`GSTIN belongs to ${byGstin.legal_name} but invoice name is "${name || '—'}" (${pctStr(sim)} similar)`, 'error');
    }
  } else if (gstin) {
    // GSTIN not on record
    say(`GSTIN ${gstin} not found in vendor master`, 'warn');
    if (best && best.score >= CONFIG.nameSimilarityThreshold) {
      r.stop = 'impersonation';
      const lowConf = inv.vendor_gstin.confidence < CONFIG.lowConfidence;
      r.checks.push({ name: 'Look-alike vendor', passed: false, severity: 'Critical', expected: `${best.vendor.legal_name} (${best.vendor.gstin})`, found: `${name} (${gstin})` });
      reason({
        code: 'VENDOR_IMPERSONATION', severity: 'Critical',
        message: `Name is ${pctStr(best.score)} similar to known vendor ${best.vendor.legal_name}, but the GSTIN is not on record — possible impersonation.${lowConf ? ' GSTIN may be misread — verify the field first.' : ''}`,
        expected: `${best.vendor.legal_name} · ${best.vendor.gstin}`, found: `${name} · ${gstin}`, field: 'vendor_gstin',
      });
      say(`"${name}" is ${pctStr(best.score)} similar to ${best.vendor.legal_name} (GSTIN ${best.vendor.gstin}) — possible impersonation. Stopping.`, 'error');
      return r;
    }
    r.stop = 'unknown_vendor';
    r.checks.push({ name: 'Vendor on record', passed: false, severity: 'Critical', expected: 'known vendor', found: `${name || '—'} (${gstin})` });
    reason({ code: 'VENDOR_UNKNOWN', severity: 'Critical', message: `Vendor "${name || '—'}" (GSTIN ${gstin}) is not on record. Onboard the vendor before processing.`, expected: 'vendor on record', found: `${name || '—'} · ${gstin}` });
    say(`No vendor on record with this GSTIN or a similar name${best ? ` (closest: ${best.vendor.legal_name}, ${pctStr(best.score)})` : ''} — rejecting, offer onboarding`, 'error');
    return r;
  } else {
    // GSTIN missing on invoice
    say('No vendor GSTIN on the invoice', 'warn');
    const exact = best && best.score >= CONFIG.nameSimilarityThreshold ? best : null;
    if (!exact) {
      r.stop = 'unknown_vendor';
      reason({ code: 'VENDOR_UNKNOWN', severity: 'Critical', message: `No GSTIN and vendor "${name || '—'}" is not on record. Onboard the vendor before processing.`, expected: 'vendor on record', found: name || '—' });
      say(`Vendor "${name || '—'}" not on record — rejecting, offer onboarding`, 'error');
      return r;
    }
    r.vendor = exact.vendor;
    r.checks.push({ name: 'Vendor GSTIN present', passed: false, severity: 'Major', expected: exact.vendor.gstin, found: '—' });
    reason({ code: 'GSTIN_MISSING', severity: 'Major', message: `Vendor GSTIN missing on invoice; name matches ${exact.vendor.legal_name}.`, expected: exact.vendor.gstin, found: null, field: 'vendor_gstin' });
    say(`Name matches ${exact.vendor.legal_name} (${pctStr(exact.score)}) — GSTIN missing (Major)`, 'warn');
    if (exact.vendor.status === 'deactivated') {
      r.stop = 'deactivated';
      reason({ code: 'VENDOR_DEACTIVATED', severity: 'Critical', message: `${exact.vendor.legal_name} is deactivated.`, expected: 'active vendor', found: 'deactivated' });
      return r;
    }
  }

  // ---------- Bank check (vendor loaded) ----------
  const v = r.vendor!;
  const accounts: VendorBankAccount[] = md.banks.filter((b) => b.vendor_id === v.id);
  const primary = accounts.find((b) => b.is_primary) ?? accounts[0];
  const acct = cleanAccount(inv.vendor_bank_account.value);
  const ifsc = cleanAccount(inv.vendor_ifsc.value);
  if (!acct) {
    r.checks.push({ name: 'Bank account', passed: false, severity: 'Minor', expected: primary ? `${mask(primary.account_number)} / ${primary.ifsc}` : 'on record', found: '—' });
    reason({ code: 'BANK_MISSING', severity: 'Minor', message: `No bank details on the invoice — pay to the primary account on record${primary ? ` (${mask(primary.account_number)})` : ''}.`, expected: primary ? `${mask(primary.account_number)} / ${primary.ifsc}` : null, found: null, field: 'vendor_bank_account' });
    say(`No bank details on invoice — will pay to primary account on record ${primary ? mask(primary.account_number) : ''}`, 'warn');
    return r;
  }
  const match = accounts.find((b) => cleanAccount(b.account_number) === acct && (!ifsc || cleanAccount(b.ifsc) === ifsc));
  const expected = accounts.map((b) => `${mask(b.account_number)} / ${b.ifsc}`).join(', ') || 'none on record';
  const found = `${mask(acct)} / ${ifsc || '—'}`;
  if (match) {
    r.checks.push({ name: 'Bank account approved', passed: true, expected, found });
    say(`Bank account ${mask(acct)} / ${ifsc || '—'} matches ${match.is_primary ? 'primary' : 'an approved'} account on record (${match.bank_name ?? match.ifsc})`, 'ok');
  } else {
    r.bankBlocked = true;
    const sameAcct = accounts.find((b) => cleanAccount(b.account_number) === acct);
    const lowConf = Math.min(inv.vendor_bank_account.confidence, inv.vendor_ifsc.value ? inv.vendor_ifsc.confidence : 1) < CONFIG.lowConfidence;
    const what = sameAcct ? `IFSC ${ifsc} differs from record (${sameAcct.ifsc})` : `account ${mask(acct)} is not on record`;
    r.checks.push({ name: 'Bank account approved', passed: false, severity: 'Critical', expected, found });
    reason({
      code: 'BANK_MISMATCH', severity: 'Critical',
      message: `Bank details on the invoice do not match an approved account (${what}) — possible payment fraud. Payment blocked.${lowConf ? ' May be misread — verify the field first.' : ''}`,
      expected, found, field: sameAcct ? 'vendor_ifsc' : 'vendor_bank_account',
    });
    say(`Bank ${what} — possible payment fraud. Payment blocked; continuing checks for the full picture.${lowConf ? ' (Low read confidence — may be misread.)' : ''}`, 'error');
  }
  return r;
}
