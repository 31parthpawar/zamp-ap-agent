'use client';

import Link from 'next/link';
import { use, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Clock, Loader2 } from 'lucide-react';
import type { InvoiceDetail, InvoiceRecord } from '@/types';
import { getInvoice, isFinal, subscribeInvoice } from '@/lib/api';
import { date, inr } from '@/lib/format';
import { useApp } from '@/components/Shell';
import { Badge, Card, ErrorNote, Loading, StatusBadge, Tabs } from '@/components/ui';
import { StageTimeline } from '@/components/invoice/StageTimeline';
import { DecisionCard } from '@/components/invoice/DecisionCard';
import { ReviewPanel } from '@/components/invoice/ReviewPanel';
import { AuditList } from '@/components/invoice/AuditList';
import { vendorName } from '@/components/InvoiceTable';

type Tab = 'run' | 'review' | 'audit';

export default function InvoicePage({ params }: PageProps<'/invoices/[id]'>) {
  const { id } = use(params);
  const { queue } = useApp();
  const [detail, setDetail] = useState<InvoiceDetail | null>(null);
  const [inv, setInv] = useState<InvoiceRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('run');
  const lastEvent = useRef(0);

  const load = useCallback(async () => {
    try {
      const d = await getInvoice(id);
      setDetail(d);
      setInv(d.invoice);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async fetch on mount; state is set after the await
    void load();
  }, [load]);

  // Deep link to a tab: /invoices/<id>?tab=review
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the URL once after hydration
    if (t === 'run' || t === 'review' || t === 'audit') setTab(t);
  }, []);

  // Live updates while the invoice is queued / processing. The stream closes itself when the run
  // finishes; it is also closed while the tab is hidden and reopened (with a fresh load) on return.
  const live = inv ? !isFinal(inv.status) : false;
  useEffect(() => {
    if (!live) return;
    let unsub: (() => void) | null = null;
    const open = () => {
      if (unsub) return;
      lastEvent.current = Date.now();
      unsub = subscribeInvoice(
        id,
        (u) => {
          lastEvent.current = Date.now();
          setInv(u);
          if (isFinal(u.status)) void load(); // pick up audit + duplicate info
        },
        () => { lastEvent.current = Date.now(); },
      );
    };
    const close = () => { unsub?.(); unsub = null; };
    const onVis = () => {
      if (document.visibilityState === 'visible') { void load(); open(); } else close();
    };
    if (document.visibilityState === 'visible') open();
    document.addEventListener('visibilitychange', onVis);
    // Safety net: if the stream goes silent (no update or ping for 12 s, e.g. proxy buffering), poll the record.
    const t = setInterval(() => {
      if (unsub && Date.now() - lastEvent.current > 12_000) void load();
    }, 4000);
    return () => {
      close();
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [id, live, load]);

  const onUpdated = useCallback(
    (u: InvoiceRecord) => {
      setInv(u);
      void load();
    },
    [load],
  );

  if (error && !inv) {
    return (
      <div className="space-y-4">
        <BackLink />
        <ErrorNote error={error} />
      </div>
    );
  }
  if (!inv) return <Loading label="Loading invoice…" />;

  const queuePos = queue?.queued.findIndex((q) => q.id === inv.id) ?? -1;
  const vname = vendorName(inv);

  return (
    <>
      <BackLink />
      {/* Header */}
      <div className="mb-5 mt-3 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            <h1 className="truncate text-xl font-semibold tracking-tight text-slate-900">{inv.file_name}</h1>
            <StatusBadge status={inv.status} list={inv.review_list} />
            {inv.is_scan != null && <Badge tone={inv.is_scan ? 'amber' : 'slate'}>{inv.is_scan ? 'Scan' : 'Text PDF'}</Badge>}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {vname ?? 'Vendor not read yet'}
            {inv.invoice_number && <> · <span className="font-mono text-slate-700">{inv.invoice_number}</span></>}
            {inv.invoice_date && <> · {date(inv.invoice_date)}</>}
            {inv.matched_po && <> · {inv.matched_po}</>}
          </p>
        </div>
        <div className="flex gap-6 text-right">
          <Stat label="Total" value={inr(inv.total_amount)} />
          <Stat label="Due" value={date(inv.due_date)} />
          <Stat label="Score" value={inv.score == null ? '—' : `${inv.score}/100`} />
        </div>
      </div>

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'run', label: 'Live run & decision' },
          { id: 'review', label: 'Review & edit' },
          { id: 'audit', label: 'Audit history', count: detail?.audit.length ?? 0 },
        ]}
      />

      <div className="mt-5">
        {tab === 'run' && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_440px]">
            <Card title="Pipeline" actions={live && <span className="inline-flex items-center gap-1.5 text-xs text-blue-700"><span className="size-2 animate-pulse rounded-full bg-blue-500" /> Live</span>}>
              <StageTimeline invoice={inv} />
            </Card>
            <div className="lg:sticky lg:top-20 lg:self-start">
              {isFinal(inv.status) ? (
                <DecisionCard invoice={inv} detail={detail} />
              ) : (
                <Card>
                  <div className="flex min-h-[220px] flex-col items-center justify-center text-center">
                    {inv.status === 'Queued' ? (
                      <>
                        <Clock className="size-6 text-slate-400" aria-hidden />
                        <p className="mt-3 text-sm font-medium text-slate-800">Waiting in queue{queuePos >= 0 ? ` — position ${queuePos + 1}` : ''}</p>
                        <p className="mt-1 max-w-xs text-xs text-slate-500">
                          {queue?.state === 'paused' ? 'The queue is paused. Resume it from the header to start processing.' : 'Invoices are processed one at a time. This page updates live when it starts.'}
                        </p>
                      </>
                    ) : (
                      <>
                        <Loader2 className="size-6 animate-spin text-blue-600" aria-hidden />
                        <p className="mt-3 text-sm font-medium text-slate-800">Running checks…</p>
                        <p className="mt-1 max-w-xs text-xs text-slate-500">The decision card appears here when stage 7 finishes.</p>
                      </>
                    )}
                  </div>
                </Card>
              )}
            </div>
          </div>
        )}
        {tab === 'review' && <ReviewPanel invoice={inv} detail={detail} onUpdated={onUpdated} />}
        {tab === 'audit' && (
          <Card title="Audit history">
            <AuditList entries={detail?.audit ?? []} />
          </Card>
        )}
      </div>
    </>
  );
}

function BackLink() {
  return (
    <Link href="/" className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900">
      <ArrowLeft className="size-3.5" aria-hidden /> Inbox
    </Link>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="num mt-0.5 text-base font-semibold text-slate-900">{value}</div>
    </div>
  );
}
