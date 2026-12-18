-- Torcia 2026-12-10: onboarding profile, message storage, and security-advisor fixes. Re-runnable.

------------------------------------------------------------------------------
-- 1. Onboarding: what the business does and which channels it will use.
------------------------------------------------------------------------------
alter table public.merchants add column if not exists business_types text[] not null default '{}';
alter table public.merchants add column if not exists planned_channels text[] not null default '{}';
alter table public.merchants drop constraint if exists merchants_business_types_check;
alter table public.merchants add constraint merchants_business_types_check
  check (business_types <@ array['physical', 'digital', 'consultancy', 'hospitality', 'other']::text[]);
alter table public.merchants drop constraint if exists merchants_planned_channels_check;
alter table public.merchants add constraint merchants_planned_channels_check
  check (planned_channels <@ array['whatsapp', 'instagram', 'messenger', 'tiktok', 'email', 'website']::text[]);
alter table public.merchants drop constraint if exists merchants_store_category_check;
alter table public.merchants add constraint merchants_store_category_check
  check (store_category is null or store_category in ('physical', 'digital', 'consultancy', 'hospitality', 'other')) not valid;
update public.merchants set business_types = array[store_category]
 where business_types = '{}' and store_category in ('physical', 'digital', 'consultancy', 'hospitality', 'other');
-- Profile columns the store admin may edit from the browser (plan, KYC and limits stay server-only).
grant update (business_types, planned_channels) on public.merchants to authenticated;

------------------------------------------------------------------------------
-- 2. Messages: fast paging per chat, and media kept in private storage instead of the table.
------------------------------------------------------------------------------
create index if not exists messages_conversation_created_idx on public.messages(conversation_id, created_at desc);
create index if not exists messages_merchant_created_idx on public.messages(merchant_id, created_at desc);
drop index if exists public.idx_messages_conversation_id;  -- covered by the composite index above

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-media', 'chat-media', false, 16777216,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'audio/ogg', 'audio/mpeg', 'video/mp4'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
-- No storage policies for chat-media: only the server (service role) reads and writes it, and the
-- dashboard gets short-lived signed links through /api/media after a membership check.

------------------------------------------------------------------------------
-- 3. Secrets: never keep live bank sessions in the database (the payment proxy logs in itself).
------------------------------------------------------------------------------
update public.payment_credentials set access_token = null, token_expires_at = null where access_token is not null;

------------------------------------------------------------------------------
-- 4. Security advisor: SECURITY DEFINER functions must not be callable by signed-out visitors,
--    and trigger functions must not be callable at all through the API.
------------------------------------------------------------------------------
revoke execute on function public.enforce_merchant_defaults() from public, anon, authenticated;
revoke execute on function public.enforce_product_limit() from public, anon, authenticated;
-- RLS helpers: signed-in users need EXECUTE because policies call them; signed-out visitors don't.
revoke execute on function public.is_merchant_member(uuid) from public, anon;
revoke execute on function public.is_merchant_admin(uuid) from public, anon;
revoke execute on function public.can_manage_store_folder(text) from public, anon;
grant execute on function public.is_merchant_member(uuid) to authenticated;
grant execute on function public.is_merchant_admin(uuid) to authenticated;
grant execute on function public.can_manage_store_folder(text) to authenticated;

-- platform_admins intentionally has RLS on and no policies: only the service role may read it.
comment on table public.platform_admins is 'Torcia staff. Service-role only: RLS enabled with no policies on purpose.';
