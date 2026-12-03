'use client';

// Review & edit: PDF on the left, editable extracted fields on the right, clerk actions.
// Saving sends only changed scalar fields (and all lines if any line changed); checks re-run from stage 4.

import { useMemo, useState } from 'react';
import { AlertTriangle, BadgeCheck, Check, Plus, RefreshCw, Save, ShieldAlert, Tag, Trash2, X } from 'lucide-react';
import type { EditRequest, ExtractedFieldKey, ExtractedLine, InvoiceDetail, InvoiceRecord } from '@/types';
import { approveInvoice, editInvoice, managerApprove, overrideInvoice, rejectInvoice, rerunChecks, saveAlias, isFinal } from '@/lib/api';
import { CONFIG } from '@/config';
import { useApp } from '../Shell';
import { Button, Modal, cx, inputClass } from '../ui';
import { FIELD_GROUPS, FIELD_LABELS, NUMERIC_FIELDS, currentFields, flaggedFields } from './fields';

type LineDraft = Record<'description' | 'hsn' | 'qty' | 'unit' | 'rate' | 'amount', string>;
const LINE_KEYS: (keyof LineDraft)[] = ['description', 'hsn', 'qty', 'unit', 'rate', 'amount'];
const LINE_NUMERIC = new Set(['qty', 'rate', 'amount']);

const str = (v: unknown) => (v == null ? '' : String(v));
const toLineDraft = (l: ExtractedLine): LineDraft => ({ description: str(l.description), hsn: str(l.hsn), qty: str(l.qty), unit: str(l.unit), rate: str(l.rate), amount: str(l.amount) });

function parseNum(s: string): number | null {
  const t = s.replace(/[₹,\s]/g, '');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

export function ReviewPanel({ invoice, detail, onUpdated }: { invoice: InvoiceRecord; detail: InvoiceDetail | null; onUpdated: (inv: InvoiceRecord) => void }) {
  const ex = currentFields(invoice);
  const pdfUrl = detail?.pdf_url ?? null;

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="h-[calc(100vh-150px)] min-h-[640px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100 xl:sticky xl:top-20">
        {pdfUrl ? (
          <iframe src={pdfUrl} title={`PDF of ${invoice.file_name}`} className="size-full" />
        ) : (
          <div className="flex size-full items-center justify-center text-sm text-slate-500">No PDF available.</div>
        )}
      </div>
      <div>
        {ex ? (
          // Re-mount the form whenever the underlying data changes so drafts start from fresh values.
          <EditForm key={`${invoice.id}:${JSON.stringify(ex)}`} invoice={invoice} onUpdated={onUpdated} />
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
            {isFinal(invoice.status) ? 'No fields were extracted. Manual entry starts from an empty form after the backend supports it.' : 'Fields appear here once the invoice has been read.'}
          </div>
        )}
      </div>
    </div>
  );
}

function EditForm({ invoice, onUpdated }: { invoice: InvoiceRecord; onUpdated: (inv: InvoiceRecord) => void }) {
  const { toast, refresh } = useApp();
  const ex = currentFields(invoice)!;
  const flagged = useMemo(() => flaggedFields(invoice), [invoice]);
  const initial = useMemo(() => {
    const o = {} as Record<ExtractedFieldKey, string>;
    for (const k of Object.keys(FIELD_LABELS) as ExtractedFieldKey[]) o[k] = str(ex[k].value);
    return o;
  }, [ex]);
  const initialLines = useMemo(() => ex.lines.map(toLineDraft), [ex]);

  const [values, setValues] = useState(initial);
  const [lines, setLines] = useState<LineDraft[]>(initialLines);
  const [busy, setBusy] = useState<string | null>(null);
  const [reasonFor, setReasonFor] = useState<'override' | 'reject' | null>(null);
  const [reason, setReason] = useState('');

  const changedKeys = (Object.keys(values) as ExtractedFieldKey[]).filter((k) => values[k].trim() !== initial[k].trim());
  const linesChanged = JSON.stringify(lines) !== JSON.stringify(initialLines);
  const dirty = changedKeys.length > 0 || linesChanged;
  const live = !isFinal(invoice.status);
  const linesFlagged = [...flagged.keys()].some((k) => k.startsWith('line'));

  async function run(label: string, fn: () => Promise<InvoiceRecord>, okMsg: string) {
    setBusy(label);
    try {
      const inv = await fn();
      onUpdated(inv);
      void refresh();
      toast(okMsg);
      return true;
    } catch (e) {
      toast((e as Error).message, 'error');
      return false;
    } finally {
      setBusy(null);
    }
  }

  function buildEdit(): EditRequest | string {
    const body: EditRequest = {};
    if (changedKeys.length) {
      body.fields = {};
      for (const k of changedKeys) {
        const raw = values[k].trim();
        if (NUMERIC_FIELDS.has(k)) {
          const n = parseNum(raw);
          if (Number.isNaN(n)) return `${FIELD_LABELS[k]} must be a number`;
          body.fields[k] = n;
        } else body.fields[k] = raw === '' ? null : raw;
      }
    }
    if (linesChanged) {
      const out: ExtractedLine[] = [];
      for (const [i, l] of lines.entries()) {
        const nums: Record<string, number | null> = {};
        for (const k of ['qty', 'rate', 'amount'] as const) {
          const n = parseNum(l[k]);
          if (Number.isNaN(n)) return `Line ${i + 1}: ${k} must be a number`;
          nums[k] = n;
        }
        const orig = ex.lines[i];
        const same = orig && JSON.stringify(toLineDraft(orig)) === JSON.stringify(l);
        out.push({ description: l.description.trim() || null, hsn: l.hsn.trim() || null, unit: l.unit.trim() || null, qty: nums.qty, rate: nums.rate, amount: nums.amount, confidence: same ? orig.confidence : 1 });
      }
      body.lines = out;
    }
    return body;
  }

  async function save() {
    const body = buildEdit();
    if (typeof body === 'string') {
      toast(body, 'error');
      return;
    }
    await run('save', () => editInvoice(invoice.id, body), 'Saved — checks re-ran from Validate');
  }

  async function submitReason() {
    if (!reason.trim() || !reasonFor) return;
    const ok = reasonFor === 'override'
      ? await run('override', () => overrideInvoice(invoice.id, reason.trim()), 'Override recorded in the audit log')
      : await run('reject', () => rejectInvoice(invoice.id, reason.trim()), 'Invoice rejected');
    if (ok) {
      setReasonFor(null);
      setReason('');
    }
  }

  const critical = invoice.review_list === 'Critical' || invoice.reason_codes.some((r) => r.severity === 'Critical');
  const settled = ['Approved', 'Approved with note', 'Partially approved'].includes(invoice.status);
  const canApprove = !live && !critical && !settled && invoice.status !== 'Rejected' && invoice.status !== 'Awaiting manager approval';
  const hasAliasCode = invoice.reason_codes.some((r) => r.code === 'VENDOR_NAME_VARIANT');

  return (
    <div className="space-y-4">
      {/* Actions */}
      <div className="sticky top-14 z-20 -mx-1 rounded-xl border border-slate-200 bg-white/95 p-3 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={save} disabled={!dirty || live} loading={busy === 'save'}>
            <Save className="size-3.5" aria-hidden /> Save &amp; re-run checks
          </Button>
          <Button onClick={() => run('rerun', () => rerunChecks(invoice.id), 'Checks re-ran')} disabled={live} loading={busy === 'rerun'}>
            <RefreshCw className="size-3.5" aria-hidden /> Re-run checks
          </Button>
          <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden />
          <Button variant="success" onClick={() => run('approve', () => approveInvoice(invoice.id), 'Invoice approved')} disabled={!canApprove || dirty} loading={busy === 'approve'}
            title={critical ? 'Critical issues block approval — use Override with a reason' : dirty ? 'Save your edits first' : undefined}>
            <Check className="size-3.5" aria-hidden /> Approve
          </Button>
          <Button onClick={() => setReasonFor('override')} disabled={live || settled}>
            <ShieldAlert className="size-3.5" aria-hidden /> Override
          </Button>
          <Button variant="danger" onClick={() => setReasonFor('reject')} disabled={live || invoice.status === 'Rejected'}>
            <X className="size-3.5" aria-hidden /> Reject
          </Button>
          {invoice.status === 'Awaiting manager approval' && (
            <Button variant="violet" onClick={() => run('manager', () => managerApprove(invoice.id), 'Manager approval recorded')} loading={busy === 'manager'}>
              <BadgeCheck className="size-3.5" aria-hidden /> Manager approve
            </Button>
          )}
          {hasAliasCode && (
            <Button onClick={() => run('alias', () => saveAlias(invoice.id), 'Name saved as a vendor alias')} loading={busy === 'alias'}>
              <Tag className="size-3.5" aria-hidden /> Save name as alias
            </Button>
          )}
        </div>
        {dirty && <p className="mt-2 text-xs text-blue-700">{changedKeys.length + (linesChanged ? 1 : 0)} unsaved change{changedKeys.length + (linesChanged ? 1 : 0) > 1 ? 's' : ''}. Saving re-runs checks from stage 4 (never re-reads the PDF) and logs every edit.</p>}
        {live && <p className="mt-2 text-xs text-slate-500">Actions are available once processing finishes.</p>}
      </div>

      {flagged.size > 0 && (
        <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{flagged.size} field{flagged.size > 1 ? 's' : ''} highlighted — verify against the PDF before approving.</span>
        </div>
      )}

      {/* Scalar fields */}
      {FIELD_GROUPS.map((g) => (
        <fieldset key={g.title} className="rounded-xl border border-slate-200 bg-white p-4">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{g.title}</legend>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            {g.keys.map((k) => {
              const note = flagged.get(k);
              const changed = values[k].trim() !== initial[k].trim();
              return (
                <label key={k} className={cx('block', (k === 'vendor_address' || k === 'vendor_name') && 'col-span-2')}>
                  <span className="mb-1 flex items-center justify-between text-xs font-medium text-slate-600">
                    {FIELD_LABELS[k]}
                    <span className="num font-normal text-slate-400">{ex[k].value != null && `${Math.round(ex[k].confidence * 100)}%`}</span>
                  </span>
                  <input
                    value={values[k]}
                    onChange={(e) => setValues({ ...values, [k]: e.target.value })}
                    disabled={live}
                    inputMode={NUMERIC_FIELDS.has(k) ? 'decimal' : undefined}
                    className={cx(inputClass, 'num', note && 'border-amber-400 bg-amber-50 ring-2 ring-amber-200', changed && 'border-blue-500 bg-blue-50/40')}
                    aria-describedby={note ? `${k}-note` : undefined}
                  />
                  {note && (
                    <span id={`${k}-note`} className="mt-1 flex gap-1 text-[11px] leading-snug text-amber-800">
                      <AlertTriangle className="mt-px size-3 shrink-0" aria-hidden /> Verify this field · {note}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}

      {/* Line items */}
      <fieldset className={cx('rounded-xl border bg-white p-4', linesFlagged ? 'border-amber-300' : 'border-slate-200')}>
        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Line items</legend>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wide text-slate-500">
                <th className="pb-1 pr-1 font-semibold">Description</th>
                <th className="w-24 pb-1 pr-1 font-semibold">HSN</th>
                <th className="w-16 pb-1 pr-1 font-semibold">Qty</th>
                <th className="w-14 pb-1 pr-1 font-semibold">Unit</th>
                <th className="w-20 pb-1 pr-1 font-semibold">Rate</th>
                <th className="w-24 pb-1 pr-1 font-semibold">Amount</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const lowConf = ex.lines[i] && ex.lines[i].confidence < CONFIG.lowConfidence;
                return (
                  <tr key={i}>
                    {LINE_KEYS.map((k) => (
                      <td key={k} className="py-0.5 pr-1">
                        <input
                          value={l[k]}
                          disabled={live}
                          aria-label={`Line ${i + 1} ${k}`}
                          inputMode={LINE_NUMERIC.has(k) ? 'decimal' : undefined}
                          onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))}
                          className={cx(inputClass, 'num h-8 px-2 text-xs', LINE_NUMERIC.has(k) && 'text-right', (lowConf || (k === 'hsn' && !l.hsn)) && 'border-amber-400 bg-amber-50')}
                        />
                      </td>
                    ))}
                    <td>
                      <button type="button" disabled={live} onClick={() => setLines(lines.filter((_, j) => j !== i))} className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Remove line ${i + 1}`}>
                        <Trash2 className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Button size="sm" variant="ghost" className="mt-2" disabled={live} onClick={() => setLines([...lines, { description: '', hsn: '', qty: '', unit: '', rate: '', amount: '' }])}>
          <Plus className="size-3.5" aria-hidden /> Add line
        </Button>
      </fieldset>

      <Modal
        open={reasonFor !== null}
        onClose={() => setReasonFor(null)}
        title={reasonFor === 'override' ? 'Override the decision' : 'Reject invoice'}
        footer={
          <>
            <Button onClick={() => setReasonFor(null)}>Cancel</Button>
            <Button variant={reasonFor === 'override' ? 'primary' : 'danger'} onClick={submitReason} disabled={!reason.trim()} loading={busy === reasonFor}>
              {reasonFor === 'override' ? 'Override and approve' : 'Reject invoice'}
            </Button>
          </>
        }
      >
        <p className="mb-3">
          {reasonFor === 'override'
            ? 'Overriding approves this invoice despite the checks that fired. A reason is required and is recorded in the audit log.'
            : 'The invoice will be marked Rejected. A reason is required and is recorded in the audit log.'}
        </p>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-600">Reason (required)</span>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} className={cx(inputClass, 'h-auto py-2')} placeholder={reasonFor === 'override' ? 'e.g. Vendor confirmed new bank account by phone with Karthik on 03 Dec' : 'e.g. Duplicate of INV-0042'} />
        </label>
      </Modal>
    </div>
  );
}
