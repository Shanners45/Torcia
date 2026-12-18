-- Torcia platform admin: admins, merchant KYC, merchant notifications, per-merchant limits.
-- Everything admin-related is service-role only: the browser never reads or writes these tables
-- directly (the admin dashboard talks to /api/admin/*, which checks role + 2FA).

------------------------------------------------------------------------------
-- 1. Platform admins (Torcia staff). No RLS policies = no client access at all.
------------------------------------------------------------------------------
create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text not null,
  role text not null default 'support' check (role in ('super_admin', 'admin', 'finance', 'support')),
  status text not null default 'active' check (status in ('active', 'blocked')),
  created_by uuid,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from anon, authenticated;

------------------------------------------------------------------------------
-- 2. Merchant status columns (written by the server only; the browser can't update them because
--    merchants has column-level UPDATE grants for profile fields only).
------------------------------------------------------------------------------
alter table public.merchants add column if not exists kyc_status text not null default 'not_submitted';
alter table public.merchants drop constraint if exists merchants_kyc_status_check;
alter table public.merchants add constraint merchants_kyc_status_check
  check (kyc_status in ('not_submitted', 'pending', 'approved', 'rejected', 'resubmit'));
alter table public.merchants add column if not exists kyc_approved_at timestamptz;
alter table public.merchants add column if not exists suspended_at timestamptz;
alter table public.merchants add column if not exists suspension_reason text;
alter table public.merchants add column if not exists rate_limits jsonb not null default '{}'::jsonb;
create index if not exists merchants_kyc_status_idx on public.merchants(kyc_status);
create index if not exists merchants_period_end_idx on public.merchants(current_period_end) where current_period_end is not null;
create index if not exists merchants_created_idx on public.merchants(created_at desc);

-- New merchants can never start verified, suspended-free overrides or custom limits from the browser.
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
    new.current_period_end := null;
    new.kyc_status := 'not_submitted';
    new.kyc_approved_at := null;
    new.suspended_at := null;
    new.suspension_reason := null;
    new.rate_limits := '{}'::jsonb;
  end if;
  return new;
end $$;

------------------------------------------------------------------------------
-- 3. KYC submissions. Merchant admins can read their own; all writes go through /api/kyc and
--    /api/admin/merchants/[id]/kyc. ID numbers are stored encrypted by the server (AES-256-GCM).
------------------------------------------------------------------------------
create table if not exists public.merchant_kyc (
  merchant_id uuid primary key references public.merchants(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'pending', 'approved', 'rejected', 'resubmit')),
  legal_name text,
  business_type text check (business_type in ('sole_proprietorship', 'partnership', 'private_limited', 'public_limited', 'ngo', 'other')),
  registration_number text,
  pan_vat_number text,
  registered_address text,
  owner_full_name text,
  owner_phone text,
  owner_id_type text check (owner_id_type in ('citizenship', 'passport', 'national_id', 'driving_license')),
  owner_id_number_enc text,
  owner_id_last4 text,
  documents jsonb not null default '[]'::jsonb,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewed_by uuid,
  review_note text,
  rejection_reason text,
  updated_at timestamptz not null default now()
);
alter table public.merchant_kyc enable row level security;
drop policy if exists "merchant_kyc_admin_read" on public.merchant_kyc;
create policy "merchant_kyc_admin_read" on public.merchant_kyc for select using (public.is_merchant_admin(merchant_id));
revoke select, insert, update, delete on public.merchant_kyc from anon, authenticated;
-- Column-level read: never the encrypted ID number or the reviewer's id.
grant select (merchant_id, status, legal_name, business_type, registration_number, pan_vat_number, registered_address,
  owner_full_name, owner_phone, owner_id_type, owner_id_last4, documents, submitted_at, reviewed_at, review_note,
  rejection_reason, updated_at) on public.merchant_kyc to authenticated;
create index if not exists merchant_kyc_status_idx on public.merchant_kyc(status, submitted_at);

-- Private document bucket: merchants upload into their own folder only; nobody can read through the
-- API (admins get short-lived signed URLs from the server).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kyc-documents', 'kyc-documents', false, 8388608, array['image/png', 'image/jpeg', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "kyc_docs_merchant_upload" on storage.objects;
create policy "kyc_docs_merchant_upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'kyc-documents' and public.can_manage_store_folder(name));

------------------------------------------------------------------------------
-- 4. In-app notifications for merchants (plan expiry, KYC decisions, admin messages).
------------------------------------------------------------------------------
create table if not exists public.merchant_notifications (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  link text,
  severity text not null default 'info' check (severity in ('info', 'success', 'warning', 'critical')),
  dedupe_key text,
  emailed boolean not null default false,
  created_by uuid,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists merchant_notifications_dedupe_idx on public.merchant_notifications(merchant_id, dedupe_key) where dedupe_key is not null;
create index if not exists merchant_notifications_merchant_idx on public.merchant_notifications(merchant_id, created_at desc);
alter table public.merchant_notifications enable row level security;
drop policy if exists "merchant_notifications_member_read" on public.merchant_notifications;
drop policy if exists "merchant_notifications_member_mark_read" on public.merchant_notifications;
create policy "merchant_notifications_member_read" on public.merchant_notifications for select using (public.is_merchant_member(merchant_id));
create policy "merchant_notifications_member_mark_read" on public.merchant_notifications for update using (public.is_merchant_member(merchant_id)) with check (public.is_merchant_member(merchant_id));
revoke insert, update, delete on public.merchant_notifications from anon, authenticated;
grant update (read_at) on public.merchant_notifications to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.merchant_notifications; exception when duplicate_object then null; end;
end $$;

------------------------------------------------------------------------------
-- 5. Admin overview in one round trip (service role only).
------------------------------------------------------------------------------
create or replace function public.admin_overview() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'merchants_total', (select count(*) from merchants),
    'merchants_new_7d', (select count(*) from merchants where created_at > now() - interval '7 days'),
    'kyc_pending', (select count(*) from merchants where kyc_status = 'pending'),
    'kyc_approved', (select count(*) from merchants where kyc_status = 'approved'),
    'suspended', (select count(*) from merchants where suspended_at is not null),
    'paid_active', (select count(*) from merchants m join subscription_tiers t on t.id = m.subscription_tier_id
                    where t.price_npr > 0 and m.current_period_end > now()),
    'mrr_npr', (select coalesce(sum(t.price_npr), 0) from merchants m join subscription_tiers t on t.id = m.subscription_tier_id
                where t.price_npr > 0 and m.current_period_end > now()),
    'expiring_7d', (select count(*) from merchants where current_period_end between now() and now() + interval '7 days'),
    'lapsed', (select count(*) from merchants m join subscription_tiers t on t.id = m.subscription_tier_id
               where t.price_npr > 0 and m.current_period_end < now()),
    'revenue_30d_npr', (select coalesce(sum(paid_amount_npr), 0) from subscription_payments where status = 'paid' and paid_at > now() - interval '30 days'),
    'orders_30d', (select count(*) from orders where created_at > now() - interval '30 days'),
    'gmv_30d_npr', (select coalesce(sum(amount), 0) from orders where status in ('paid', 'processing', 'shipped', 'delivered') and created_at > now() - interval '30 days'),
    'ai_replies_month', (select coalesce(sum(ai_replies_used), 0) from merchants),
    'tiers', (select coalesce(jsonb_agg(jsonb_build_object('name', t.display_name, 'count',
               (select count(*) from merchants m where m.subscription_tier_id = t.id))), '[]'::jsonb) from subscription_tiers t)
  )
$$;
revoke all on function public.admin_overview() from public, anon, authenticated;

create index if not exists subscription_payments_status_idx on public.subscription_payments(status, paid_at desc);
create index if not exists orders_created_idx on public.orders(created_at desc);
create index if not exists audit_logs_created_idx on public.audit_logs(created_at desc);

------------------------------------------------------------------------------
-- 6. Bootstrap: the project owner becomes the first super admin (2FA is enforced at sign-in).
------------------------------------------------------------------------------
insert into public.platform_admins (user_id, email, name, role)
select id, email, coalesce(raw_user_meta_data->>'full_name', split_part(email, '@', 1)), 'super_admin'
from auth.users where lower(email) = lower('nayaknishant465@gmail.com')
on conflict (user_id) do nothing;
