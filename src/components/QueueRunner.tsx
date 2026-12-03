'use client';

// Drives the backend queue from the browser: the server processes one invoice per tick.
// Loop: if the queue is running, tick; a tick that processed something is followed immediately by
// another; an idle tick waits CONFIG.queueTickMs. Never two ticks at once (module-level lock also
// covers React StrictMode's double-mounted effects). Renders nothing. No-op in mock mode.

import { useEffect, useRef } from 'react';
import { CONFIG } from '@/config';
import { USE_MOCK, getQueue, queueTick } from '@/lib/api';

let inFlight: Promise<unknown> | null = null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function QueueRunner({ onProcessed }: { onProcessed?: () => void }) {
  const cb = useRef(onProcessed);
  useEffect(() => {
    cb.current = onProcessed;
  }, [onProcessed]);

  useEffect(() => {
    if (USE_MOCK) return;
    let stopped = false;

    async function loop() {
      while (!stopped) {
        try {
          if (inFlight) await inFlight; // a tick from a previous mount is still running
          if (stopped) break;
          const q = await getQueue();
          if (q.state !== 'running' || (!q.processing && q.queued.length === 0)) {
            await sleep(CONFIG.queueTickMs);
            continue;
          }
          const tick = queueTick();
          inFlight = tick;
          const res = await tick.finally(() => {
            if (inFlight === tick) inFlight = null;
          });
          if (res.processed) {
            cb.current?.();
            continue; // more may be waiting: tick again right away
          }
          await sleep(CONFIG.queueTickMs);
        } catch {
          await sleep(CONFIG.queueTickMs * 2); // backend unavailable: back off, keep trying
        }
      }
    }

    void loop();
    return () => {
      stopped = true;
    };
  }, []);

  return null;
}
