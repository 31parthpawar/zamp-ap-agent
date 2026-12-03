'use client';

import { Fragment, useEffect, useState } from 'react';
import { ChevronRight, Info } from 'lucide-react';
import type { PosPayload } from '@/types';
import { getPos } from '@/lib/api';
import { date, inr, num } from '@/lib/format';
import { Badge, Card, ErrorNote, Loading, PageHeader, cx, td, th } from '@/components/ui';

export default function PosPage() {
  const [data, setData] = useState<PosPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());

  useEffect(() => {
    getPos().then(setData, (e: Error) => setError(e.message));
  }, []);

  const toggle = (po: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(po)) n.delete(po);
      else n.add(po);
      return n;
    });

  return (
    <>
      <PageHeader title="Purchase orders" subtitle="POs, goods receipts (GRNs) and the billing ledger used by the 3-way match." />
      <div className="mb-4 flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-600">
        <Info className="size-4 shrink-0 text-slate-400" aria-hidden />
        Read-only. Manual entry / CSV upload / accounting sync is a next step. Billed quantities update only when an invoice is approved or partially approved.
      </div>
      <ErrorNote error={error} />
      {!data ? (
        !error && <Loading />
      ) : (
        <Card padded={false}>
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70">
              <tr>
                <th className={cx(th, 'w-8')} />
                <th className={th}>PO</th>
                <th className={th}>Vendor</th>
                <th className={th}>Date</th>
                <th className={th}>Payment</th>
                <th className={th}>Status</th>
                <th className={cx(th, 'text-right')}>Total (taxable)</th>
                <th className={cx(th, 'text-right')}>Billed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.pos.map((po) => {
                const lines = data.lines.filter((l) => l.po_number === po.po_number).sort((a, b) => a.line_no - b.line_no);
                const grns = data.grns.filter((g) => g.po_number === po.po_number);
                const accepted = (lineNo: number) =>
                  data.grn_lines.filter((gl) => gl.po_line_no === lineNo && grns.some((g) => g.grn_number === gl.grn_number)).reduce((a, gl) => a + gl.qty_accepted, 0);
                const received = (lineNo: number) =>
                  data.grn_lines.filter((gl) => gl.po_line_no === lineNo && grns.some((g) => g.grn_number === gl.grn_number)).reduce((a, gl) => a + gl.qty_received, 0);
                const billedValue = lines.reduce((a, l) => a + l.qty_billed * l.rate, 0);
                const billedPct = po.total ? Math.min(100, (billedValue / po.total) * 100) : 0;
                const isOpen = open.has(po.po_number);
                return (
                  <Fragment key={po.po_number}>
                    <tr className="cursor-pointer hover:bg-slate-50" onClick={() => toggle(po.po_number)}>
                      <td className={td}>
                        <button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${po.po_number}`} onClick={(e) => { e.stopPropagation(); toggle(po.po_number); }} className="rounded p-0.5 text-slate-400 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-blue-600">
                          <ChevronRight className={cx('size-4 transition-transform', isOpen && 'rotate-90')} />
                        </button>
                      </td>
                      <td className={cx(td, 'font-mono font-medium text-slate-900')}>{po.po_number}</td>
                      <td className={cx(td, 'text-slate-700')}>{po.vendor_name}</td>
                      <td className={cx(td, 'num text-slate-600')}>{date(po.po_date)}</td>
                      <td className={td}><Badge tone={po.payment_mode === 'per_delivery' ? 'blue' : 'slate'}>{po.payment_mode === 'per_delivery' ? 'Per delivery' : 'Full order'}</Badge></td>
                      <td className={td}><Badge tone={po.status === 'open' ? 'green' : 'slate'} dot><span className="capitalize">{po.status}</span></Badge></td>
                      <td className={cx(td, 'num text-right')}>{inr(po.total)}</td>
                      <td className={cx(td, 'text-right')}>
                        <div className="ml-auto flex w-32 items-center gap-2">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-blue-500" style={{ width: `${billedPct}%` }} /></span>
                          <span className="num w-10 text-xs text-slate-600">{Math.round(billedPct)}%</span>
                        </div>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="bg-slate-50/60">
                        <td />
                        <td colSpan={7} className="px-3 pb-5 pt-1">
                          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.8fr_1fr]">
                            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
                              <table className="w-full text-xs">
                                <thead className="bg-slate-50">
                                  <tr>
                                    {['Line', 'HSN', 'Description', 'Ordered', 'Rate', 'Received / accepted', 'Billed', 'Billable now'].map((h, i) => (
                                      <th key={h} className={cx('px-2.5 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-wide text-slate-500', i >= 3 && 'text-right')}>{h}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {lines.map((l) => {
                                    const acc = accepted(l.line_no);
                                    const billable = acc - l.qty_billed;
                                    return (
                                      <tr key={l.line_no}>
                                        <td className="num px-2.5 py-1.5 text-slate-500">{l.line_no}</td>
                                        <td className="px-2.5 py-1.5 font-mono text-slate-600">{l.hsn ?? '—'}</td>
                                        <td className="px-2.5 py-1.5 text-slate-800">{l.description}</td>
                                        <td className="num px-2.5 py-1.5 text-right">{num(l.qty_ordered)} {l.unit}</td>
                                        <td className="num px-2.5 py-1.5 text-right">{inr(l.rate)}</td>
                                        <td className="num px-2.5 py-1.5 text-right">{num(received(l.line_no))} / {num(acc)}</td>
                                        <td className="num px-2.5 py-1.5 text-right">{num(l.qty_billed)}</td>
                                        <td className={cx('num px-2.5 py-1.5 text-right font-semibold', billable > 0 ? 'text-emerald-700' : 'text-slate-500')}>{num(billable)}</td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                              <p className="border-t border-slate-100 px-2.5 py-1.5 text-[11px] text-slate-500">Billable now = Σ accepted across GRNs − already billed.</p>
                            </div>
                            <div className="rounded-lg border border-slate-200 bg-white">
                              <div className="border-b border-slate-100 px-3 py-2 text-[10.5px] font-semibold uppercase tracking-wide text-slate-500">Goods receipts ({grns.length})</div>
                              {grns.length === 0 ? (
                                <p className="px-3 py-3 text-xs text-orange-700">No GRN yet — invoices on this PO would be billed before delivery (Major).</p>
                              ) : (
                                <ul className="divide-y divide-slate-100">
                                  {grns.map((g) => (
                                    <li key={g.grn_number} className="px-3 py-2 text-xs">
                                      <div className="flex justify-between">
                                        <span className="font-mono font-medium text-slate-900">{g.grn_number}</span>
                                        <span className="num text-slate-500">{date(g.received_date)}</span>
                                      </div>
                                      <ul className="mt-1 space-y-0.5 text-slate-600">
                                        {data.grn_lines.filter((gl) => gl.grn_number === g.grn_number).map((gl) => (
                                          <li key={gl.po_line_no} className="num">
                                            Line {gl.po_line_no}: received {num(gl.qty_received)}, accepted <strong className="text-slate-800">{num(gl.qty_accepted)}</strong>
                                            {gl.qty_received > gl.qty_accepted && <span className="text-orange-700"> ({num(gl.qty_received - gl.qty_accepted)} rejected)</span>}
                                          </li>
                                        ))}
                                      </ul>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
