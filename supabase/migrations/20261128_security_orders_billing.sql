-- Torcia: security hardening, order lifecycle, ticket workflow, metered usage and paid subscriptions.
-- Additive and re-runnable. Applied to project ixvksdofruwaoolojidp on 2026-11-28.

------------------------------------------------------------------------------
-- 1. Lock down columns the browser must never write or read
------------------------------------------------------------------------------

-- merchants: owners and team members could UPDATE the whole row through RLS, which let anyone
-- switch subscription_tier_id to Pro for free. The browser may now only edit profile fields;
-- plan, status and usage counters are written by the server (service role) only.
revoke update on public.merchants from anon, authenticated;
grant update (business_name, email, phone, website, logo_url, description, country, currency, store_category, updated_at)
  on public.merchants to authenticated;
revoke insert on public.merchants from anon;

-- New merchants always start on Starter, whatever the browser sends.
create or replace function public.enforce_merchant_defaults() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    new.subscription_tier_id := (select id from public.subscription_tiers where name = 'starter' limit 1);
    new.subscription_status := 'active';
    new.ai_replies_used := 0;
    new.auto_orders_used := 0;
    new.qr_generated_used := 0;
    new.vision_ai_used := 0;
    new.usage_reset_at := now();
  end if;
  return new;
end $$;
drop trigger if exists merchants_enforce_defaults on public.merchants;
create trigger merchants_enforce_defaults before insert on public.merchants
  for each row execute function public.enforce_merchant_defaults();

-- payment_credentials: the browser never needs encrypted credentials or the live bank session token.
revoke select, insert, update on public.payment_credentials from anon, authenticated;
grant select (id, merchant_id, provider, merchant_code, token_expires_at, is_connected, last_login_at, last_error, is_active, created_at, updated_at)
  on public.payment_credentials to authenticated;
grant insert (merchant_id, provider, is_active, is_connected) on public.payment_credentials to authenticated;
grant update (is_active) on public.payment_credentials to authenticated;

-- integrations: hide Meta access/refresh tokens from the browser.
revoke select, insert, update on public.integrations from anon, authenticated;
grant select (id, merchant_id, platform, platform_id, phone_number_id, business_account_id, is_active, created_at, updated_at)
  on public.integrations to authenticated;
grant update (is_active) on public.integrations to authenticated;

-- Only owners/admins may change payment credentials (not order managers).
create or replace function public.is_merchant_admin(p_merchant_id uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1 from public.merchants m where m.id = p_merchant_id and m.user_id = auth.uid())
      or exists (select 1 from public.team_members tm where tm.merchant_id = p_merchant_id
                 and (tm.user_id = auth.uid() or tm.email = auth.email())
                 and tm.status = 'active' and tm.role in ('admin', 'sub_admin'));
end $$;

drop policy if exists "merchant_payment_credentials_delete" on public.payment_credentials;
drop policy if exists "merchant_payment_credentials_insert" on public.payment_credentials;
drop policy if exists "merchant_payment_credentials_update" on public.payment_credentials;
drop policy if exists "merchant_payment_credentials_select" on public.payment_credentials;
drop policy if exists "tenant_isolation_payment_credentials" on public.payment_credentials;
drop policy if exists "payment_credentials_admin_only" on public.payment_credentials;
create policy "payment_credentials_admin_only" on public.payment_credentials
  for all using (public.is_merchant_admin(merchant_id)) with check (public.is_merchant_admin(merchant_id));

------------------------------------------------------------------------------
-- 2. Orders: one status vocabulary, enforced, with a full audit trail
------------------------------------------------------------------------------

update public.orders set status = 'pending_payment' where status in ('pending', 'new');
update public.orders set status = 'paid' where status = 'confirmed';

alter table public.orders add column if not exists courier_name text;
alter table public.orders add column if not exists tracking_number text;
alter table public.orders add column if not exists cancel_reason text;
alter table public.orders add column if not exists paid_at timestamptz;
alter table public.orders add column if not exists processing_at timestamptz;
alter table public.orders add column if not exists shipped_at timestamptz;
alter table public.orders add column if not exists delivered_at timestamptz;
alter table public.orders add column if not exists cancelled_at timestamptz;

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check check (status in
  ('pending_payment', 'paid', 'processing', 'shipped', 'delivered', 'cancelled', 'expired', 'refunded'));

create table if not exists public.order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  from_status text,
  to_status text not null,
  actor_id uuid,
  actor_type text not null default 'user' check (actor_type in ('user', 'system', 'ai', 'webhook')),
  note text,
  customer_notified boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists order_events_order_idx on public.order_events(order_id, created_at desc);
alter table public.order_events enable row level security;
drop policy if exists "order_events_read" on public.order_events;
create policy "order_events_read" on public.order_events for select using (public.is_merchant_member(merchant_id));
revoke insert, update, delete on public.order_events from anon, authenticated;

------------------------------------------------------------------------------
-- 3. Tickets: real workflow states and timestamps
------------------------------------------------------------------------------

alter table public.tickets add column if not exists updated_at timestamptz default now();
alter table public.tickets add column if not exists resolved_at timestamptz;
alter table public.tickets add column if not exists assigned_to uuid;
alter table public.tickets add column if not exists conversation_id uuid references public.conversations(id) on delete set null;
update public.tickets set priority = 'medium' where priority is null or priority not in ('low', 'medium', 'high', 'urgent');
alter table public.tickets alter column priority set default 'medium';
alter table public.tickets drop constraint if exists tickets_status_check;
alter table public.tickets add constraint tickets_status_check check (status in ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed'));
alter table public.tickets drop constraint if exists tickets_priority_check;
alter table public.tickets add constraint tickets_priority_check check (priority in ('low', 'medium', 'high', 'urgent'));

------------------------------------------------------------------------------
-- 4. Audit log for sensitive actions (credentials, plan changes, order status)
------------------------------------------------------------------------------

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid references public.merchants(id) on delete cascade,
  actor_id uuid,
  actor_type text not null default 'user',
  action text not null,
  details jsonb not null default '{}'::jsonb,
  ip text,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_merchant_idx on public.audit_logs(merchant_id, created_at desc);
alter table public.audit_logs enable row level security;
drop policy if exists "audit_logs_admin_read" on public.audit_logs;
create policy "audit_logs_admin_read" on public.audit_logs for select using (public.is_merchant_admin(merchant_id));
revoke insert, update, delete on public.audit_logs from anon, authenticated;

------------------------------------------------------------------------------
-- 5. Metered usage: one atomic function, monthly reset, -1 = unlimited
------------------------------------------------------------------------------

alter table public.merchants add column if not exists current_period_end timestamptz;

-- Returns true and counts one unit if the merchant is within its plan limit.
-- metric: 'ai_reply' | 'auto_order' | 'vision'
create or replace function public.consume_usage(p_merchant_id uuid, p_metric text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  m record;
  t record;
begin
  select * into m from public.merchants where id = p_merchant_id for update;
  if not found then return false; end if;

  -- Paid plan lapsed: fall back to Starter limits.
  if m.current_period_end is not null and m.current_period_end < now() then
    select * into t from public.subscription_tiers where name = 'starter';
  else
    select * into t from public.subscription_tiers where id = m.subscription_tier_id;
    if not found then select * into t from public.subscription_tiers where name = 'starter'; end if;
  end if;

  -- New calendar month (Nepal time): reset counters.
  if m.usage_reset_at is null or date_trunc('month', m.usage_reset_at at time zone 'Asia/Kathmandu')
       < date_trunc('month', now() at time zone 'Asia/Kathmandu') then
    update public.merchants set ai_replies_used = 0, auto_orders_used = 0, qr_generated_used = 0,
      vision_ai_used = 0, usage_reset_at = now() where id = p_merchant_id;
    m.ai_replies_used := 0; m.auto_orders_used := 0; m.vision_ai_used := 0;
  end if;

  if p_metric = 'ai_reply' then
    if t.max_ai_replies <> -1 and m.ai_replies_used >= t.max_ai_replies then return false; end if;
    update public.merchants set ai_replies_used = ai_replies_used + 1 where id = p_merchant_id;
  elsif p_metric = 'auto_order' then
    if t.max_auto_orders <> -1 and m.auto_orders_used >= t.max_auto_orders then return false; end if;
    update public.merchants set auto_orders_used = auto_orders_used + 1, qr_generated_used = qr_generated_used + 1 where id = p_merchant_id;
  elsif p_metric = 'vision' then
    if not t.vision_ai_enabled then return false; end if;
    update public.merchants set vision_ai_used = vision_ai_used + 1 where id = p_merchant_id;
  else
    return false;
  end if;

  insert into public.usage_records (merchant_id, metric, count, period_start, period_end)
  values (p_merchant_id, p_metric, 1,
          date_trunc('month', now() at time zone 'Asia/Kathmandu')::date,
          (date_trunc('month', now() at time zone 'Asia/Kathmandu') + interval '1 month - 1 day')::date);
  return true;
end $$;
revoke all on function public.consume_usage(uuid, text) from public, anon, authenticated;

------------------------------------------------------------------------------
-- 6. Paid subscriptions via Fonepay
------------------------------------------------------------------------------

create table if not exists public.subscription_payments (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  tier_id uuid not null references public.subscription_tiers(id),
  reference text not null unique,
  provider text not null default 'fonepay' check (provider in ('fonepay')),
  amount_npr numeric(12, 2) not null check (amount_npr > 0),
  months integer not null default 1 check (months between 1 and 12),
  status text not null default 'awaiting_payment' check (status in ('awaiting_payment', 'paid', 'failed', 'expired')),
  validation_trace_id text,
  bank_txn_id text,
  paid_amount_npr numeric(12, 2),
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '5 minutes'),
  paid_at timestamptz
);
create index if not exists subscription_payments_merchant_idx on public.subscription_payments(merchant_id, created_at desc);
alter table public.subscription_payments enable row level security;
drop policy if exists "subscription_payments_admin_read" on public.subscription_payments;
create policy "subscription_payments_admin_read" on public.subscription_payments for select using (public.is_merchant_admin(merchant_id));
revoke insert, update, delete on public.subscription_payments from anon, authenticated;

-- Marks a payment paid and extends the plan exactly once (safe under concurrent webhook + polling).
-- Returns true only for the caller that activated it.
create or replace function public.activate_subscription(p_payment_id uuid, p_bank_txn_id text, p_paid_amount numeric)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  p record;
  start_from timestamptz;
begin
  update public.subscription_payments
     set status = 'paid', bank_txn_id = p_bank_txn_id, paid_amount_npr = p_paid_amount, paid_at = now()
   where id = p_payment_id and status in ('awaiting_payment', 'failed', 'expired')
  returning * into p;
  if not found then return false; end if;

  if p_paid_amount < p.amount_npr then
    -- Underpaid: record the money but do not activate.
    update public.subscription_payments set status = 'failed' where id = p.id;
    return false;
  end if;

  select greatest(coalesce(current_period_end, now()), now()) into start_from from public.merchants where id = p.merchant_id;
  update public.merchants
     set subscription_tier_id = p.tier_id,
         subscription_status = 'active',
         current_period_end = start_from + make_interval(months => p.months)
   where id = p.merchant_id;

  insert into public.audit_logs (merchant_id, actor_type, action, details)
  values (p.merchant_id, 'system', 'subscription.activated',
          jsonb_build_object('reference', p.reference, 'tier_id', p.tier_id, 'months', p.months, 'paid', p_paid_amount, 'bank_txn_id', p_bank_txn_id));
  return true;
end $$;
revoke all on function public.activate_subscription(uuid, text, numeric) from public, anon, authenticated;

-- Tiers are public pricing; everything else about them is read-only for clients.
revoke insert, update, delete on public.subscription_tiers from anon, authenticated;

-- Realtime for the new workflow tables the dashboard listens to.
do $$ begin
  begin alter publication supabase_realtime add table public.tickets; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.subscription_payments; exception when duplicate_object then null; end;
end $$;

------------------------------------------------------------------------------
-- 7. Inbox: assign conversations to team members (assigned_to points at the unused
--    legacy merchant_users table, so add a proper column)
------------------------------------------------------------------------------
alter table public.conversations add column if not exists assigned_member_id uuid references public.team_members(id) on delete set null;
