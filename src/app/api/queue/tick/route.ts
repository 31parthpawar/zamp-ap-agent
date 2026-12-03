// POST — claim the next queued invoice (if the queue is running and nothing is processing)
// and run it to completion. Called in a loop by the client QueueRunner.
import { db } from '@/lib/db';
import { runInvoice } from '@/lib/pipeline/run';
import { route } from '@/lib/server/http';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export const POST = route(async () => {
  const sb = db();
  const { data, error } = await sb.rpc('claim_next_invoice');
  if (error) throw new Error(error.message);
  const claimed = (data as { id: string }[] | null)?.[0];
  if (!claimed) return { processed: null, idle: true };
  try {
    await runInvoice(claimed.id, 'full');
  } catch (e) {
    // Unexpected failure: don't leave it stuck in Processing
    console.error(e);
    await sb.from('invoices').update({
      status: "Couldn't read", error: (e as Error).message, processed_at: new Date().toISOString(),
      next_action: 'Processing failed — open Review & edit to enter the fields manually, then re-run checks.',
    }).eq('id', claimed.id);
  }
  return { processed: claimed.id, idle: false };
});
