'use client';

// App shell: sidebar navigation, header with queue controls, paused banner, toasts.
// Also owns the shared polling of the queue + invoice list (AppData context) and mounts QueueRunner.

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Building2, ClipboardList, Info, Inbox, LayoutDashboard, ListChecks, Pause, Play, RotateCcw, ShieldCheck } from 'lucide-react';
import type { InvoiceRecord, QueueSnapshot, ReviewList } from '@/types';
import { CONFIG } from '@/config';
import { USE_MOCK, getQueue, listInvoices, resetDemo, setQueueState } from '@/lib/api';
import { QueueRunner } from './QueueRunner';
import { Badge, Button, ConfirmDialog, cx } from './ui';

// ---------- Context ----------

interface Toast { id: number; text: string; kind: 'ok' | 'error' }

interface AppData {
  queue: QueueSnapshot | null;
  invoices: InvoiceRecord[] | null;
  loadError: string | null;
  refresh: () => Promise<void>;
  toast: (text: string, kind?: Toast['kind']) => void;
}

const Ctx = createContext<AppData | null>(null);

export function useApp(): AppData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside <Shell>');
  return v;
}

const POLL_MS = CONFIG.uiPollActiveMs; // while an invoice is queued / processing
const IDLE_POLL_MS = CONFIG.uiPollIdleMs; // nothing in the queue: only to notice changes made in another tab

// ---------- Shell ----------

export function Shell({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<QueueSnapshot | null>(null);
  const [invoices, setInvoices] = useState<InvoiceRecord[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'ok') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [q, list] = await Promise.all([getQueue(), listInvoices()]);
      setQueue(q);
      setInvoices(list);
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);

  const active = !!queue && (!!queue.processing || queue.queued.length > 0);

  // Poll fast only while something is queued/processing, slowly when idle, never while the tab is hidden.
  // Clerk actions call refresh() directly, so idle polling only picks up changes from other tabs.
  useEffect(() => {
    const ms = active ? POLL_MS : IDLE_POLL_MS;
    const tick = () => { if (document.visibilityState === 'visible') void refresh(); };
    const t = setInterval(tick, ms);
    const onVis = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [refresh, active]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async fetch on mount; state is set after the await
    void refresh();
  }, [refresh]);

  const value = useMemo(() => ({ queue, invoices, loadError, refresh, toast }), [queue, invoices, loadError, refresh, toast]);

  return (
    <Ctx.Provider value={value}>
      <QueueRunner queue={queue} onProcessed={refresh} />
      <div className="flex min-h-screen">
        <Sidebar invoices={invoices} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Header />
          <main className="mx-auto w-full max-w-[1320px] flex-1 px-8 py-7">{children}</main>
        </div>
      </div>
      <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-96 flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className={cx(
              'pointer-events-auto rounded-lg border px-4 py-3 text-sm shadow-lg animate-fade-in',
              t.kind === 'error' ? 'border-red-200 bg-red-50 text-red-800' : 'border-slate-200 bg-white text-slate-800',
            )}
          >
            {t.text}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

// ---------- Sidebar ----------

const NAV = [
  { href: '/', label: 'Inbox', icon: Inbox },
  { href: '/review', label: 'Review', icon: ListChecks },
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/vendors', label: 'Vendors', icon: Building2 },
  { href: '/pos', label: 'Purchase orders', icon: ClipboardList },
  { href: '/about', label: 'About', icon: Info },
] as const;

function Sidebar({ invoices }: { invoices: InvoiceRecord[] | null }) {
  const pathname = usePathname();
  const counts = useMemo(() => {
    const c: Record<ReviewList, number> = { Critical: 0, Major: 0, 'Low score': 0 };
    for (const i of invoices ?? []) if (i.status === 'Needs review' && i.review_list) c[i.review_list]++;
    return c;
  }, [invoices]);

  return (
    <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white">
      <div className="flex items-center gap-2.5 px-5 py-5">
        <div className="flex size-8 items-center justify-center rounded-lg bg-slate-900 text-white">
          <ShieldCheck className="size-4.5" aria-hidden />
        </div>
        <div className="leading-tight">
          <div className="text-sm font-semibold text-slate-900">AP Invoice Agent</div>
          <div className="text-[11px] text-slate-500">Meridale Engineering Works</div>
        </div>
      </div>
      <nav className="flex-1 space-y-0.5 px-3" aria-label="Main">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = href === '/' ? pathname === '/' || pathname.startsWith('/invoices') : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={cx(
                'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-600',
                active ? 'bg-slate-100 text-slate-900' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              <span className="flex-1">{label}</span>
              {href === '/review' && (
                <span className="flex gap-1">
                  {counts.Critical > 0 && <Badge tone="red">{counts.Critical}</Badge>}
                  {counts.Major > 0 && <Badge tone="orange">{counts.Major}</Badge>}
                  {counts['Low score'] > 0 && <Badge tone="yellow">{counts['Low score']}</Badge>}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-slate-100 px-5 py-4 text-[11px] leading-relaxed text-slate-500">
        <span className="font-semibold text-slate-700">AI reads; code decides.</span> Every decision lists the checks that fired.
      </div>
    </aside>
  );
}

// ---------- Header ----------

function Header() {
  const { queue, loadError, refresh, toast } = useApp();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  const paused = queue?.state === 'paused';
  const waiting = queue?.queued.length ?? 0;

  async function toggle() {
    if (!queue) return;
    setBusy(true);
    try {
      await setQueueState(paused ? 'running' : 'paused');
      await refresh();
      toast(paused ? 'Queue resumed' : 'Queue paused — the current invoice will finish, no new one starts');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function doReset() {
    setResetting(true);
    try {
      await resetDemo();
      await refresh();
      setConfirmReset(false);
      toast('Demo reset: seed data restored, invoices cleared');
      router.push('/');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setResetting(false);
    }
  }

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1320px] items-center justify-between gap-4 px-8">
          <div className="flex items-center gap-3 text-sm">
            <QueuePill queue={queue} />
            {USE_MOCK && <Badge tone="violet">Mock data</Badge>}
            {loadError && <span className="text-xs text-red-700">Backend unreachable: {loadError}</span>}
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={toggle} loading={busy} disabled={!queue} size="sm" aria-label={paused ? 'Resume queue' : 'Pause queue'}>
              {!busy && (paused ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />)}
              {paused ? 'Resume queue' : 'Pause queue'}
            </Button>
            <Button onClick={() => setConfirmReset(true)} size="sm" variant="ghost">
              <RotateCcw className="size-3.5" aria-hidden /> Reset demo
            </Button>
          </div>
        </div>
        {paused && (
          <div className="border-t border-amber-200 bg-amber-50">
            <div className="mx-auto flex max-w-[1320px] items-center gap-2 px-8 py-2 text-sm text-amber-900">
              <Pause className="size-4" aria-hidden />
              <strong className="font-semibold">Queue paused — {waiting} waiting.</strong>
              <span className="text-amber-800">
                {queue?.processing ? 'The invoice in progress will finish; no new invoice starts until you resume.' : 'Uploads are added to the queue but won’t start until you resume.'}
              </span>
            </div>
          </div>
        )}
      </header>
      <ConfirmDialog
        open={confirmReset}
        title="Reset the demo?"
        body={<p>This restores vendors, POs, GRNs and ledgers to the seed data and <strong>deletes all invoices and the audit log</strong>. Use it before a demo run so results are repeatable.</p>}
        confirmLabel="Reset demo"
        busy={resetting}
        onConfirm={doReset}
        onClose={() => setConfirmReset(false)}
      />
    </>
  );
}

function QueuePill({ queue }: { queue: QueueSnapshot | null }) {
  if (!queue) return <Badge tone="slate">Queue: connecting…</Badge>;
  const n = queue.queued.length;
  if (queue.state === 'paused') return <Badge tone="amber" dot>Queue paused · {n} waiting</Badge>;
  if (queue.processing) return <Badge tone="blue" dot>Processing 1 · {n} waiting</Badge>;
  return <Badge tone="green" dot>Queue running · idle</Badge>;
}
