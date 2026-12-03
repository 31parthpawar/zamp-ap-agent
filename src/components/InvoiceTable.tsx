'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FileText, ScanLine } from 'lucide-react';
import type { InvoiceRecord } from '@/types';
import { age, inr } from '@/lib/format';
import { Empty, ScorePill, StatusBadge, cx, td, th } from './ui';

export function vendorName(inv: InvoiceRecord): string | null {
  return (inv.corrected ?? inv.extracted)?.vendor_name.value ?? null;
}

export function InvoiceTable({ invoices, empty = 'No invoices yet.', showAge = true }: { invoices: InvoiceRecord[]; empty?: string; showAge?: boolean }) {
  const router = useRouter();
  if (invoices.length === 0) return <Empty>{empty}</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200 bg-slate-50/70">
          <tr>
            <th className={th}>File</th>
            <th className={th}>Vendor</th>
            <th className={th}>Invoice no.</th>
            <th className={cx(th, 'text-right')}>Total</th>
            <th className={th}>Status</th>
            <th className={cx(th, 'text-right')}>Score</th>
            {showAge && <th className={cx(th, 'text-right')}>Received</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {invoices.map((inv) => (
            <tr key={inv.id} onClick={() => router.push(`/invoices/${inv.id}`)} className="cursor-pointer hover:bg-slate-50">
              <td className={td}>
                <Link href={`/invoices/${inv.id}`} onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1.5 font-medium text-slate-900 hover:text-blue-700 hover:underline">
                  {inv.is_scan ? <ScanLine className="size-3.5 text-slate-400" aria-label="Scan" /> : <FileText className="size-3.5 text-slate-400" aria-hidden />}
                  {inv.file_name}
                </Link>
              </td>
              <td className={cx(td, 'max-w-[260px] truncate text-slate-700')} title={vendorName(inv) ?? undefined}>{vendorName(inv) ?? <span className="text-slate-400">—</span>}</td>
              <td className={cx(td, 'whitespace-nowrap font-mono text-xs text-slate-700')}>{inv.invoice_number ?? <span className="text-slate-400">—</span>}</td>
              <td className={cx(td, 'num text-right text-slate-900')}>{inr(inv.total_amount)}</td>
              <td className={td}><StatusBadge status={inv.status} list={inv.review_list} /></td>
              <td className={cx(td, 'text-right')}><ScorePill score={inv.score} /></td>
              {showAge && <td className={cx(td, 'num text-right text-slate-500')}>{age(inv.created_at)} ago</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
