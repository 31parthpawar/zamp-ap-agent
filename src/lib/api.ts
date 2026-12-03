// Client data layer: one function per API endpoint.
// The browser only ever talks to /api/* (never Supabase). With NEXT_PUBLIC_USE_MOCK=1 every
// function is served from an in-memory mock store instead, including a simulated live queue.

import type {
  AuditEntry, DashboardStats, EditRequest, ExtractedFieldKey, ExtractedInvoice, InvoiceDetail, InvoiceRecord,
  InvoiceStatus, PosPayload, QueueSnapshot, QueueState, ReasonCode, ReviewList, SampleInfo, StageState, Vendor,
  VendorBankAccount, VendorsPayload,
} from '@/types';
import { CONFIG } from '@/config';
import * as m from '@/lib/mock';

export const USE_MOCK = process.env.NEXT_PUBLIC_USE_MOCK === '1';

/** Statuses after which the pipeline is finished for this invoice. */
export const FINAL_STATUSES: InvoiceStatus[] = [
  'Approved', 'Approved with note', 'Partially approved', 'Needs review', 'Awaiting manager approval', 'Rejected', "Couldn't read",
];
export const isFinal = (s: InvoiceStatus) => FINAL_STATUSES.includes(s);

export interface NewBankAccount {
  account_number: string;
  ifsc: string;
  bank_name: string;
  make_primary: boolean;
}

export type NewVendor = Omit<Vendor, 'id' | 'status'> & { id?: string };

// ---------- HTTP helper ----------

async function req<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(path, {
    cache: 'no-store',
    ...rest,
    ...(json !== undefined ? { body: JSON.stringify(json), headers: { 'Content-Type': 'application/json' } } : {}),
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // non-JSON body
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error;
    throw new Error(msg || `Request failed: ${res.status} ${res.statusText}`);
  }
  return data as T;
}

// ---------- Public API ----------

export async function getQueue(): Promise<QueueSnapshot> {
  if (USE_MOCK) return mock().queue();
  return req('/api/queue');
}

export async function setQueueState(state: QueueState): Promise<QueueSnapshot> {
  if (USE_MOCK) return mock().setQueueState(state);
  return req('/api/queue', { method: 'POST', json: { action: state === 'paused' ? 'pause' : 'resume' } });
}

export async function queueTick(): Promise<{ processed: string | null; idle: boolean }> {
  if (USE_MOCK) return { processed: null, idle: true };
  return req('/api/queue/tick', { method: 'POST' });
}

export async function listInvoices(params?: { status?: InvoiceStatus; review_list?: ReviewList }): Promise<InvoiceRecord[]> {
  if (USE_MOCK) return mock().list(params);
  const q = new URLSearchParams();
  if (params?.status) q.set('status', params.status);
  if (params?.review_list) q.set('review_list', params.review_list);
  const qs = q.toString();
  return req(`/api/invoices${qs ? `?${qs}` : ''}`);
}

export async function getInvoice(id: string): Promise<InvoiceDetail> {
  if (USE_MOCK) return mock().detail(id);
  return req(`/api/invoices/${encodeURIComponent(id)}`);
}

/** Live updates for one invoice. Returns an unsubscribe function. */
export function subscribeInvoice(id: string, onUpdate: (inv: InvoiceRecord) => void, onPing?: () => void): () => void {
  if (USE_MOCK) return mock().subscribe(id, onUpdate);
  const es = new EventSource(`/api/invoices/${encodeURIComponent(id)}/stream`);
  es.addEventListener('ping', () => onPing?.());
  es.addEventListener('invoice', (e) => {
    try {
      const inv = JSON.parse((e as MessageEvent<string>).data) as InvoiceRecord;
      onUpdate(inv);
      if (isFinal(inv.status)) es.close();
    } catch {
      // ignore malformed event
    }
  });
  // Close on `done`, otherwise EventSource would reconnect when the server ends the stream.
  es.addEventListener('done', () => es.close());
  return () => es.close();
}

export async function uploadInvoices(files: File[]): Promise<{ ids: string[] }> {
  if (USE_MOCK) return mock().upload(files);
  const form = new FormData();
  for (const f of files) form.append('files', f, f.name);
  return req('/api/upload', { method: 'POST', body: form });
}

export async function trySample(file: string): Promise<{ ids: string[] }> {
  const res = await fetch(`/samples/${encodeURIComponent(file)}`);
  if (!res.ok) throw new Error(`Sample ${file} not found`);
  const blob = await res.blob();
  return uploadInvoices([new File([blob], file, { type: 'application/pdf' })]);
}

export async function editInvoice(id: string, body: EditRequest): Promise<InvoiceRecord> {
  if (USE_MOCK) return mock().edit(id, body);
  return req(`/api/invoices/${encodeURIComponent(id)}/edit`, { method: 'POST', json: body });
}

export async function rerunChecks(id: string): Promise<InvoiceRecord> {
  if (USE_MOCK) return mock().action(id, 'rerun');
  return req(`/api/invoices/${encodeURIComponent(id)}/rerun`, { method: 'POST', json: {} });
}

export async function approveInvoice(id: string): Promise<InvoiceRecord> {
  if (USE_MOCK) return mock().action(id, 'approve');
  return req(`/api/invoices/${encodeURIComponent(id)}/approve`, { method: 'POST', json: {} });
}

export async function rejectInvoice(id: string, reason: string): Promise<InvoiceRecord> {
  if (USE_MOCK) return mock().action(id, 'reject', reason);
  return req(`/api/invoices/${encodeURIComponent(id)}/reject`, { method: 'POST', json: { reason } });
}

export async function overrideInvoice(id: string, reason: string): Promise<InvoiceRecord> {
  if (USE_MOCK) return mock().action(id, 'override', reason);
  return req(`/api/invoices/${encodeURIComponent(id)}/override`, { method: 'POST', json: { reason } });
}

export async function managerApprove(id: string): Promise<InvoiceRecord> {
  if (USE_MOCK) return mock().action(id, 'manager_approve');
  return req(`/api/invoices/${encodeURIComponent(id)}/manager-approve`, { method: 'POST', json: {} });
}

export async function saveAlias(id: string): Promise<InvoiceRecord> {
  if (USE_MOCK) return mock().action(id, 'alias_add');
  return req(`/api/invoices/${encodeURIComponent(id)}/save-alias`, { method: 'POST', json: {} });
}

export async function getDashboard(): Promise<DashboardStats> {
  if (USE_MOCK) return mock().dashboard();
  return req('/api/dashboard');
}

export async function getVendors(): Promise<VendorsPayload> {
  if (USE_MOCK) return mock().vendors();
  return req('/api/vendors');
}

export async function addVendor(v: NewVendor): Promise<Vendor> {
  if (USE_MOCK) return mock().addVendor(v);
  return req('/api/vendors', { method: 'POST', json: v });
}

export async function updateVendor(id: string, patch: Partial<Vendor>): Promise<Vendor> {
  if (USE_MOCK) return mock().updateVendor(id, patch);
  return req(`/api/vendors/${encodeURIComponent(id)}`, { method: 'PATCH', json: patch });
}

export async function deactivateVendor(id: string): Promise<Vendor> {
  if (USE_MOCK) return mock().updateVendor(id, { status: 'deactivated' }, 'deactivate');
  return req(`/api/vendors/${encodeURIComponent(id)}/deactivate`, { method: 'POST', json: {} });
}

/** Only called after the manager button is pressed — hence manager_approved: true. */
export async function addBankAccount(vendorId: string, b: NewBankAccount): Promise<VendorBankAccount> {
  if (USE_MOCK) return mock().addBank(vendorId, b);
  return req(`/api/vendors/${encodeURIComponent(vendorId)}/bank`, { method: 'POST', json: { ...b, manager_approved: true } });
}

export async function getPos(): Promise<PosPayload> {
  if (USE_MOCK) return mock().pos();
  return req('/api/pos');
}

export async function resetDemo(): Promise<{ ok: true }> {
  if (USE_MOCK) return mock().reset();
  return req('/api/reset', { method: 'POST', json: {} });
}

export async function getSamples(): Promise<SampleInfo[]> {
  const res = await fetch('/samples/manifest.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('Could not load sample list');
  return res.json();
}

// =====================================================================================
// Mock store (NEXT_PUBLIC_USE_MOCK=1). Created lazily, so it never runs in real mode.
// =====================================================================================

type MockAction = 'rerun' | 'approve' | 'reject' | 'override' | 'manager_approve' | 'alias_add';
type Listener = (inv: InvoiceRecord) => void;

let store: ReturnType<typeof createMockStore> | null = null;
function mock() {
  if (!store) store = createMockStore();
  return store;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clone = <T,>(x: T): T => structuredClone(x);

function createMockStore() {
  let invoices = m.initialMockInvoices();
  let queueState: QueueState = m.mockQueueState;
  let audit: AuditEntry[] = clone(m.mockAudit);
  let vendors = clone(m.mockVendors);
  let banks = clone(m.mockBankAccounts);
  const items = clone(m.mockVendorItems);
  const pdfUrls = new Map<string, string>();
  const listeners = new Map<string, Set<Listener>>();
  let simulating = false;
  let seq = 100;
  let epoch = 0; // bumped on reset so an in-flight simulation stops

  const latency = () => sleep(120);
  const find = (id: string) => {
    const inv = invoices.find((i) => i.id === id);
    if (!inv) throw new Error(`Invoice ${id} not found`);
    return inv;
  };
  const notify = (inv: InvoiceRecord) => listeners.get(inv.id)?.forEach((fn) => fn(clone(inv)));
  const log = (e: Omit<AuditEntry, 'id' | 'created_at'>) =>
    audit.push({ ...e, id: ++seq, created_at: new Date().toISOString() });

  // --- simulated queue: one invoice at a time, ~700 ms per step ---
  async function pump() {
    if (simulating || queueState === 'paused') return;
    const next = invoices.filter((i) => i.status === 'Queued').sort((a, b) => a.queue_position - b.queue_position)[0];
    if (!next) return;
    simulating = true;
    try {
      await simulate(next.id, epoch);
    } finally {
      simulating = false;
    }
    void pump();
  }

  async function simulate(id: string, myEpoch: number) {
    const inv = find(id);
    const dup = invoices.filter((i) => i.file_name === '02_split_part1.pdf' && i.id !== id && i.processed_at)[0];
    const target = m.buildSampleRecord(m.specFor(inv.file_name), id, Date.parse(inv.created_at));
    if (target.duplicate_of) target.duplicate_of = dup?.id ?? null;
    const alive = () => epoch === myEpoch && invoices.includes(inv);

    inv.status = 'Processing';
    inv.queue_position = 0;
    notify(inv);
    for (let i = 0; i < target.stages.length; i++) {
      const goal: StageState = target.stages[i];
      const cur = inv.stages[i];
      await sleep(250);
      if (!alive()) return;
      if (goal.status === 'skipped') {
        Object.assign(cur, { status: 'skipped', messages: goal.messages });
        notify(inv);
        continue;
      }
      Object.assign(cur, { status: 'running', started_at: new Date().toISOString(), messages: [], checks: [] });
      notify(inv);
      for (const msg of goal.messages) {
        await sleep(goal.name === 'read' ? 900 : 700);
        if (!alive()) return;
        cur.messages = [...cur.messages, { ...msg, at: new Date().toISOString() }];
        notify(inv);
      }
      await sleep(300);
      if (!alive()) return;
      // Reveal the data each stage produces as soon as it finishes.
      if (goal.name === 'read') Object.assign(inv, { extracted: target.extracted, is_scan: target.is_scan, invoice_number: target.invoice_number, invoice_date: target.invoice_date, due_date: target.due_date, total_amount: target.total_amount });
      if (goal.name === 'vendor') inv.vendor_id = target.vendor_id;
      if (goal.name === 'match') Object.assign(inv, { match_table: target.match_table, matched_po: target.matched_po });
      Object.assign(cur, { status: goal.status, ended_at: new Date().toISOString(), checks: goal.checks });
      notify(inv);
    }
    const { stages: _stages, created_at: _c, ...final } = target;
    void _stages; void _c;
    Object.assign(inv, final, { processed_at: new Date().toISOString() });
    notify(inv);
  }

  // --- mini decision for mock edits (mirrors stage 7 rules) ---
  function decide(inv: InvoiceRecord) {
    const codes = inv.reason_codes;
    const s = CONFIG.score;
    inv.score = s.start - codes.filter((c) => c.severity === 'Minor').length * s.minorPenalty - codes.filter((c) => c.severity === 'Major').length * s.majorPenalty;
    let status: InvoiceStatus;
    let list: ReviewList | null = null;
    if (codes.some((c) => c.code.startsWith('DUPLICATE'))) status = 'Rejected';
    else if (codes.some((c) => c.severity === 'Critical')) [status, list] = ['Needs review', 'Critical'];
    else if (codes.some((c) => c.severity === 'Major')) [status, list] = ['Needs review', 'Major'];
    else if (inv.score < s.noteMin) [status, list] = ['Needs review', 'Low score'];
    else if (inv.held_amount) status = 'Partially approved';
    else status = inv.score >= s.approveMin ? 'Approved' : 'Approved with note';
    inv.pending_status = null;
    if (status.startsWith('Approved') || status === 'Partially approved') {
      if ((inv.total_amount ?? 0) > CONFIG.approvalLimit) [inv.pending_status, status] = [status, 'Awaiting manager approval'];
    }
    inv.status = status;
    inv.review_list = list;
    const decideStage = inv.stages.find((x) => x.name === 'decide');
    if (decideStage) {
      decideStage.messages = [...decideStage.messages, { at: new Date().toISOString(), text: `Re-checked after clerk edit: score ${inv.score}/100 → ${status}${list ? ` — ${list} list` : ''}`, level: 'info' }];
    }
    if (codes.length === 0) {
      inv.explanation = 'After the clerk’s corrections every check passes, so the invoice follows the normal approval rules.';
      inv.next_action = status === 'Awaiting manager approval' ? 'Manager to review and approve.' : 'Ready for the next payment run.';
      inv.vendor_email_draft = null;
    }
  }

  return {
    async queue(): Promise<QueueSnapshot> {
      await latency();
      void pump();
      return clone({
        state: queueState,
        processing: invoices.find((i) => i.status === 'Processing') ?? null,
        queued: invoices.filter((i) => i.status === 'Queued').sort((a, b) => a.queue_position - b.queue_position),
      });
    },
    async setQueueState(state: QueueState) {
      queueState = state;
      void pump();
      return this.queue();
    },
    async list(params?: { status?: InvoiceStatus; review_list?: ReviewList }) {
      await latency();
      return clone(
        invoices
          .filter((i) => (!params?.status || i.status === params.status) && (!params?.review_list || i.review_list === params.review_list))
          .sort((a, b) => b.created_at.localeCompare(a.created_at)),
      );
    },
    async detail(id: string): Promise<InvoiceDetail> {
      await latency();
      const inv = find(id);
      const dup = inv.duplicate_of ? invoices.find((i) => i.id === inv.duplicate_of) : null;
      return clone({
        invoice: inv,
        vendor: vendors.find((v) => v.id === inv.vendor_id) ?? null,
        audit: audit.filter((a) => a.invoice_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at)),
        pdf_url: pdfUrls.get(id) ?? `/samples/${inv.file_name}`,
        duplicate_of: dup
          ? { id: dup.id, file_name: dup.file_name, invoice_number: dup.invoice_number, invoice_date: dup.invoice_date, total_amount: dup.total_amount, status: dup.status }
          : null,
      });
    },
    subscribe(id: string, fn: Listener) {
      if (!listeners.has(id)) listeners.set(id, new Set());
      listeners.get(id)!.add(fn);
      const inv = invoices.find((i) => i.id === id);
      if (inv) setTimeout(() => fn(clone(inv)), 0);
      void pump();
      return () => listeners.get(id)?.delete(fn);
    },
    async upload(files: File[]) {
      await latency();
      const maxPos = Math.max(0, ...invoices.map((i) => i.queue_position));
      const ids = files.map((file, i) => {
        const id = `mock-u${++seq}`;
        invoices.push(m.queuedRecord(id, file.name, Date.now() + i, maxPos + i + 1));
        if (typeof URL !== 'undefined' && URL.createObjectURL) pdfUrls.set(id, URL.createObjectURL(file));
        return id;
      });
      void pump();
      return { ids };
    },
    async edit(id: string, body: EditRequest) {
      await latency();
      const inv = find(id);
      if (!inv.extracted) throw new Error('Nothing to edit: invoice has not been read yet');
      const base: ExtractedInvoice = clone(inv.corrected ?? inv.extracted);
      const changed: string[] = [];
      for (const [k, v] of Object.entries(body.fields ?? {}) as [ExtractedFieldKey, string | number | null][]) {
        const field = base[k] as { value: unknown; confidence: number };
        log({ invoice_id: id, vendor_id: null, action: 'field_edit', field: k, old_value: field.value == null ? null : String(field.value), new_value: v == null ? null : String(v), reason: null });
        field.value = v;
        field.confidence = 1;
        changed.push(k);
      }
      if (body.lines) {
        log({ invoice_id: id, vendor_id: null, action: 'field_edit', field: 'lines', old_value: `${base.lines.length} lines`, new_value: `${body.lines.length} lines`, reason: null });
        base.lines = body.lines;
        changed.push('lines');
      }
      inv.corrected = base;
      inv.reason_codes = inv.reason_codes.filter((c: ReasonCode) => !c.field || !changed.some((k) => c.field === k || c.field!.startsWith(k)));
      if (body.fields?.invoice_number !== undefined) inv.invoice_number = String(body.fields.invoice_number ?? '');
      if (typeof body.fields?.total === 'number') inv.total_amount = body.fields.total;
      log({ invoice_id: id, vendor_id: null, action: 'rerun', field: null, old_value: null, new_value: null, reason: 'Re-ran checks from Validate after edit' });
      decide(inv);
      notify(inv);
      return clone(inv);
    },
    async action(id: string, action: MockAction, reason?: string) {
      await latency();
      const inv = find(id);
      if (action === 'rerun') decide(inv);
      if (action === 'approve') Object.assign(inv, { status: 'Approved', review_list: null, approved_amount: inv.total_amount, held_amount: null });
      if (action === 'override') Object.assign(inv, { status: 'Approved', review_list: null, approved_amount: inv.total_amount, held_amount: null, next_action: 'Approved by clerk override (logged).' });
      if (action === 'reject') Object.assign(inv, { status: 'Rejected', review_list: null, next_action: 'Rejected by clerk.' });
      if (action === 'manager_approve') Object.assign(inv, { status: inv.pending_status ?? 'Approved', pending_status: null, next_action: 'Manager approved. Ready for the next payment run.' });
      if (action === 'alias_add') {
        const v = vendors.find((x) => x.id === inv.vendor_id);
        const name = (inv.corrected ?? inv.extracted)?.vendor_name.value;
        if (v && name && !v.aliases.includes(name)) v.aliases.push(name);
        inv.reason_codes = inv.reason_codes.filter((c) => c.code !== 'VENDOR_NAME_VARIANT');
        decide(inv);
      }
      log({ invoice_id: id, vendor_id: action === 'alias_add' ? inv.vendor_id : null, action, field: null, old_value: null, new_value: action === 'alias_add' ? (inv.corrected ?? inv.extracted)?.vendor_name.value ?? null : inv.status, reason: reason ?? null });
      notify(inv);
      return clone(inv);
    },
    async dashboard(): Promise<DashboardStats> {
      await latency();
      const done = invoices.filter((i) => isFinal(i.status));
      const auto = done.filter((i) => ['Approved', 'Approved with note', 'Partially approved'].includes(i.status)).length;
      const by_status: Partial<Record<InvoiceStatus, number>> = {};
      for (const i of invoices) by_status[i.status] = (by_status[i.status] ?? 0) + 1;
      const duplicates = done.filter((i) => i.duplicate_of).reduce((a, i) => a + (i.total_amount ?? 0), 0);
      const fraud = done.filter((i) => i.review_list === 'Critical').reduce((a, i) => a + (i.total_amount ?? 0), 0);
      return {
        processed: done.length,
        auto_approved: auto,
        auto_approved_pct: done.length ? Math.round((auto / done.length) * 1000) / 10 : 0,
        on_hold: {
          Critical: done.filter((i) => i.review_list === 'Critical').length,
          Major: done.filter((i) => i.review_list === 'Major').length,
          'Low score': done.filter((i) => i.review_list === 'Low score').length,
        },
        awaiting_manager: done.filter((i) => i.status === 'Awaiting manager approval').length,
        money_stopped: { duplicates, fraud, total: duplicates + fraud },
        by_status,
      };
    },
    async vendors(): Promise<VendorsPayload> {
      await latency();
      return clone({ vendors, bank_accounts: banks, items });
    },
    async addVendor(v: NewVendor): Promise<Vendor> {
      await latency();
      if (v.gstin && vendors.some((x) => x.gstin === v.gstin)) throw new Error(`A vendor with GSTIN ${v.gstin} already exists`);
      const vendor: Vendor = { ...v, id: v.id || `V${String(vendors.length + 1).padStart(3, '0')}`, status: 'active' };
      vendors.push(vendor);
      log({ invoice_id: null, vendor_id: vendor.id, action: 'vendor_add', field: null, old_value: null, new_value: vendor.legal_name, reason: null });
      return clone(vendor);
    },
    async updateVendor(id: string, patch: Partial<Vendor>, action: 'vendor_edit' | 'deactivate' = 'vendor_edit'): Promise<Vendor> {
      await latency();
      const v = vendors.find((x) => x.id === id);
      if (!v) throw new Error(`Vendor ${id} not found`);
      Object.assign(v, patch, { id });
      log({ invoice_id: null, vendor_id: id, action, field: null, old_value: null, new_value: JSON.stringify(patch), reason: null });
      return clone(v);
    },
    async addBank(vendorId: string, b: NewBankAccount): Promise<VendorBankAccount> {
      await latency();
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(b.ifsc)) throw new Error('IFSC must be 11 characters: 4 letters, 0, then 6 letters/digits');
      if (b.make_primary) banks = banks.map((x) => (x.vendor_id === vendorId ? { ...x, is_primary: false } : x));
      const acct: VendorBankAccount = { id: ++seq, vendor_id: vendorId, account_number: b.account_number, ifsc: b.ifsc, bank_name: b.bank_name || null, is_primary: b.make_primary || !banks.some((x) => x.vendor_id === vendorId) };
      banks.push(acct);
      log({ invoice_id: null, vendor_id: vendorId, action: 'bank_change', field: 'bank_account', old_value: null, new_value: `••••${b.account_number.slice(-4)} / ${b.ifsc}`, reason: 'Manager approved' });
      return clone(acct);
    },
    async pos(): Promise<PosPayload> {
      await latency();
      return clone({
        pos: m.mockPurchaseOrders.map((p) => ({ ...p, vendor_name: vendors.find((v) => v.id === p.vendor_id)?.legal_name ?? p.vendor_id })),
        lines: m.mockPoLines,
        grns: m.mockGrns,
        grn_lines: m.mockGrnLines,
      });
    },
    async reset(): Promise<{ ok: true }> {
      await latency();
      epoch++;
      invoices = [];
      audit = [];
      queueState = 'running';
      vendors = clone(m.mockVendors);
      banks = clone(m.mockBankAccounts);
      pdfUrls.clear();
      return { ok: true };
    },
  };
}
