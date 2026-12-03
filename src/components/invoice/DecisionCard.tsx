'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, Check, Copy, Mail, Sparkles } from 'lucide-react';
import type { InvoiceDetail, InvoiceRecord } from '@/types';
import { date, inr } from '@/lib/format';
import { Badge, Button, Card, SeverityChip, StatusBadge, cx } from '../ui';
import { listTone } from '../status';

export function DecisionCard({ invoice, detail }: { invoice: InvoiceRecord; detail: InvoiceDetail | null }) {
  const scoreTone = invoice.score == null ? 'text-slate-400' : invoice.score >= 90 ? 'text-emerald-700' : invoice.score >= 70 ? 'text-amber-700' : 'text-red-700';
  const dup = detail?.duplicate_of ?? null;
  const partial = invoice.approved_amount != null && (invoice.held_amount ?? 0) > 0;
  const noChecks = invoice.status === "Couldn't read"; // nothing ran, so never show "every check passed"

  return (
    <Card padded={false} className="overflow-hidden">
      {/* Status + score */}
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Decision</div>
          <div className="mt-2"><StatusBadge status={invoice.status} list={invoice.review_list} size="lg" /></div>
          {invoice.review_list && (
            <div className="mt-2 text-xs text-slate-600">
              In the <Badge tone={listTone[invoice.review_list]}>{invoice.review_list}</Badge> review list
            </div>
          )}
          {invoice.reason_codes.some((r) => r.severity === 'Critical') && (
            <div className="mt-2 text-xs text-red-700">Critical issues block payment regardless of score.</div>
          )}
          {invoice.pending_status && (
            <div className="mt-2 text-xs text-violet-800">Becomes <strong>{invoice.pending_status}</strong> after manager approval.</div>
          )}
        </div>
        <div className="text-right">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Score</div>
          <div className={cx('num mt-1 text-3xl font-semibold leading-none', scoreTone)}>
            {invoice.score ?? '—'}<span className="text-base font-normal text-slate-400">/100</span>
          </div>
        </div>
      </div>

      {invoice.error && <div className="border-b border-slate-100 bg-slate-50 px-5 py-3 text-sm text-slate-700">{invoice.error}</div>}

      {/* Partial approval amounts */}
      {partial && (
        <div className="grid grid-cols-2 border-b border-slate-100">
          <div className="px-5 py-3">
            <div className="text-xs text-slate-500">Approved now</div>
            <div className="num text-lg font-semibold text-emerald-700">{inr(invoice.approved_amount)}</div>
          </div>
          <div className="border-l border-slate-100 px-5 py-3">
            <div className="text-xs text-slate-500">Held until delivery</div>
            <div className="num text-lg font-semibold text-amber-700">{inr(invoice.held_amount)}</div>
          </div>
        </div>
      )}

      {/* Next action */}
      {invoice.next_action && (
        <div className="flex gap-2.5 border-b border-slate-100 bg-slate-50/70 px-5 py-3">
          <ArrowRight className="mt-0.5 size-4 shrink-0 text-slate-500" aria-hidden />
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Next action</div>
            <p className="mt-0.5 text-sm font-medium text-slate-900">{invoice.next_action}</p>
          </div>
        </div>
      )}

      {/* Reason codes */}
      <div className="border-b border-slate-100 px-5 py-4">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Checks that fired{noChecks ? '' : ` (${invoice.reason_codes.length})`}
        </div>
        {noChecks ? (
          <p className="text-sm text-slate-600">No checks run — the invoice could not be read. Enter the fields in Review &amp; edit, then re-run checks.</p>
        ) : invoice.reason_codes.length === 0 ? (
          <p className="text-sm text-emerald-700">No issues — every check passed.</p>
        ) : (
          <ul className="space-y-2.5">
            {invoice.reason_codes.map((rc, i) => (
              <li key={i} className="rounded-lg border border-slate-200 p-3">
                <div className="flex items-start gap-2">
                  <SeverityChip severity={rc.severity} />
                  <p className="flex-1 text-sm text-slate-800">{rc.message}</p>
                </div>
                {(rc.expected || rc.found) && (
                  <dl className="mt-2 grid grid-cols-[70px_1fr] gap-x-2 gap-y-1 text-xs">
                    <dt className="text-slate-500">Expected</dt>
                    <dd className="num break-words text-slate-700">{rc.expected ?? '—'}</dd>
                    <dt className="text-slate-500">Found</dt>
                    <dd className="num break-words font-medium text-slate-900">{rc.found ?? '—'}</dd>
                  </dl>
                )}
                <div className="mt-1.5 font-mono text-[10.5px] text-slate-400">{rc.code} · stage: {rc.stage}</div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Duplicate comparison */}
      {invoice.duplicate_of && (
        <div className="border-b border-slate-100 px-5 py-4">
          <div className="mb-2 flex items-center justify-between">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Duplicate of</div>
            {dup && <Link href={`/invoices/${dup.id}`} className="text-xs font-medium text-blue-700 hover:underline">Open original →</Link>}
          </div>
          {dup ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="py-1 font-medium" />
                  <th className="py-1 font-medium">This invoice</th>
                  <th className="py-1 font-medium">Original</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <CompareRow label="File" a={invoice.file_name} b={dup.file_name} />
                <CompareRow label="Invoice no." a={invoice.invoice_number} b={dup.invoice_number} mono />
                <CompareRow label="Date" a={date(invoice.invoice_date)} b={date(dup.invoice_date)} />
                <CompareRow label="Total" a={inr(invoice.total_amount)} b={inr(dup.total_amount)} />
                <CompareRow label="Status" a={invoice.status} b={dup.status} />
              </tbody>
            </table>
          ) : (
            <Link href={`/invoices/${invoice.duplicate_of}`} className="text-sm text-blue-700 hover:underline">Open original invoice →</Link>
          )}
        </div>
      )}

      {/* AI explanation */}
      {invoice.explanation && (
        <div className="border-b border-slate-100 px-5 py-4">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <Sparkles className="size-3.5 text-violet-500" aria-hidden /> Explanation
          </div>
          <p className="text-sm leading-relaxed text-slate-700">{invoice.explanation}</p>
          <p className="mt-1.5 text-[11px] text-slate-400">Written by AI from the reason codes above. It cannot change the decision.</p>
        </div>
      )}

      {/* Vendor email */}
      {invoice.vendor_email_draft && <EmailDraft email={invoice.vendor_email_draft} />}
    </Card>
  );
}

function CompareRow({ label, a, b, mono }: { label: string; a: string | null; b: string | null; mono?: boolean }) {
  const same = (a ?? '') === (b ?? '');
  return (
    <tr>
      <td className="py-1.5 pr-2 text-slate-500">{label}</td>
      <td className={cx('num py-1.5 pr-2 text-slate-800', mono && 'font-mono')}>{a ?? '—'}</td>
      <td className={cx('num py-1.5 text-slate-800', mono && 'font-mono', same && 'text-red-700 font-medium')}>{b ?? '—'}</td>
    </tr>
  );
}

const EMAIL_KIND = { request: 'Request to vendor', bank_verification: 'Bank verification', partial_note: 'Partial approval note' } as const;

function EmailDraft({ email }: { email: NonNullable<InvoiceRecord['vendor_email_draft']> }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    const text = `To: ${email.to_name ?? ''} <${email.to_email ?? ''}>\nSubject: ${email.subject}\n\n${email.body}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard unavailable (insecure context); ignore
    }
  }
  return (
    <div className="px-5 py-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <Mail className="size-3.5" aria-hidden /> Vendor email draft · {EMAIL_KIND[email.kind]}
        </div>
        <Button size="sm" onClick={copy} aria-label="Copy email to clipboard">
          {copied ? <Check className="size-3.5 text-emerald-600" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <div className="rounded-lg border border-slate-200 bg-slate-50/60 text-sm">
        <div className="space-y-0.5 border-b border-slate-200 px-3 py-2 text-xs">
          <div><span className="inline-block w-14 text-slate-500">To</span><span className="text-slate-900">{email.to_name ?? '—'}</span> <span className="text-slate-500">&lt;{email.to_email ?? 'no contact on record'}&gt;</span></div>
          <div><span className="inline-block w-14 text-slate-500">Subject</span><span className="font-medium text-slate-900">{email.subject}</span></div>
        </div>
        <p className="whitespace-pre-wrap px-3 py-2.5 text-[13px] leading-relaxed text-slate-700">{email.body}</p>
      </div>
      <p className="mt-1.5 text-[11px] text-slate-500">Sent to the contact on record only — never to contact details printed on the invoice. Drafted, not sent.</p>
    </div>
  );
}
