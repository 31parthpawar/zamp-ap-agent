'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import type { InvoiceRecord, ReviewList } from '@/types';
import { useApp } from '@/components/Shell';
import { vendorName } from '@/components/InvoiceTable';
import { listTone } from '@/components/status';
import { Card, Empty, Loading, PageHeader, ScorePill, SeverityChip, Tabs, cx, td, th } from '@/components/ui';
import { age, date, daysSince, inr } from '@/lib/format';

const LISTS: { id: ReviewList; hint: string }[] = [
  { id: 'Critical', hint: 'Fraud or money-loss risk: bank mismatch, impersonation. Always blocks payment.' },
  { id: 'Major', hint: 'Rule failures that need a clerk: missing PO, GST errors, maths, PO mismatch.' },
  { id: 'Low score', hint: 'No single blocker, but enough Minor issues to score below 70.' },
];

const SEV_ORDER = { Critical: 0, Major: 1, Minor: 2, Info: 3 } as const;

function topReason(inv: InvoiceRecord) {
  return [...inv.reason_codes].sort((a, b) => SEV_ORDER[a.severity] - SEV_ORDER[b.severity])[0] ?? null;
}

export default function ReviewPage() {
  const { invoices } = useApp();
  const router = useRouter();
  const [tab, setTab] = useState<ReviewList>('Critical');

  const byList = useMemo(() => {
    const out: Record<ReviewList, InvoiceRecord[]> = { Critical: [], Major: [], 'Low score': [] };
    for (const i of invoices ?? []) if (i.status === 'Needs review' && i.review_list) out[i.review_list].push(i);
    // Lowest score first, then earliest due date.
    for (const k of Object.keys(out) as ReviewList[]) {
      out[k].sort((a, b) => (a.score ?? 0) - (b.score ?? 0) || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'));
    }
    return out;
  }, [invoices]);

  const rows = byList[tab];

  return (
    <>
      <PageHeader title="Review" subtitle="Invoices held for a clerk, by severity. Sorted by score (lowest first), then due date." />
      <Tabs<ReviewList> value={tab} onChange={setTab} tabs={LISTS.map((l) => ({ id: l.id, label: l.id, count: byList[l.id].length, tone: listTone[l.id] }))} />
      <p className="mt-3 text-xs text-slate-500">{LISTS.find((l) => l.id === tab)!.hint}</p>
      <Card className="mt-3" padded={false}>
        {!invoices ? (
          <div className="px-5"><Loading /></div>
        ) : rows.length === 0 ? (
          <div className="p-5"><Empty>Nothing in the {tab} list.</Empty></div>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70">
              <tr>
                <th className={th}>Vendor</th>
                <th className={th}>Invoice no.</th>
                <th className={cx(th, 'text-right')}>Total</th>
                <th className={cx(th, 'text-right')}>Score</th>
                <th className={th}>Top reason</th>
                <th className={th}>Due</th>
                <th className={cx(th, 'text-right')}>Age</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((inv) => {
                const r = topReason(inv);
                const dueIn = daysSince(inv.due_date);
                return (
                  <tr key={inv.id} className="cursor-pointer hover:bg-slate-50" onClick={() => router.push(`/invoices/${inv.id}`)}>
                    <td className={td}>
                      <Link href={`/invoices/${inv.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-slate-900 hover:text-blue-700 hover:underline">
                        {vendorName(inv) ?? inv.file_name}
                      </Link>
                      <div className="text-xs text-slate-400">{inv.file_name}</div>
                    </td>
                    <td className={cx(td, 'whitespace-nowrap font-mono text-xs text-slate-700')}>{inv.invoice_number ?? '—'}</td>
                    <td className={cx(td, 'num text-right')}>{inr(inv.total_amount)}</td>
                    <td className={cx(td, 'text-right')}><ScorePill score={inv.score} /></td>
                    <td className={cx(td, 'max-w-[380px]')}>
                      {r ? (
                        <div className="flex items-start gap-2">
                          <SeverityChip severity={r.severity} />
                          <span className="line-clamp-2 text-slate-700">{r.message}</span>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                      {inv.reason_codes.length > 1 && <div className="mt-0.5 pl-1 text-xs text-slate-400">+{inv.reason_codes.length - 1} more</div>}
                    </td>
                    <td className={cx(td, 'num whitespace-nowrap')}>
                      {date(inv.due_date)}
                      {dueIn != null && dueIn > 0 && <div className="text-xs font-medium text-red-700">overdue</div>}
                    </td>
                    <td className={cx(td, 'num text-right text-slate-500')}>{age(inv.processed_at ?? inv.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
