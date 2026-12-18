-- Torcia: least-privilege row-level security.
-- The dashboard used to get "ALL" on most tables for any team member (an order manager could edit
-- roles, delete the store, rewrite orders or messages). Now:
--   * every member can READ their store's data,
--   * owners/admins can change store configuration (products, AI settings, integrations),
--   * money, orders, messages, usage, team and broadcasts are written by the server only
--     (service role, after it has checked the caller's role).
-- Re-runnable.

alter function public.is_merchant_member(uuid) set search_path = public;

------------------------------------------------------------------------------
-- merchants: members read; admins edit profile columns (column grants from the previous
-- migration); nobody deletes a store from the browser.
------------------------------------------------------------------------------
drop policy if exists "tenant_isolation_merchants" on public.merchants;
drop policy if exists "merchants_update_own" on public.merchants;
drop policy if exists "merchants_delete_own" on public.merchants;
drop policy if exists "merchants_select_own" on public.merchants;
drop policy if exists "merchants_member_read" on public.merchants;
drop policy if exists "merchants_admin_update" on public.merchants;
create policy "merchants_member_read" on public.merchants for select using (public.is_merchant_member(id));
create policy "merchants_admin_update" on public.merchants for update using (public.is_merchant_admin(id)) with check (public.is_merchant_admin(id));
revoke delete on public.merchants from anon, authenticated;

------------------------------------------------------------------------------
-- team_members: read-only in the browser. Changes go through /api/team (role rules + plan limit).
------------------------------------------------------------------------------
drop policy if exists "tenant_isolation_team_members" on public.team_members;
drop policy if exists "team_members_member_read" on public.team_members;
create policy "team_members_member_read" on public.team_members for select using (public.is_merchant_member(merchant_id));
revoke insert, update, delete on public.team_members from anon, authenticated;

------------------------------------------------------------------------------
-- orders + messages: read-only in the browser. Status changes go through /api/orders/[id]/status;
-- messages are sent through /api/messages/*. (A client could otherwise mark an order "paid".)
------------------------------------------------------------------------------
drop policy if exists "tenant_isolation_orders" on public.orders;
drop policy if exists "orders_select" on public.orders;
drop policy if exists "orders_insert" on public.orders;
drop policy if exists "orders_update" on public.orders;
drop policy if exists "orders_delete" on public.orders;
drop policy if exists "orders_member_read" on public.orders;
create policy "orders_member_read" on public.orders for select using (public.is_merchant_member(merchant_id));
revoke insert, update, delete on public.orders from anon, authenticated;

drop policy if exists "tenant_isolation_messages" on public.messages;
drop policy if exists "messages_select" on public.messages;
drop policy if exists "messages_insert" on public.messages;
drop policy if exists "messages_member_read" on public.messages;
create policy "messages_member_read" on public.messages for select using (public.is_merchant_member(merchant_id));
revoke insert, update, delete on public.messages from anon, authenticated;

------------------------------------------------------------------------------
-- conversations: members read and may change workflow fields only (take over, assign, resolve,
-- mark read). They can't create, delete or re-point conversations.
------------------------------------------------------------------------------
drop policy if exists "tenant_isolation_conversations" on public.conversations;
drop policy if exists "merchant_conversations_all" on public.conversations;
drop policy if exists "conversations_member_read" on public.conversations;
drop policy if exists "conversations_member_update" on public.conversations;
create policy "conversations_member_read" on public.conversations for select using (public.is_merchant_member(merchant_id));
create policy "conversations_member_update" on public.conversations for update using (public.is_merchant_member(merchant_id)) with check (public.is_merchant_member(merchant_id));
revoke insert, update, delete on public.conversations from anon, authenticated;
grant update (status, assigned_member_id, unread_count, ai_state, updated_at) on public.conversations to authenticated;

------------------------------------------------------------------------------
-- contacts: members read and edit customer details; no deletes from the browser.
------------------------------------------------------------------------------
drop policy if exists "tenant_isolation_contacts" on public.contacts;
drop policy if exists "merchant_contacts_all" on public.contacts;
drop policy if exists "contacts_member_read" on public.contacts;
drop policy if exists "contacts_member_update" on public.contacts;
create policy "contacts_member_read" on public.contacts for select using (public.is_merchant_member(merchant_id));
create policy "contacts_member_update" on public.contacts for update using (public.is_merchant_member(merchant_id)) with check (public.is_merchant_member(merchant_id));
revoke insert, update, delete on public.contacts from anon, authenticated;
grant update (name, email, address, city, notes, tags, updated_at) on public.contacts to authenticated;

------------------------------------------------------------------------------
-- products: members read; owners/admins manage. Plan product limit and price sanity enforced in
-- the database so no client can bypass them.
------------------------------------------------------------------------------
drop policy if exists "tenant_isolation_products" on public.products;
drop policy if exists "merchant_products_all" on public.products;
drop policy if exists "merchant_products_select" on public.products;
drop policy if exists "products_member_read" on public.products;
drop policy if exists "products_admin_write" on public.products;
create policy "products_member_read" on public.products for select using (public.is_merchant_member(merchant_id));
create policy "products_admin_write" on public.products for all using (public.is_merchant_admin(merchant_id)) with check (public.is_merchant_admin(merchant_id));

alter table public.products drop constraint if exists products_price_check;
alter table public.products add constraint products_price_check check (price >= 0 and price <= 10000000) not valid;
alter table public.products drop constraint if exists products_name_check;
alter table public.products add constraint products_name_check check (length(btrim(name)) between 1 and 160) not valid;

create or replace function public.enforce_product_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  lim integer;
  used integer;
  m record;
begin
  select subscription_tier_id, current_period_end into m from public.merchants where id = new.merchant_id;
  if m.current_period_end is not null and m.current_period_end < now() then
    select max_products into lim from public.subscription_tiers where name = 'starter';
  else
    select max_products into lim from public.subscription_tiers where id = m.subscription_tier_id;
    if lim is null then select max_products into lim from public.subscription_tiers where name = 'starter'; end if;
  end if;
  if lim is null or lim = -1 then return new; end if;
  select count(*) into used from public.products where merchant_id = new.merchant_id;
  if used >= lim then
    raise exception 'PLAN_LIMIT_PRODUCTS: your plan allows % products', lim using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists products_enforce_limit on public.products;
create trigger products_enforce_limit before insert on public.products for each row execute function public.enforce_product_limit();

------------------------------------------------------------------------------
-- integrations: members see which channels are connected; only admins toggle them.
------------------------------------------------------------------------------
drop policy if exists "tenant_isolation_integrations" on public.integrations;
drop policy if exists "integrations_select" on public.integrations;
drop policy if exists "integrations_insert" on public.integrations;
drop policy if exists "integrations_update" on public.integrations;
drop policy if exists "integrations_delete" on public.integrations;
drop policy if exists "integrations_member_read" on public.integrations;
drop policy if exists "integrations_admin_update" on public.integrations;
create policy "integrations_member_read" on public.integrations for select using (public.is_merchant_member(merchant_id));
create policy "integrations_admin_update" on public.integrations for update using (public.is_merchant_admin(merchant_id)) with check (public.is_merchant_admin(merchant_id));
revoke delete on public.integrations from anon, authenticated;

------------------------------------------------------------------------------
-- merchant_settings (AI behaviour): members read; admins edit.
------------------------------------------------------------------------------
drop policy if exists "tenant_isolation_merchant_settings" on public.merchant_settings;
drop policy if exists "merchant_settings_select" on public.merchant_settings;
drop policy if exists "merchant_settings_insert" on public.merchant_settings;
drop policy if exists "merchant_settings_update" on public.merchant_settings;
drop policy if exists "merchant_settings_member_read" on public.merchant_settings;
drop policy if exists "merchant_settings_admin_write" on public.merchant_settings;
create policy "merchant_settings_member_read" on public.merchant_settings for select using (public.is_merchant_member(merchant_id));
create policy "merchant_settings_admin_write" on public.merchant_settings for all using (public.is_merchant_admin(merchant_id)) with check (public.is_merchant_admin(merchant_id));
revoke delete on public.merchant_settings from anon, authenticated;

------------------------------------------------------------------------------
-- usage: read-only (counted by consume_usage on the server).
------------------------------------------------------------------------------
drop policy if exists "tenant_isolation_usage_records" on public.usage_records;
drop policy if exists "usage_records_member_read" on public.usage_records;
create policy "usage_records_member_read" on public.usage_records for select using (public.is_merchant_member(merchant_id));
revoke insert, update, delete on public.usage_records from anon, authenticated;

------------------------------------------------------------------------------
-- broadcasts: members read; admins create/delete drafts. Submitting to Meta and sending are
-- server-only (/api/broadcasts/*), so a client can't mark a campaign approved or sent.
------------------------------------------------------------------------------
drop policy if exists "tenant_isolation_broadcast_campaigns" on public.broadcast_campaigns;
drop policy if exists "broadcast_campaigns_member_read" on public.broadcast_campaigns;
drop policy if exists "broadcast_campaigns_admin_insert" on public.broadcast_campaigns;
drop policy if exists "broadcast_campaigns_admin_delete" on public.broadcast_campaigns;
create policy "broadcast_campaigns_member_read" on public.broadcast_campaigns for select using (public.is_merchant_member(merchant_id));
create policy "broadcast_campaigns_admin_insert" on public.broadcast_campaigns for insert with check (public.is_merchant_admin(merchant_id) and status = 'draft');
create policy "broadcast_campaigns_admin_delete" on public.broadcast_campaigns for delete using (public.is_merchant_admin(merchant_id) and status in ('draft', 'rejected'));
revoke insert, update on public.broadcast_campaigns from anon, authenticated;
grant insert (merchant_id, name, message_template, audience_filter, scheduled_at) on public.broadcast_campaigns to authenticated;

drop policy if exists "tenant_isolation_broadcast_recipients" on public.broadcast_recipients;
drop policy if exists "broadcast_recipients_member_read" on public.broadcast_recipients;
create policy "broadcast_recipients_member_read" on public.broadcast_recipients for select
  using (campaign_id in (select id from public.broadcast_campaigns where public.is_merchant_member(merchant_id)));
revoke insert, update, delete on public.broadcast_recipients from anon, authenticated;

------------------------------------------------------------------------------
-- gift codes are sellable secrets: admins only, and only the server dispatches them.
------------------------------------------------------------------------------
drop policy if exists "tenant_isolation_gift_codes" on public.gift_codes;
drop policy if exists "gift_codes_admin_read" on public.gift_codes;
create policy "gift_codes_admin_read" on public.gift_codes for select using (public.is_merchant_admin(merchant_id));
revoke insert, update, delete on public.gift_codes from anon, authenticated;

------------------------------------------------------------------------------
-- Product images: anyone (even signed out) could upload, overwrite or delete ANY store's images.
-- Now: public read; writes only into your own store's folder (<merchant_id>/...), images only, 5 MB.
------------------------------------------------------------------------------
update storage.buckets
   set file_size_limit = 5242880,
       allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
 where id = 'product-images';

drop policy if exists "product_images_insert" on storage.objects;
drop policy if exists "product_images_update" on storage.objects;
drop policy if exists "product_images_delete" on storage.objects;
drop policy if exists "product_images_admin_insert" on storage.objects;
drop policy if exists "product_images_admin_update" on storage.objects;
drop policy if exists "product_images_admin_delete" on storage.objects;

create or replace function public.can_manage_store_folder(object_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  folder text := (storage.foldername(object_name))[1];
begin
  if folder is null or folder !~ '^[0-9a-fA-F-]{36}$' then return false; end if;
  return public.is_merchant_admin(folder::uuid);
end $$;

create policy "product_images_admin_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and public.can_manage_store_folder(name));
create policy "product_images_admin_update" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and public.can_manage_store_folder(name))
  with check (bucket_id = 'product-images' and public.can_manage_store_folder(name));
create policy "product_images_admin_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and public.can_manage_store_folder(name));
