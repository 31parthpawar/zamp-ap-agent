// GET /api/vendors → VendorsPayload; POST → add vendor
import { db, must } from '@/lib/db';
import { loadMasterData } from '@/lib/server/data';
import { audit } from '@/lib/server/ledger';
import { HttpError, route } from '@/lib/server/http';
import { cleanGstin, validateGstinFormat } from '@/lib/rules/normalize';
import type { Vendor, VendorsPayload } from '@/types';

export const dynamic = 'force-dynamic';

export const GET = route(async (): Promise<VendorsPayload> => {
  const md = await loadMasterData();
  return { vendors: md.vendors, bank_accounts: md.banks, items: md.items };
});

export const POST = route(async (req: Request) => {
  const b = (await req.json()) as Partial<Vendor>;
  if (!b.legal_name?.trim()) throw new HttpError(400, 'Legal name is required');
  const gstin = cleanGstin(b.gstin) || null;
  if (gstin) {
    const v = validateGstinFormat(gstin);
    if (!v.valid) throw new HttpError(400, `Invalid GSTIN: ${v.reason}`);
  }
  const row = {
    legal_name: b.legal_name.trim(), aliases: b.aliases ?? [], gstin,
    state_code: b.state_code || gstin?.slice(0, 2) || '', status: 'active',
    address: b.address ?? null, contact_name: b.contact_name ?? null, contact_email: b.contact_email ?? null,
    contact_phone: b.contact_phone ?? null, payment_terms: b.payment_terms ?? null,
  };
  if (!row.state_code) throw new HttpError(400, 'State code is required');
  const vendor = must(await db().from('vendors').insert(row).select('*').single(), 'add vendor') as Vendor;
  await audit({ vendor_id: vendor.id, action: 'vendor_add', new_value: vendor.legal_name });
  return vendor;
});
