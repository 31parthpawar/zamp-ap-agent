-- AP Invoice Agent — database schema
-- Run once in the Supabase SQL editor, then run seed.sql.
-- RLS is enabled on every table with NO policies: only the server (service role key) can read/write.

create extension if not exists pgcrypto;

-- ---------- Master data ----------

create table if not exists company (
  id          int primary key default 1 check (id = 1),
  legal_name  text not null,
  gstin       text not null,
  state_code  text not null,
  address     text
);

create table if not exists vendors (
  id             text primary key default gen_random_uuid()::text,
  legal_name     text not null,
  aliases        text[] not null default '{}',
  gstin          text unique,
  state_code     text not null,
  status         text not null default 'active' check (status in ('active', 'deactivated')),
  address        text,
  contact_name   text,
  contact_email  text,
  contact_phone  text,
  payment_terms  text,
  created_at     timestamptz not null default now()
);

create table if not exists vendor_bank_accounts (
  id              bigserial primary key,
  vendor_id       text not null references vendors(id) on delete cascade,
  account_number  text not null,
  ifsc            text not null,
  bank_name       text,
  is_primary      boolean not null default false,
  created_at      timestamptz not null default now()
);

create table if not exists vendor_items (
  id           bigserial primary key,
  vendor_id    text not null references vendors(id) on delete cascade,
  hsn          text not null,
  description  text not null,
  gst_rate     numeric not null  -- total GST % for this item (e.g. 18 = 9% CGST + 9% SGST, or 18% IGST)
);

create table if not exists purchase_orders (
  po_number     text primary key,
  vendor_id     text not null references vendors(id),
  po_date       date not null,
  status        text not null default 'open' check (status in ('open', 'closed', 'cancelled')),
  payment_mode  text not null default 'full_order' check (payment_mode in ('full_order', 'per_delivery')),
  total         numeric not null
);

create table if not exists po_lines (
  po_number    text not null references purchase_orders(po_number) on delete cascade,
  line_no      int not null,
  hsn          text,
  description  text not null,
  qty_ordered  numeric not null,
  unit         text,
  rate         numeric not null,
  qty_billed   numeric not null default 0,  -- ledger: updated only when an invoice is approved / partially approved
  primary key (po_number, line_no)
);

create table if not exists grns (
  grn_number     text primary key,
  po_number      text not null references purchase_orders(po_number) on delete cascade,
  received_date  date not null
);

create table if not exists grn_lines (
  grn_number    text not null references grns(grn_number) on delete cascade,
  po_line_no    int not null,
  qty_received  numeric not null,
  qty_accepted  numeric not null,
  primary key (grn_number, po_line_no)
);

-- ---------- Invoices ----------

create table if not exists invoices (
  id                  uuid primary key default gen_random_uuid(),
  file_name           text not null,
  file_hash           text not null,
  file_url            text,               -- storage path inside the 'invoices' bucket
  status              text not null default 'Queued',
  review_list         text,               -- 'Critical' | 'Major' | 'Low score' | null
  pending_status      text,               -- status to apply after manager approval
  score               int,
  is_scan             boolean,
  vendor_id           text,
  invoice_number      text,
  invoice_number_norm text,
  invoice_date        date,
  due_date            date,
  total_amount        numeric,
  extracted           jsonb,
  corrected           jsonb,
  reason_codes        jsonb not null default '[]',
  stages              jsonb not null default '[]',
  match_table         jsonb,
  explanation         text,
  next_action         text,
  vendor_email_draft  jsonb,
  matched_po          text,
  approved_amount     numeric,
  held_amount         numeric,
  duplicate_of        uuid,
  ledger_applied      jsonb,              -- [{po_number, line_no, qty}] written when ledger is updated
  error               text,
  attempts            int not null default 0,
  queue_position      bigserial,
  processing_started_at timestamptz,
  processed_at        timestamptz,
  created_at          timestamptz not null default now()
);
create index if not exists invoices_status_idx on invoices(status);
create index if not exists invoices_vendor_idx on invoices(vendor_id);
create index if not exists invoices_hash_idx on invoices(file_hash);

create table if not exists audit_log (
  id          bigserial primary key,
  invoice_id  uuid references invoices(id) on delete cascade,
  vendor_id   text,
  action      text not null check (action in ('field_edit', 'override', 'approve', 'reject', 'manager_approve', 'bank_change', 'vendor_edit', 'vendor_add', 'deactivate', 'alias_add', 'rerun')),
  field       text,
  old_value   text,
  new_value   text,
  reason      text,
  created_at  timestamptz not null default now()
);

-- ---------- App state and caches (caches survive Reset demo so runs are identical) ----------

create table if not exists app_state (
  id           int primary key default 1 check (id = 1),
  queue_state  text not null default 'running' check (queue_state in ('running', 'paused'))
);
insert into app_state (id, queue_state) values (1, 'running') on conflict (id) do nothing;

create table if not exists extraction_cache (
  file_hash   text primary key,
  extracted   jsonb not null,
  created_at  timestamptz not null default now()
);

create table if not exists ai_text_cache (
  key         text primary key,
  text        text not null,
  created_at  timestamptz not null default now()
);

-- ---------- RLS: enabled everywhere, no policies (server-only access via service role) ----------

alter table company               enable row level security;
alter table vendors               enable row level security;
alter table vendor_bank_accounts  enable row level security;
alter table vendor_items          enable row level security;
alter table purchase_orders       enable row level security;
alter table po_lines              enable row level security;
alter table grns                  enable row level security;
alter table grn_lines             enable row level security;
alter table invoices              enable row level security;
alter table audit_log             enable row level security;
alter table app_state             enable row level security;
alter table extraction_cache      enable row level security;
alter table ai_text_cache         enable row level security;

-- ---------- Queue: atomically claim the next invoice ----------
-- Returns the claimed invoice, or nothing if the queue is paused, another invoice is
-- already processing, or nothing is queued. Invoices stuck in Processing (serverless
-- function timed out) are re-queued once, then marked Couldn't read.

create or replace function claim_next_invoice() returns setof invoices
language plpgsql as $$
declare
  v_state text;
  v_id uuid;
begin
  select queue_state into v_state from app_state where id = 1 for update;  -- serialises concurrent claims

  update invoices
     set status = case when attempts >= 2 then 'Couldn''t read' else 'Queued' end,
         error  = case when attempts >= 2 then 'Processing timed out' else error end
   where status = 'Processing'
     and processing_started_at < now() - interval '3 minutes';

  if v_state <> 'running' then return; end if;
  if exists (select 1 from invoices where status = 'Processing') then return; end if;

  select id into v_id from invoices where status = 'Queued' order by queue_position limit 1;
  if v_id is null then return; end if;

  return query
    update invoices
       set status = 'Processing', processing_started_at = now(), attempts = attempts + 1
     where id = v_id
    returning *;
end $$;

-- ---------- Storage bucket for uploaded PDFs (private) ----------
insert into storage.buckets (id, name, public)
values ('invoices', 'invoices', false)
on conflict (id) do nothing;