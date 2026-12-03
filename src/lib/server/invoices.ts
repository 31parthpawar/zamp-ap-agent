// Invoice data access shared by API routes.
import 'server-only';
import { createHash } from 'crypto';
import { CONFIG } from '@/config';
import { db, must } from '@/lib/db';
import { freshStages } from '@/lib/pipeline/tracker';
import type { InvoiceRecord, QueueSnapshot, QueueState } from '@/types';
import { HttpError } from './http';

const num = (v: unknown) => (v == null ? null : Number(v));

/** Postgres numerics arrive as numbers or strings depending on size — normalise. */
export function toRecord(row: Record<string, unknown>): InvoiceRecord {
  return {
    ...(row as unknown as InvoiceRecord),
    total_amount: num(row.total_amount),
    approved_amount: num(row.approved_amount),
    held_amount: num(row.held_amount),
    queue_position: Number(row.queue_position),
  };
}

export async function getInvoice(id: string): Promise<InvoiceRecord & { ledger_applied: unknown }> {
  const { data, error } = await db().from('invoices').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new HttpError(404, 'Invoice not found');
  return toRecord(data) as InvoiceRecord & { ledger_applied: unknown };
}

export async function getQueueState(): Promise<QueueState> {
  const { data } = await db().from('app_state').select('queue_state').eq('id', 1).maybeSingle();
  return (data?.queue_state as QueueState) ?? 'running';
}

export async function queueSnapshot(): Promise<QueueSnapshot> {
  const sb = db();
  const [state, rows] = await Promise.all([
    getQueueState(),
    sb.from('invoices').select('*').in('status', ['Queued', 'Processing']).order('queue_position'),
  ]);
  const list = (must(rows, 'queue') ?? []).map(toRecord);
  return { state, processing: list.find((r) => r.status === 'Processing') ?? null, queued: list.filter((r) => r.status === 'Queued') };
}

/** Stage 1 — Upload and queue: hash, store, insert as Queued. */
export async function enqueuePdf(name: string, bytes: Uint8Array): Promise<string> {
  if (bytes.length < 5 || Buffer.from(bytes.slice(0, 5)).toString() !== '%PDF-') throw new HttpError(400, `${name} is not a PDF`);
  const sb = db();
  const hash = createHash('sha256').update(bytes).digest('hex');
  const path = `${hash}.pdf`;
  const up = await sb.storage.from(CONFIG.storageBucket).upload(path, bytes, { contentType: 'application/pdf', upsert: true });
  if (up.error) throw new Error(`Storage upload failed: ${up.error.message}`);

  const [state, { count }] = await Promise.all([
    getQueueState(),
    sb.from('invoices').select('*', { count: 'exact', head: true }).in('status', ['Queued', 'Processing']),
  ]);
  const now = new Date().toISOString();
  const stages = freshStages();
  const ahead = count ?? 0;
  stages[0] = {
    ...stages[0], status: 'done', started_at: now, ended_at: now,
    messages: [
      { at: now, text: `Received ${name} (${(bytes.length / 1024).toFixed(0)} KB)`, level: 'ok' },
      { at: now, text: `SHA-256 ${hash.slice(0, 12)}… computed (used for duplicate detection and the extraction cache)`, level: 'info' },
      { at: now, text: state === 'paused' ? `Queue is paused — added to the queue (${ahead} ahead); it will start when the queue is resumed` : ahead ? `Queued — ${ahead} invoice${ahead === 1 ? '' : 's'} ahead` : 'Queued — next to process', level: state === 'paused' ? 'warn' : 'info' },
    ],
  };
  const ins = await sb.from('invoices').insert({ file_name: name, file_hash: hash, file_url: path, status: 'Queued', stages }).select('id').single();
  return (must(ins, 'insert invoice') as { id: string }).id;
}
