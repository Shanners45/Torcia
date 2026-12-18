-- Phases 2–4: email channel, merchant support desk, per-feature switches, store timezone.

-- ── Channels ────────────────────────────────────────────────────────────────
-- Email conversations use platform 'email' (the old 'gmail' value stays valid for old rows).
alter table public.conversations drop constraint if exists conversations_platform_check;
alter table public.conversations add constraint conversations_platform_check
  check (platform in ('whatsapp', 'instagram', 'messenger', 'tiktok', 'gmail', 'email', 'website'));
-- Email threading (subject, last Message-ID) and other per-channel details.
alter table public.conversations add column if not exists channel_meta jsonb not null default '{}'::jsonb;

-- Look-ups the webhooks make on every message.
create index if not exists integrations_platform_lookup_idx on public.integrations(platform, platform_id);
create index if not exists contacts_merchant_platform_user_idx on public.contacts(merchant_id, platform, platform_user_id);
create index if not exists contacts_merchant_email_idx on public.contacts(merchant_id, email);
-- One store per WhatsApp number / Page / Instagram account / email address.
create unique index if not exists integrations_platform_id_active_uniq
  on public.integrations(platform, platform_id) where is_active is not false;

-- ── Per-feature switches (set by Torcia staff; merchants can read but never change them) ──
alter table public.merchants add column if not exists restrictions jsonb not null default '{}'::jsonb;

-- ── Store locale ────────────────────────────────────────────────────────────
alter table public.merchants add column if not exists timezone text;
update public.merchants set timezone = 'Asia/Kathmandu' where timezone is null and (country is null or country = 'Nepal');
update public.merchants set country = 'Nepal' where country is null;
update public.merchants set currency = 'NPR' where currency is null and country = 'Nepal';
grant update (timezone) on public.merchants to authenticated;

-- ── Merchant ↔ Torcia support desk ─────────────────────────────────────────
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  subject text not null check (char_length(subject) between 3 and 160),
  category text not null default 'other' check (category in ('billing', 'payments', 'channels', 'ai', 'account', 'bug', 'other')),
  status text not null default 'open' check (status in ('open', 'waiting_on_merchant', 'resolved', 'closed')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  last_author text not null default 'merchant' check (last_author in ('merchant', 'torcia')),
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists support_tickets_merchant_idx on public.support_tickets(merchant_id, last_message_at desc);
create index if not exists support_tickets_queue_idx on public.support_tickets(status, last_message_at desc);

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  author_type text not null check (author_type in ('merchant', 'torcia')),
  author_id uuid,
  author_name text,
  body text not null check (char_length(body) between 1 and 5000),
  created_at timestamptz not null default now()
);
create index if not exists support_messages_ticket_idx on public.support_messages(ticket_id, created_at);

alter table public.support_tickets enable row level security;
alter table public.support_messages enable row level security;
-- Members of a store can read their own tickets. All writes go through the server API (service role).
drop policy if exists "support_tickets_member_read" on public.support_tickets;
create policy "support_tickets_member_read" on public.support_tickets for select to authenticated using (public.is_merchant_member(merchant_id));
drop policy if exists "support_messages_member_read" on public.support_messages;
create policy "support_messages_member_read" on public.support_messages for select to authenticated using (public.is_merchant_member(merchant_id));
revoke insert, update, delete on public.support_tickets, public.support_messages from anon, authenticated;
revoke all on public.support_tickets, public.support_messages from anon;
