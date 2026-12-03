// POST /api/vendors/[id]/deactivate
// POST /api/vendors/[id]/bank { account_number, ifsc, bank_name, make_primary, manager_approved: true }
//   Adding/changing a bank account requires the manager button (no logins — the button is the sign-off) and is logged.
import { db, must } from '@/lib/db';
import { audit } from '@/lib/server/ledger';
import { HttpError, route, type IdActionCtx } from '@/lib/server/http';
import { cleanAccount } from '@/lib/rules/normalize';
import { mask } from '@/lib/pipeline/fmt';

export const dynamic = 'force-dynamic';

export const POST = route(async (req: Request, { params }: IdActionCtx) => {
  const { id, action } = await params;
  const sb = db();
  const vendor = must(await sb.from('vendors').select('*').eq('id', id).single(), 'vendor');

  if (action === 'deactivate') {
    const updated = must(await sb.from('vendors').update({ status: 'deactivated' }).eq('id', id).select('*').single(), 'deactivate');
    await audit({ vendor_id: id, action: 'deactivate', old_value: vendor.status, new_value: 'deactivated' });
    return updated;
  }

  if (action === 'bank') {
    const b = (await req.json()) as { account_number?: string; ifsc?: string; bank_name?: string; make_primary?: boolean; manager_approved?: boolean };
    if (b.manager_approved !== true) throw new HttpError(403, 'Bank account changes require manager approval');
    const account = cleanAccount(b.account_number);
    const ifsc = cleanAccount(b.ifsc);
    if (!/^\d{6,18}$/.test(account)) throw new HttpError(400, 'Account number must be 6–18 digits');
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) throw new HttpError(400, 'IFSC must look like ABCD0123456');
    if (b.make_primary) await sb.from('vendor_bank_accounts').update({ is_primary: false }).eq('vendor_id', id);
    const row = must(await sb.from('vendor_bank_accounts').insert({ vendor_id: id, account_number: account, ifsc, bank_name: b.bank_name ?? null, is_primary: !!b.make_primary }).select('*').single(), 'add bank');
    await audit({ vendor_id: id, action: 'bank_change', field: 'bank_account', new_value: `${mask(account)} / ${ifsc}${b.make_primary ? ' (primary)' : ''}`, reason: 'Manager approved' });
    return row;
  }

  throw new HttpError(404, `Unknown action ${action}`);
});
