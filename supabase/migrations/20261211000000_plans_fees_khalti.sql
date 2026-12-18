-- Plans Free / Pro / Enterprise with Torcia's fee on dynamic-QR payments, Khalti plan payments,
-- and onboarding progress.
--
-- Fee: a % of every customer payment confirmed by the bank through dynamic QR (Fonepay or NepalPay),
-- set per plan, snapshotted per order in platform_fees, and billed monthly together with the plan.
-- Prices and limits are unchanged; only names and the fee % are new.

-- ── Plans ───────────────────────────────────────────────────────────────────
alter table public.subscription_tiers add column if not exists transaction_fee_pct numeric(5,2) not null default 0;
alter table public.subscription_tiers drop constraint if exists subscription_tiers_fee_pct_check;
alter table public.subscription_tiers add constraint subscription_tiers_fee_pct_check check (transaction_fee_pct between 0 and 10);

-- Internal names stay starter / plus / pro so existing code, payments and merchants keep working.
update public.subscription_tiers set display_name = 'Free', transaction_fee_pct = 2.5,
  features = '["Unified inbox", "Torcia AI replies", "Your own payment QR", "2.5% fee on dynamic QR payments"]'::jsonb
where name = 'starter';
update public.subscription_tiers set display_name = 'Pro', transaction_fee_pct = 1.5,
  features = '["Broadcasts", "Invoices & revenue reports", "1.5% fee on dynamic QR payments"]'::jsonb
where name = 'plus';
update public.subscription_tiers set display_name = 'Enterprise', transaction_fee_pct = 0.5,
  features = '["Everything in Pro", "Priority support", "0.5% fee on dynamic QR payments"]'::jsonb
where name = 'pro';

-- ── Fee ledger: one row per bank-confirmed dynamic-QR order ──────────────────
create table if not exists public.platform_fees (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  order_id uuid unique references public.orders(id) on delete set null,
  provider text not null,
  order_amount numeric(12,2) not null check (order_amount >= 0),
  fee_pct numeric(5,2) not null check (fee_pct >= 0),
  fee_npr numeric(12,2) not null check (fee_npr >= 0),
  tier_name text,
  charged_at timestamptz not null default now(),
  payment_id uuid,
  settled_at timestamptz
);
create index if not exists platform_fees_unsettled_idx on public.platform_fees(merchant_id, charged_at) where payment_id is null;
create index if not exists platform_fees_merchant_idx on public.platform_fees(merchant_id, charged_at desc);

alter table public.platform_fees enable row level security;
-- Store owners/admins can see their fees (Billing page). Only the database and server write them.
drop policy if exists "platform_fees_admin_read" on public.platform_fees;
create policy "platform_fees_admin_read" on public.platform_fees for select to authenticated using (public.is_merchant_admin(merchant_id));
revoke insert, update, delete on public.platform_fees from anon, authenticated;
revoke all on public.platform_fees from anon;

-- Charges the fee the moment an order is confirmed paid through dynamic QR, at the store's plan rate
-- at that moment (a lapsed paid plan is charged at the Free rate, matching its limits).
create or replace function public.charge_platform_fee()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  m record;
  pct numeric;
  tname text;
begin
  if new.payment_verified_at is null or new.payment_method is null or new.payment_method not in ('fonepay', 'nepalpay') then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.payment_verified_at is not null then
    return new;
  end if;
  if coalesce(new.amount, 0) <= 0 then
    return new;
  end if;

  select mm.current_period_end, st.name, st.price_npr, st.transaction_fee_pct
    into m
    from public.merchants mm
    left join public.subscription_tiers st on st.id = mm.subscription_tier_id
   where mm.id = new.merchant_id;

  if m.name is null or (coalesce(m.price_npr, 0) > 0 and (m.current_period_end is null or m.current_period_end < now())) then
    select transaction_fee_pct into pct from public.subscription_tiers where name = 'starter';
    pct := coalesce(pct, 2.5);
    tname := 'starter';
  else
    pct := coalesce(m.transaction_fee_pct, 0);
    tname := m.name;
  end if;
  if pct <= 0 then
    return new;
  end if;

  insert into public.platform_fees (merchant_id, order_id, provider, order_amount, fee_pct, fee_npr, tier_name, charged_at)
  values (new.merchant_id, new.id, new.payment_method, new.amount, pct, round(new.amount * pct / 100, 2), tname, new.payment_verified_at)
  on conflict (order_id) do nothing;
  return new;
end $$;
revoke execute on function public.charge_platform_fee() from public, anon, authenticated;

drop trigger if exists orders_platform_fee on public.orders;
create trigger orders_platform_fee
  after insert or update of payment_verified_at on public.orders
  for each row execute function public.charge_platform_fee();

-- ── Plan payments: Khalti, fee settlement, fees-only bills ──────────────────
alter table public.subscription_payments drop constraint if exists subscription_payments_provider_check;
alter table public.subscription_payments add constraint subscription_payments_provider_check check (provider in ('fonepay', 'khalti'));
alter table public.subscription_payments add column if not exists kind text not null default 'plan';
alter table public.subscription_payments drop constraint if exists subscription_payments_kind_check;
alter table public.subscription_payments add constraint subscription_payments_kind_check check (kind in ('plan', 'fees'));
alter table public.subscription_payments add column if not exists plan_amount_npr numeric(12,2);
alter table public.subscription_payments add column if not exists fee_amount_npr numeric(12,2) not null default 0;
alter table public.subscription_payments add column if not exists fees_through timestamptz;
alter table public.subscription_payments drop constraint if exists subscription_payments_months_check;
alter table public.subscription_payments add constraint subscription_payments_months_check
  check ((kind = 'fees' and months = 0) or (months between 1 and 12));
alter table public.platform_fees drop constraint if exists platform_fees_payment_id_fkey;
alter table public.platform_fees add constraint platform_fees_payment_id_fkey foreign key (payment_id) references public.subscription_payments(id) on delete set null;

-- Activates a paid plan (if it is one) and settles the fees the payment covered, exactly once.
create or replace function public.activate_subscription(p_payment_id uuid, p_bank_txn_id text, p_paid_amount numeric)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  p record;
  start_from timestamptz;
  settled numeric := 0;
begin
  update public.subscription_payments
     set status = 'paid', bank_txn_id = p_bank_txn_id, paid_amount_npr = p_paid_amount, paid_at = now()
   where id = p_payment_id and status in ('awaiting_payment', 'failed', 'expired')
  returning * into p;
  if not found then return false; end if;

  if p_paid_amount < p.amount_npr then
    update public.subscription_payments set status = 'failed' where id = p.id;
    return false;
  end if;

  if p.kind = 'plan' then
    select greatest(coalesce(current_period_end, now()), now()) into start_from from public.merchants where id = p.merchant_id;
    update public.merchants
       set subscription_tier_id = p.tier_id,
           subscription_status = 'active',
           current_period_end = start_from + make_interval(months => p.months)
     where id = p.merchant_id;
  end if;

  if coalesce(p.fee_amount_npr, 0) > 0 then
    with s as (
      update public.platform_fees
         set payment_id = p.id, settled_at = now()
       where merchant_id = p.merchant_id and payment_id is null and charged_at <= coalesce(p.fees_through, p.created_at)
      returning fee_npr
    )
    select coalesce(sum(fee_npr), 0) into settled from s;
    -- Another payment already settled some of these fees: flag for a manual refund of the difference.
    if settled + 0.01 < p.fee_amount_npr then
      insert into public.audit_logs (merchant_id, actor_type, action, details)
      values (p.merchant_id, 'system', 'billing.fee_overpaid',
              jsonb_build_object('reference', p.reference, 'charged', p.fee_amount_npr, 'settled', settled));
    end if;
  end if;

  insert into public.audit_logs (merchant_id, actor_type, action, details)
  values (p.merchant_id, 'system', case when p.kind = 'plan' then 'subscription.activated' else 'billing.fees_paid' end,
          jsonb_build_object('reference', p.reference, 'provider', p.provider, 'tier_id', p.tier_id, 'months', p.months,
                             'paid', p_paid_amount, 'fees', p.fee_amount_npr, 'bank_txn_id', p_bank_txn_id));
  return true;
end $function$;

-- ── Onboarding progress ─────────────────────────────────────────────────────
alter table public.merchants add column if not exists onboarding_completed_at timestamptz;
update public.merchants set onboarding_completed_at = coalesce(created_at, now()) where onboarding_completed_at is null;
grant update (onboarding_completed_at) on public.merchants to authenticated;
