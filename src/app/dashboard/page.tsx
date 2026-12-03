'use client';

import { useEffect, useMemo, useState } from 'react';
import type { DashboardStats, InvoiceStatus } from '@/types';
import { getDashboard } from '@/lib/api';
import { useApp } from '@/components/Shell';
import { InvoiceTable } from '@/components/InvoiceTable';
import { statusTone, toneDot } from '@/components/status';
import { Card, ErrorNote, Loading, PageHeader, cx } from '@/components/ui';
import { inr, pct } from '@/lib/format';

const STATUSES: InvoiceStatus[] = [
  'Approved', 'Approved with note', 'Partially approved', 'Needs review', 'Awaiting manager approval', 'Rejected', "Couldn't read", 'Processing', 'Queued',
];

export default function DashboardPage() {
  const { invoices } = useApp();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<InvoiceStatus | 'all'>('all');

  // Re-fetch stats whenever the shared invoice list changes (it is polled by the shell).
  const signature = useMemo(() => (invoices ?? []).map((i) => `${i.id}:${i.status}`).join('|'), [invoices]);
  useEffect(() => {
    getDashboard().then(
      (s) => {
        setStats(s);
        setError(null);
      },
      (e: Error) => setError(e.message),
    );
  }, [signature]);

  const rows = useMemo(() => (invoices ?? []).filter((i) => filter === 'all' || i.status === filter), [invoices, filter]);

  return (
    <>
      <PageHeader title="Dashboard" subtitle="What the agent has processed, what it stopped, and what is waiting for a person." />
      <ErrorNote error={error} />
      {!stats ? (
        !error && <Loading />
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Kpi label="Invoices processed" value={String(stats.processed)} sub="Finished the 7-stage pipeline" />
          <Kpi label="Auto-approved" value={pct(stats.auto_approved_pct, 0)} sub={`${stats.auto_approved} of ${stats.processed} without a clerk`} tone="text-emerald-700" />
          <Kpi label="Awaiting manager" value={String(stats.awaiting_manager)} sub={`Over the approval limit`} tone="text-violet-700" />
          <Kpi label="Money stopped" value={inr(stats.money_stopped.total)} sub={`Duplicates ${inr(stats.money_stopped.duplicates)} · Fraud ${inr(stats.money_stopped.fraud)}`} tone="text-red-700" />
          <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-4 lg:col-span-4">
            <div className="text-xs font-medium text-slate-500">On hold by review list</div>
            <div className="mt-3 grid grid-cols-3 gap-4">
              {(['Critical', 'Major', 'Low score'] as const).map((l) => (
                <div key={l} className="flex items-center gap-3">
                  <span className={cx('h-9 w-1 rounded-full', l === 'Critical' ? 'bg-red-500' : l === 'Major' ? 'bg-orange-500' : 'bg-yellow-500')} aria-hidden />
                  <div>
                    <div className="num text-2xl font-semibold text-slate-900">{stats.on_hold[l]}</div>
                    <div className="text-xs text-slate-500">{l}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <Card
        className="mt-5"
        padded={false}
        title="All invoices"
      >
        <div className="flex flex-wrap gap-2 border-b border-slate-100 px-5 py-3">
          <FilterChip active={filter === 'all'} onClick={() => setFilter('all')} label={`All (${invoices?.length ?? 0})`} />
          {STATUSES.filter((s) => (invoices ?? []).some((i) => i.status === s)).map((s) => (
            <FilterChip key={s} active={filter === s} onClick={() => setFilter(s)} label={`${s} (${(invoices ?? []).filter((i) => i.status === s).length})`} dot={toneDot[statusTone(s)]} />
          ))}
        </div>
        {invoices ? <InvoiceTable invoices={rows} empty="No invoices match this filter." /> : <div className="px-5"><Loading /></div>}
      </Card>
    </>
  );
}

function Kpi({ label, value, sub, tone = 'text-slate-900' }: { label: string; value: string; sub: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className={cx('num mt-2 text-2xl font-semibold tracking-tight', tone)}>{value}</div>
      <div className="mt-1 text-xs text-slate-500">{sub}</div>
    </div>
  );
}

function FilterChip({ active, onClick, label, dot }: { active: boolean; onClick: () => void; label: string; dot?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600',
        active ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-400',
      )}
    >
      {dot && <span className={cx('size-1.5 rounded-full', dot)} aria-hidden />}
      {label}
    </button>
  );
}
