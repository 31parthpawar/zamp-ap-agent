// GET — Server-Sent Events. Polls the invoice row and pushes it whenever it changes
// (`event: invoice`), then `event: done` once the status is final. EventSource reconnects
// automatically if the function's time limit closes the stream mid-run.
import { CONFIG } from '@/config';
import { db } from '@/lib/db';
import { toRecord } from '@/lib/server/invoices';
import type { IdCtx } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ACTIVE = new Set(['Queued', 'Processing']);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function GET(req: Request, { params }: IdCtx) {
  const { id } = await params;
  const enc = new TextEncoder();
  const deadline = Date.now() + 50_000;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      let last = '';
      let lastSent = Date.now();
      try {
        while (!req.signal.aborted && Date.now() < deadline) {
          const { data } = await db().from('invoices').select('*').eq('id', id).maybeSingle();
          if (!data) { send('error', { error: 'Invoice not found' }); break; }
          const rec = toRecord(data);
          const key = JSON.stringify([rec.status, rec.stages, rec.score, rec.explanation]);
          if (key !== last) { send('invoice', rec); last = key; lastSent = Date.now(); }
          else if (Date.now() - lastSent > 5000) { send('ping', {}); lastSent = Date.now(); } // keeps the client's fallback poll quiet
          if (!ACTIVE.has(rec.status)) { send('done', { status: rec.status }); break; }
          // Waiting behind other invoices changes nothing for a while: check less often
          await sleep(rec.status === 'Queued' ? CONFIG.streamPollMs * 4 : CONFIG.streamPollMs);
        }
      } catch (e) {
        send('error', { error: (e as Error).message });
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' },
  });
}
