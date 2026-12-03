'use client';

import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { BadgeCheck, Ban, Landmark, Pencil, Plus } from 'lucide-react';
import type { Vendor, VendorsPayload } from '@/types';
import { GST_STATE_CODES } from '@/config';
import { addBankAccount, addVendor, deactivateVendor, getVendors, updateVendor, type NewBankAccount } from '@/lib/api';
import { maskAccount } from '@/lib/format';
import { useApp } from '@/components/Shell';
import { Badge, Button, ConfirmDialog, ErrorNote, Label, Loading, Modal, PageHeader, cx, inputClass } from '@/components/ui';

type VendorForm = Omit<Vendor, 'id' | 'status' | 'aliases'> & { aliases: string };

const emptyForm: VendorForm = { legal_name: '', aliases: '', gstin: '', state_code: '27', address: '', contact_name: '', contact_email: '', contact_phone: '', payment_terms: 'Net 30' };

const stateName = (code: string) => GST_STATE_CODES[code] ?? 'Unknown';

export default function VendorsPage() {
  const { toast } = useApp();
  const [data, setData] = useState<VendorsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Vendor | 'new' | null>(null);
  const [deactivating, setDeactivating] = useState<Vendor | null>(null);
  const [banking, setBanking] = useState<Vendor | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await getVendors());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async fetch on mount; state is set after the await
    void load();
  }, [load]);

  async function doDeactivate() {
    if (!deactivating) return;
    setBusy(true);
    try {
      await deactivateVendor(deactivating.id);
      toast(`${deactivating.legal_name} deactivated — new invoices from this vendor will be rejected`);
      setDeactivating(null);
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Vendors"
        subtitle="Approved vendors, their bank accounts and the GST rate agreed per item. Changes are logged."
        actions={<Button variant="primary" onClick={() => setEditing('new')}><Plus className="size-3.5" aria-hidden /> Add vendor</Button>}
      />
      <ErrorNote error={error} />
      {!data ? (
        !error && <Loading />
      ) : (
        <div className="space-y-4">
          {data.vendors.map((v) => {
            const banks = data.bank_accounts.filter((b) => b.vendor_id === v.id);
            const items = data.items.filter((i) => i.vendor_id === v.id);
            const inactive = v.status === 'deactivated';
            return (
              <section key={v.id} className={cx('rounded-xl border border-slate-200 bg-white', inactive && 'opacity-70')}>
                <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-xs text-slate-400">{v.id}</span>
                    <h2 className="text-sm font-semibold text-slate-900">{v.legal_name}</h2>
                    <Badge tone={inactive ? 'red' : 'green'} dot>{inactive ? 'Deactivated' : 'Active'}</Badge>
                    {v.aliases.length > 0 && <span className="text-xs text-slate-500">aka {v.aliases.join(', ')}</span>}
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => setEditing(v)}><Pencil className="size-3.5" aria-hidden /> Edit</Button>
                    <Button size="sm" onClick={() => setBanking(v)} disabled={inactive}><Landmark className="size-3.5" aria-hidden /> Add bank account</Button>
                    <Button size="sm" variant="danger" onClick={() => setDeactivating(v)} disabled={inactive}><Ban className="size-3.5" aria-hidden /> Deactivate</Button>
                  </div>
                </header>
                <div className="grid grid-cols-1 divide-y divide-slate-100 text-sm lg:grid-cols-[1fr_1.1fr_1.3fr] lg:divide-x lg:divide-y-0">
                  <dl className="grid grid-cols-[90px_1fr] gap-x-3 gap-y-1.5 px-5 py-4 text-xs">
                    <dt className="text-slate-500">GSTIN</dt><dd className="font-mono text-slate-900">{v.gstin ?? '—'}</dd>
                    <dt className="text-slate-500">State</dt><dd className="text-slate-800">{stateName(v.state_code)} ({v.state_code})</dd>
                    <dt className="text-slate-500">Contact</dt>
                    <dd className="text-slate-800">
                      {v.contact_name ?? '—'}
                      {v.contact_email && <span className="block text-slate-500">{v.contact_email}</span>}
                      {v.contact_phone && <span className="block text-slate-500">{v.contact_phone}</span>}
                    </dd>
                    <dt className="text-slate-500">Terms</dt><dd className="text-slate-800">{v.payment_terms ?? '—'}</dd>
                    {v.address && (<><dt className="text-slate-500">Address</dt><dd className="text-slate-600">{v.address}</dd></>)}
                  </dl>
                  <div className="px-5 py-4">
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Approved bank accounts</div>
                    {banks.length === 0 ? (
                      <p className="text-xs text-slate-400">None on record.</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {banks.map((b) => (
                          <li key={b.id} className="flex items-center gap-2 whitespace-nowrap text-xs">
                            <span className="font-mono text-slate-900">{maskAccount(b.account_number)}</span>
                            <span className="font-mono text-slate-500">{b.ifsc}</span>
                            <span className="truncate text-slate-500">{b.bank_name}</span>
                            {b.is_primary && <Badge tone="blue">Primary</Badge>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="px-5 py-4">
                    <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500">Items &amp; GST rates</div>
                    {items.length === 0 ? (
                      <p className="text-xs text-slate-400">No items on record.</p>
                    ) : (
                      <table className="w-full text-xs">
                        <tbody className="divide-y divide-slate-100">
                          {items.map((i) => (
                            <tr key={i.id}>
                              <td className="py-1 pr-2 font-mono text-slate-500">{i.hsn}</td>
                              <td className="py-1 pr-2 text-slate-800">{i.description}</td>
                              <td className="num py-1 text-right font-medium text-slate-900">{i.gst_rate}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {editing && (
        <VendorModal
          vendor={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async (msg) => {
            setEditing(null);
            toast(msg);
            await load();
          }}
        />
      )}
      {banking && (
        <BankModal
          vendor={banking}
          onClose={() => setBanking(null)}
          onSaved={async () => {
            toast(`Bank account added for ${banking.legal_name} with manager approval (logged)`);
            setBanking(null);
            await load();
          }}
        />
      )}
      <ConfirmDialog
        open={deactivating !== null}
        title="Deactivate vendor?"
        body={<p>New invoices from <strong>{deactivating?.legal_name}</strong> will be rejected at the vendor check. Existing invoices are not changed. This is logged.</p>}
        confirmLabel="Deactivate"
        busy={busy}
        onConfirm={doDeactivate}
        onClose={() => setDeactivating(null)}
      />
    </>
  );
}

function VendorModal({ vendor, onClose, onSaved }: { vendor: Vendor | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const { toast } = useApp();
  const [f, setF] = useState<VendorForm>(() =>
    vendor
      ? { legal_name: vendor.legal_name, aliases: vendor.aliases.join(', '), gstin: vendor.gstin ?? '', state_code: vendor.state_code, address: vendor.address ?? '', contact_name: vendor.contact_name ?? '', contact_email: vendor.contact_email ?? '', contact_phone: vendor.contact_phone ?? '', payment_terms: vendor.payment_terms ?? '' }
      : emptyForm,
  );
  const [busy, setBusy] = useState(false);
  const set = (k: keyof VendorForm) => (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const value = k === 'gstin' ? e.target.value.toUpperCase() : e.target.value;
    // GSTIN starts with the state code: fill it in for the clerk.
    setF((p) => ({ ...p, [k]: value, ...(k === 'gstin' && GST_STATE_CODES[value.slice(0, 2)] ? { state_code: value.slice(0, 2) } : {}) }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.legal_name.trim()) return toast('Legal name is required', 'error');
    if (f.gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(f.gstin)) return toast('GSTIN must be 15 characters (state code + PAN + entity + Z + check)', 'error');
    const payload = {
      legal_name: f.legal_name.trim(),
      aliases: f.aliases.split(',').map((a) => a.trim()).filter(Boolean),
      gstin: f.gstin?.trim() || null,
      state_code: f.state_code,
      address: f.address?.trim() || null,
      contact_name: f.contact_name?.trim() || null,
      contact_email: f.contact_email?.trim() || null,
      contact_phone: f.contact_phone?.trim() || null,
      payment_terms: f.payment_terms?.trim() || null,
    };
    setBusy(true);
    try {
      if (vendor) {
        await updateVendor(vendor.id, payload);
        onSaved(`${payload.legal_name} updated`);
      } else {
        await addVendor(payload);
        onSaved(`${payload.legal_name} added`);
      }
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      width="max-w-2xl"
      title={vendor ? `Edit ${vendor.legal_name}` : 'Add vendor'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" form="vendor-form" loading={busy}>{vendor ? 'Save changes' : 'Add vendor'}</Button>
        </>
      }
    >
      <form id="vendor-form" onSubmit={submit} className="grid grid-cols-2 gap-3">
        <div className="col-span-2"><Label label="Legal name *"><input className={inputClass} value={f.legal_name} onChange={set('legal_name')} required /></Label></div>
        <Label label="GSTIN"><input className={cx(inputClass, 'font-mono')} value={f.gstin ?? ''} onChange={set('gstin')} maxLength={15} placeholder="27AACCP9081R1Z4" /></Label>
        <Label label="State">
          <select className={inputClass} value={f.state_code} onChange={set('state_code')}>
            {Object.entries(GST_STATE_CODES).map(([code, name]) => <option key={code} value={code}>{code} — {name}</option>)}
          </select>
        </Label>
        <div className="col-span-2"><Label label="Also known as (comma-separated)" hint="Names the vendor uses on invoices; matched after GSTIN."><input className={inputClass} value={f.aliases} onChange={set('aliases')} /></Label></div>
        <div className="col-span-2"><Label label="Address"><input className={inputClass} value={f.address ?? ''} onChange={set('address')} /></Label></div>
        <Label label="Contact name"><input className={inputClass} value={f.contact_name ?? ''} onChange={set('contact_name')} /></Label>
        <Label label="Contact email" hint="Vendor emails only ever go to this address."><input type="email" className={inputClass} value={f.contact_email ?? ''} onChange={set('contact_email')} /></Label>
        <Label label="Contact phone"><input className={inputClass} value={f.contact_phone ?? ''} onChange={set('contact_phone')} /></Label>
        <Label label="Payment terms"><input className={inputClass} value={f.payment_terms ?? ''} onChange={set('payment_terms')} /></Label>
        {!vendor && <p className="col-span-2 text-xs text-slate-500">Bank accounts are added separately and need manager approval.</p>}
      </form>
    </Modal>
  );
}

function BankModal({ vendor, onClose, onSaved }: { vendor: Vendor; onClose: () => void; onSaved: () => void }) {
  const { toast } = useApp();
  const [b, setB] = useState<NewBankAccount>({ account_number: '', ifsc: '', bank_name: '', make_primary: false });
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6,18}$/.test(b.account_number)) return toast('Account number must be 6–18 digits', 'error');
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(b.ifsc)) return toast('IFSC must be 11 characters: 4 letters, 0, then 6 letters/digits', 'error');
    setBusy(true);
    try {
      await addBankAccount(vendor.id, b);
      onSaved();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Add bank account — ${vendor.legal_name}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="violet" type="submit" form="bank-form" loading={busy}><BadgeCheck className="size-3.5" aria-hidden /> Manager approve &amp; add</Button>
        </>
      }
    >
      <div className="mb-4 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2.5 text-xs text-violet-900">
        <strong>Bank changes need manager sign-off.</strong> A changed bank account is the most common payment-fraud pattern. Confirm the new details by phone with the contact on record ({vendor.contact_name ?? 'none'}), never using details from an invoice or email. Pressing the button records the manager’s approval in the audit log.
      </div>
      <form id="bank-form" onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Label label="Account number *"><input className={cx(inputClass, 'font-mono')} value={b.account_number} onChange={(e) => setB({ ...b, account_number: e.target.value.replace(/\s/g, '') })} inputMode="numeric" required /></Label>
        <Label label="IFSC *"><input className={cx(inputClass, 'font-mono')} value={b.ifsc} onChange={(e) => setB({ ...b, ifsc: e.target.value.toUpperCase() })} maxLength={11} required /></Label>
        <div className="col-span-2"><Label label="Bank name"><input className={inputClass} value={b.bank_name} onChange={(e) => setB({ ...b, bank_name: e.target.value })} /></Label></div>
        <label className="col-span-2 flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={b.make_primary} onChange={(e) => setB({ ...b, make_primary: e.target.checked })} className="size-4 rounded border-slate-300" />
          Make this the primary account (payments without bank details go here)
        </label>
      </form>
    </Modal>
  );
}
