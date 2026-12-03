'use client';

import Link from 'next/link';
import { Clock, Loader2 } from 'lucide-react';
import { STAGES } from '@/types';
import { useApp } from '../Shell';
import { Badge, Card, Empty } from '../ui';

export function QueuePanel() {
  const { queue } = useApp();
  const current = queue?.processing ?? null;
  const running = current?.stages.find((s) => s.status === 'running');
  const doneCount = current?.stages.filter((s) => s.status !== 'pending' && s.status !== 'running').length ?? 0;
  const lastMsg = running?.messages[running.messages.length - 1];

  return (
    <Card
      title="Processing queue"
      className="h-full"
      actions={queue && <Badge tone={queue.state === 'paused' ? 'amber' : 'slate'}>{queue.state === 'paused' ? 'Paused' : 'Running'}</Badge>}
    >
      {!queue ? (
        <div className="text-sm text-slate-500">Connecting…</div>
      ) : (
        <div className="space-y-4">
          {current ? (
            <Link href={`/invoices/${current.id}`} className="block rounded-lg border border-blue-200 bg-blue-50/50 p-3 hover:border-blue-400">
              <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-blue-700">
                <Loader2 className="size-3.5 animate-spin" aria-hidden /> Now processing
              </div>
              <div className="mt-1 truncate text-sm font-semibold text-slate-900">{current.file_name}</div>
              <div className="mt-2 flex gap-1" aria-label={`${doneCount} of ${STAGES.length} stages done`}>
                {current.stages.map((s) => (
                  <span
                    key={s.name}
                    title={s.label}
                    className={
                      'h-1.5 flex-1 rounded-full ' +
                      (s.status === 'running' ? 'animate-pulse bg-blue-500' : s.status === 'pending' ? 'bg-slate-200' : s.status === 'flagged' || s.status === 'failed' ? 'bg-orange-400' : 'bg-blue-300')
                    }
                  />
                ))}
              </div>
              <div className="mt-2 text-xs text-slate-600">
                <span className="font-medium text-slate-800">{running?.label ?? 'Starting…'}</span>
                {lastMsg && <span className="block truncate text-slate-500">{lastMsg.text}</span>}
              </div>
            </Link>
          ) : (
            <Empty>Nothing processing right now.</Empty>
          )}
          <div>
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Up next ({queue.queued.length})</div>
            {queue.queued.length === 0 ? (
              <p className="text-sm text-slate-400">Queue is empty.</p>
            ) : (
              <ol className="space-y-1">
                {queue.queued.map((q, i) => (
                  <li key={q.id}>
                    <Link href={`/invoices/${q.id}`} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-slate-700 hover:bg-slate-50">
                      <span className="num w-5 text-xs text-slate-400">{i + 1}.</span>
                      <Clock className="size-3.5 text-slate-400" aria-hidden />
                      <span className="truncate">{q.file_name}</span>
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
