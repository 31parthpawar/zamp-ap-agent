'use client';

// Vertical timeline of the 7 pipeline stages with streamed messages and expandable details.

import { useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Circle, Loader2, MinusCircle, XCircle } from 'lucide-react';
import type { CheckResult, ExtractedFieldKey, InvoiceRecord, MatchLineRow, StageMessage, StageState } from '@/types';
import { CONFIG } from '@/config';
import { date, duration, inr, num, time } from '@/lib/format';
import { Badge, ConfidenceBar, SeverityChip, cx } from '../ui';
import { DATE_FIELDS, FIELD_GROUPS, FIELD_LABELS, MONEY_FIELDS, currentFields } from './fields';

const ICON: Record<StageState['status'], { el: ReactNode; ring: string; label: string }> = {
  pending: { el: <Circle className="size-4 text-slate-300" />, ring: 'bg-white ring-slate-200', label: 'Pending' },
  running: { el: <Loader2 className="size-4 animate-spin text-blue-600" />, ring: 'bg-blue-50 ring-blue-300', label: 'Running' },
  done: { el: <CheckCircle2 className="size-4 text-emerald-600" />, ring: 'bg-emerald-50 ring-emerald-200', label: 'Done' },
  flagged: { el: <AlertTriangle className="size-4 text-orange-600" />, ring: 'bg-orange-50 ring-orange-300', label: 'Flagged' },
  skipped: { el: <MinusCircle className="size-4 text-slate-400" />, ring: 'bg-slate-50 ring-slate-200', label: 'Skipped' },
  failed: { el: <XCircle className="size-4 text-red-600" />, ring: 'bg-red-50 ring-red-300', label: 'Failed' },
};

const MSG_TONE: Record<StageMessage['level'], string> = {
  info: 'text-slate-600',
  ok: 'text-slate-700',
  warn: 'text-orange-800',
  error: 'text-red-700 font-medium',
};
const MSG_DOT: Record<StageMessage['level'], string> = {
  info: 'bg-slate-300',
  ok: 'bg-emerald-500',
  warn: 'bg-orange-500',
  error: 'bg-red-500',
};

export function StageTimeline({ invoice }: { invoice: InvoiceRecord }) {
  return (
    <ol className="relative">
      {invoice.stages.map((s, i) => (
        <StageRow key={s.name} stage={s} invoice={invoice} index={i} last={i === invoice.stages.length - 1} />
      ))}
    </ol>
  );
}

function hasDetails(stage: StageState, inv: InvoiceRecord) {
  if (stage.name === 'read') return !!inv.extracted;
  if (stage.name === 'match') return !!inv.match_table?.length || stage.checks.length > 0;
  return stage.checks.length > 0;
}

function StageRow({ stage, invoice, index, last }: { stage: StageState; invoice: InvoiceRecord; index: number; last: boolean }) {
  const [open, setOpen] = useState<boolean | null>(null);
  const details = hasDetails(stage, invoice) && (stage.status === 'done' || stage.status === 'flagged' || stage.status === 'failed' || stage.status === 'skipped');
  // Flagged stages (and a match with partial/failed lines) open by default; the clerk's toggle wins.
  const notClean = stage.name === 'match' && !!invoice.match_table?.some((r) => r.result !== 'Pass');
  const isOpen = details && (open ?? (stage.status === 'flagged' || notClean));
  const icon = ICON[stage.status];
  const dur = duration(stage.started_at, stage.ended_at);

  return (
    <li className="relative flex gap-4 pb-5">
      {!last && <span className="absolute left-[15px] top-8 bottom-0 w-px bg-slate-200" aria-hidden />}
      <span className={cx('relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full ring-1', icon.ring)} aria-label={icon.label}>
        {icon.el}
      </span>
      <div className="min-w-0 flex-1 pt-1">
        <div className="flex items-center gap-2">
          <span className="num text-xs text-slate-400">{index + 1}</span>
          <h3 className={cx('text-sm font-semibold', stage.status === 'pending' || stage.status === 'skipped' ? 'text-slate-400' : 'text-slate-900')}>{stage.label}</h3>
          {stage.name === 'read' && invoice.is_scan != null && <Badge tone={invoice.is_scan ? 'amber' : 'slate'}>{invoice.is_scan ? 'Scan' : 'Text PDF'}</Badge>}
          {stage.status === 'flagged' && <Badge tone="orange">Flagged</Badge>}
          {stage.status === 'skipped' && <Badge tone="slate">Skipped</Badge>}
          {stage.status === 'failed' && <Badge tone="red">Failed</Badge>}
          <span className="num ml-auto text-xs text-slate-400">{stage.status === 'running' ? 'running…' : dur}</span>
        </div>

        {stage.messages.length > 0 && (
          <ul className="mt-1.5 space-y-0.5">
            {stage.messages.map((m, j) => (
              <li key={j} className={cx('flex gap-2 rounded px-1 -mx-1 text-[13px] leading-relaxed animate-msg-in', MSG_TONE[m.level])}>
                <span className={cx('mt-[7px] size-1.5 shrink-0 rounded-full', MSG_DOT[m.level])} aria-hidden />
                <span className="flex-1">{m.text}</span>
                <span className="num shrink-0 pt-0.5 text-[11px] text-slate-400">{time(m.at)}</span>
              </li>
            ))}
          </ul>
        )}
        {stage.status === 'running' && stage.messages.length === 0 && <p className="mt-1.5 text-[13px] text-slate-400">Starting…</p>}

        {details && (
          <button type="button" onClick={() => setOpen(!isOpen)} aria-expanded={isOpen} className="mt-2 inline-flex items-center gap-1 rounded text-xs font-medium text-slate-500 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600">
            <ChevronDown className={cx('size-3.5 transition-transform', isOpen && 'rotate-180')} aria-hidden />
            {isOpen ? 'Hide details' : stage.name === 'read' ? 'Show extracted fields' : stage.name === 'match' ? 'Show line match' : `Show ${stage.checks.length} check${stage.checks.length === 1 ? '' : 's'}`}
          </button>
        )}
        {isOpen && (
          <div className="mt-2 animate-fade-in">
            {stage.name === 'read' && <ExtractedDetails invoice={invoice} />}
            {stage.name === 'match' && invoice.match_table && invoice.match_table.length > 0 && <MatchTable rows={invoice.match_table} />}
            {stage.name !== 'read' && stage.checks.length > 0 && <ChecksTable checks={stage.checks} />}
          </div>
        )}
      </div>
    </li>
  );
}

// ---------- Details ----------

const box = 'overflow-hidden rounded-lg border border-slate-200 bg-white';
const dth = 'px-2.5 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-wide text-slate-500';
const dtd = 'px-2.5 py-1.5 align-top';

export function ChecksTable({ checks }: { checks: CheckResult[] }) {
  return (
    <div className={cx(box, 'mt-2')}>
      <table className="w-full text-xs">
        <thead className="bg-slate-50">
          <tr><th className={dth}>Check</th><th className={dth}>Expected</th><th className={dth}>Found</th><th className={cx(dth, 'text-right')}>Result</th></tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {checks.map((c, i) => (
            <tr key={i} className={c.passed ? undefined : 'bg-orange-50/40'}>
              <td className={cx(dtd, 'font-medium text-slate-800')}>{c.name}</td>
              <td className={cx(dtd, 'text-slate-600')}>{c.expected ?? '—'}</td>
              <td className={cx(dtd, c.passed ? 'text-slate-600' : 'font-medium text-slate-900')}>{c.found ?? '—'}</td>
              <td className={cx(dtd, 'text-right')}>
                {c.passed ? <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="size-3.5" aria-hidden /> Pass</span> : c.severity ? <SeverityChip severity={c.severity} /> : <Badge tone="orange">Fail</Badge>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function fmtField(key: ExtractedFieldKey, v: unknown): string {
  if (v == null || v === '') return '—';
  if (MONEY_FIELDS.has(key) && typeof v === 'number') return inr(v);
  if (DATE_FIELDS.has(key) && typeof v === 'string') return date(v);
  return String(v);
}

function ExtractedDetails({ invoice }: { invoice: InvoiceRecord }) {
  const ex = currentFields(invoice);
  if (!ex) return null;
  return (
    <div className="space-y-3">
      {invoice.corrected && <p className="text-xs text-violet-700">Showing clerk-corrected values (edited fields have confidence 100%).</p>}
      <div className={cx(box, 'grid grid-cols-2 divide-x divide-slate-100')}>
        {[FIELD_GROUPS.slice(0, 3).flatMap((g) => g.keys), FIELD_GROUPS[3].keys].map((keys, col) => (
          <table key={col} className="w-full text-xs">
            <tbody className="divide-y divide-slate-100">
              {keys.map((k) => {
                const f = ex[k];
                const low = f.value != null && f.confidence < CONFIG.lowConfidence;
                return (
                  <tr key={k} className={low ? 'bg-amber-50' : undefined}>
                    <td className={cx(dtd, 'w-32 text-slate-500')}>{FIELD_LABELS[k]}</td>
                    <td className={cx(dtd, 'num break-all font-medium text-slate-800')}>{fmtField(k, f.value)}</td>
                    <td className={cx(dtd, 'w-28 text-right')}>{f.value != null && <ConfidenceBar value={f.confidence} low={CONFIG.lowConfidence} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ))}
      </div>
      <div className={box}>
        <table className="w-full text-xs">
          <thead className="bg-slate-50">
            <tr>
              <th className={dth}>#</th><th className={dth}>Description</th><th className={dth}>HSN</th>
              <th className={cx(dth, 'text-right')}>Qty</th><th className={cx(dth, 'text-right')}>Rate</th><th className={cx(dth, 'text-right')}>Amount</th><th className={cx(dth, 'text-right')}>Confidence</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {ex.lines.map((l, i) => (
              <tr key={i} className={l.confidence < CONFIG.lowConfidence ? 'bg-amber-50' : undefined}>
                <td className={cx(dtd, 'num text-slate-400')}>{i + 1}</td>
                <td className={cx(dtd, 'text-slate-800')}>{l.description ?? '—'}</td>
                <td className={cx(dtd, 'font-mono text-slate-600')}>{l.hsn ?? <span className="text-orange-600">missing</span>}</td>
                <td className={cx(dtd, 'num text-right')}>{num(l.qty)} {l.unit}</td>
                <td className={cx(dtd, 'num text-right')}>{inr(l.rate)}</td>
                <td className={cx(dtd, 'num text-right font-medium')}>{inr(l.amount)}</td>
                <td className={cx(dtd, 'text-right')}><ConfidenceBar value={l.confidence} low={CONFIG.lowConfidence} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function MatchTable({ rows }: { rows: MatchLineRow[] }) {
  return (
    <div className={cx(box, 'overflow-x-auto')}>
      <table className="w-full text-xs">
        <thead className="bg-slate-50">
          <tr>
            <th className={dth}>Line</th>
            <th className={dth}>Description</th>
            <th className={cx(dth, 'text-right')}>Ordered</th>
            <th className={cx(dth, 'text-right')} title="Received (accepted) across all GRNs">Received (acc.)</th>
            <th className={cx(dth, 'text-right')}>Already billed</th>
            <th className={cx(dth, 'text-right')} title="Σ accepted − already billed">Billable now</th>
            <th className={cx(dth, 'text-right')}>Invoiced</th>
            <th className={cx(dth, 'text-right')}>Rate inv / PO</th>
            <th className={dth}>Result</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => {
            const over = r.invoiced != null && r.billable_now != null && r.invoiced > r.billable_now;
            const rateDiff = r.invoice_rate != null && r.po_rate != null && Math.abs(r.invoice_rate - r.po_rate) > 0.001;
            return (
              <tr key={r.invoice_line} className={r.severity ? 'bg-orange-50/40' : undefined}>
                <td className={cx(dtd, 'num text-slate-500')}>{r.invoice_line}{r.po_line_no != null && <span className="text-slate-400"> → PO L{r.po_line_no}</span>}</td>
                <td className={cx(dtd, 'max-w-[180px] text-slate-800')}>
                  {r.description ?? '—'}
                  {r.hsn && <span className="block font-mono text-[10.5px] text-slate-400">HSN {r.hsn}</span>}
                </td>
                <td className={cx(dtd, 'num text-right')}>{num(r.ordered)}</td>
                <td className={cx(dtd, 'num text-right')}>{num(r.received_accepted)}</td>
                <td className={cx(dtd, 'num text-right')}>{num(r.already_billed)}</td>
                <td className={cx(dtd, 'num text-right font-semibold')}>{num(r.billable_now)}</td>
                <td className={cx(dtd, 'num text-right', over ? 'font-semibold text-orange-700' : 'font-medium')}>{num(r.invoiced)}</td>
                <td className={cx(dtd, 'num whitespace-nowrap text-right', rateDiff && 'font-semibold text-orange-700')}>
                  {inr(r.invoice_rate)}<span className="text-slate-400"> / {inr(r.po_rate)}</span>
                </td>
                <td className={dtd}>
                  <span className="inline-flex flex-wrap items-center gap-1">
                    {r.severity ? <SeverityChip severity={r.severity} /> : r.result === 'Pass' ? <CheckCircle2 className="size-3.5 text-emerald-600" aria-hidden /> : null}
                    <span className={r.result === 'Pass' ? 'text-emerald-700' : 'text-slate-800'}>{r.result}</span>
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
