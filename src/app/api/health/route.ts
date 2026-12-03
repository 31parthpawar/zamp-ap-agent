// Setup check: env vars present, schema + seed loaded, storage bucket exists.
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const out: Record<string, unknown> = {
    env: {
      SUPABASE_URL: Boolean(process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL),
      SUPABASE_SERVICE_ROLE_KEY: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
    },
  };
  try {
    const sb = db();
    const tables = ['company', 'vendors', 'vendor_bank_accounts', 'vendor_items', 'purchase_orders', 'po_lines', 'grns', 'grn_lines', 'invoices', 'audit_log'];
    const counts: Record<string, number | string> = {};
    for (const t of tables) {
      const { count, error } = await sb.from(t).select('*', { count: 'exact', head: true });
      counts[t] = error ? `error: ${error.message}` : (count ?? 0);
    }
    out.tables = counts;
    const { data: q } = await sb.from('app_state').select('queue_state').eq('id', 1).maybeSingle();
    out.queue_state = q?.queue_state ?? 'missing';
    const { data: bucket, error: bErr } = await sb.storage.getBucket('invoices');
    out.storage_bucket = bErr ? `error: ${bErr.message}` : bucket?.name;
    out.ok = Object.values(counts).every((c) => typeof c === 'number') && !bErr;
  } catch (e) {
    out.ok = false;
    out.error = (e as Error).message;
  }
  return Response.json(out, { status: out.ok ? 200 : 500 });
}
