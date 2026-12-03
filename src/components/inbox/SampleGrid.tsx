'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Play } from 'lucide-react';
import type { SampleInfo } from '@/types';
import { getSamples, trySample } from '@/lib/api';
import { useApp } from '../Shell';
import { statusLabel, statusTone } from '../status';
import { Badge, ErrorNote, Loading } from '../ui';

export function SampleGrid() {
  const { refresh, toast } = useApp();
  const router = useRouter();
  const [samples, setSamples] = useState<SampleInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    getSamples().then(setSamples, (e: Error) => setError(e.message));
  }, []);

  async function run(s: SampleInfo) {
    setBusy(s.file);
    try {
      const { ids } = await trySample(s.file);
      await refresh();
      toast(`${s.file} added to the queue`);
      if (ids[0]) router.push(`/invoices/${ids[0]}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  if (error) return <ErrorNote error={error} />;
  if (!samples) return <Loading label="Loading samples…" />;

  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
      {samples.map((s, i) => (
        <button
          key={s.file}
          type="button"
          disabled={busy !== null}
          onClick={() => void run(s)}
          className="group flex flex-col rounded-lg border border-slate-200 bg-white p-3 text-left transition hover:border-slate-400 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="num text-[11px] font-semibold text-slate-400">#{String(i + 1).padStart(2, '0')}</span>
            <Play className={busy === s.file ? 'size-3.5 animate-pulse text-blue-600' : 'size-3.5 text-slate-300 group-hover:text-slate-700'} aria-hidden />
          </div>
          <div className="mt-1 text-sm font-medium leading-snug text-slate-900">{s.title}</div>
          <p className="mt-1 line-clamp-2 flex-1 text-xs leading-relaxed text-slate-500" title={s.description}>{s.description}</p>
          <div className="mt-2.5">
            <Badge tone={statusTone(s.expected_status, s.expected_review_list)}>
              {statusLabel(s.expected_status, s.expected_review_list)}
            </Badge>
          </div>
          {s.run_after && <div className="mt-1.5 text-[11px] text-slate-400">Run after {s.run_after.slice(0, 2).replace(/^0/, '#')}</div>}
        </button>
      ))}
    </div>
  );
}
