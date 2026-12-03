'use client';

// Drives the backend queue from the browser: the server processes one invoice per tick.
// No idle polling: it only ticks while the shell's queue snapshot shows work waiting.
// A tick that processed something is followed immediately by another (the tick itself is the
// "anything left?" check). A tick that found nothing to claim (another tab is processing, or the
// queue was paused) waits BUSY_BACKOFF_MS, then sleeps until the shell reports work again.
// Never two ticks at once (module-level lock also covers React StrictMode's double-mounted effects).
// Two tabs ticking at the same time is still safe: claim_next_invoice() serialises claims in Postgres.
// Ticks keep going while the tab is hidden, so an upload batch finishes; the shell's polling stops.
// Renders nothing. No-op in mock mode.

import { useEffect, useRef } from 'react';
import { CONFIG } from '@/config';
import { USE_MOCK, queueTick } from '@/lib/api';
import type { QueueSnapshot } from '@/types';

const BUSY_BACKOFF_MS = CONFIG.queueBusyBackoffMs;
let inFlight: Promise<unknown> | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function QueueRunner({ queue, onProcessed }: { queue: QueueSnapshot | null; onProcessed?: () => void }) {
  const cb = useRef(onProcessed);
  const want = useRef(false);
  const wake = useRef<(() => void) | null>(null);

  useEffect(() => {
    cb.current = onProcessed;
  }, [onProcessed]);

  // Re-evaluated on every fresh snapshot (new object each refresh), not only when the value flips
  useEffect(() => {
    want.current = !!queue && queue.state === 'running' && queue.queued.length > 0;
    if (want.current) wake.current?.();
  }, [queue]);

  useEffect(() => {
    if (USE_MOCK) return;
    let stopped = false;
    const waitForWork = () => new Promise<void>((r) => { wake.current = r; });

    async function loop() {
      while (!stopped) {
        if (!want.current) {
          await waitForWork(); // idle: no network calls until the shell sees queued work
          continue;
        }
        try {
          if (inFlight) await inFlight; // a tick from a previous mount is still running
          if (stopped) break;
          const tick = queueTick();
          inFlight = tick;
          const res = await tick.finally(() => {
            if (inFlight === tick) inFlight = null;
          });
          if (res.processed) {
            cb.current?.();
            continue; // more may be waiting: tick again right away
          }
          // Nothing claimable now (another tab is processing / paused / queue empty)
          want.current = false;
          await sleep(BUSY_BACKOFF_MS);
          cb.current?.(); // refresh the snapshot; it re-arms `pending` if work is still waiting
        } catch {
          await sleep(BUSY_BACKOFF_MS * 2); // backend unavailable: back off, keep trying
        }
      }
    }

    void loop();
    return () => {
      stopped = true;
      wake.current?.();
    };
  }, []);

  return null;
}
