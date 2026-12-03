// PATCH /api/vendors/[id] — edit details (not bank accounts: those need the manager button)
import { db, must } from '@/lib/db';
import { audit } from '@/lib/server/ledger';
import { HttpError, route, type IdCtx } from '@/lib/server/http';
import { cleanGstin, validateGstinFormat } from '@/lib/rules/normalize';
import type { Vendor } from '@/types';

export const dynamic = 'force-dynamic';

const EDITABLE = ['legal_name', 'aliases', 'gstin', 'state_code', 'address', 'contact_name', 'contact_email', 'contact_phone', 'payment_terms'] as const;

export const PATCH = route(async (req: Request, { params }: IdCtx) => {
  const { id } = await params;
  const patch = (await req.json()) as Partial<Vendor>;
  const sb = db();
  const current = must(await sb.from('vendors').select('*').eq('id', id).single(), 'vendor') as Vendor;
  const update: Record<string, unknown> = {};
  for (const k of EDITABLE) {
    if (!(k in patch)) continue;
    let v = patch[k] as unknown;
    if (k === 'gstin') {
      v = cleanGstin(v as string) || null;
      if (v) { const f = validateGstinFormat(v as string); if (!f.valid) throw new HttpError(400, `Invalid GSTIN: ${f.reason}`); }
    }
    if (JSON.stringify(v) === JSON.stringify(current[k])) continue;
    update[k] = v;
    await audit({ vendor_id: id, action: 'vendor_edit', field: k, old_value: current[k], new_value: v });
  }
  if (!Object.keys(update).length) return current;
  return must(await sb.from('vendors').update(update).eq('id', id).select('*').single(), 'update vendor');
});
