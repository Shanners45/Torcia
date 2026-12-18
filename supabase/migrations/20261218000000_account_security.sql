-- Account security: list / revoke your own sign-in sessions, and a hard cap of 5 owned stores per login.
-- Safe to re-run.

-- 1. Your active sessions (Security page → Active sessions). Only ever returns the caller's own rows.
create or replace function public.my_auth_sessions()
returns table (id uuid, created_at timestamptz, last_used_at timestamptz, user_agent text, ip text, aal text, is_current boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id,
         s.created_at,
         coalesce(s.refreshed_at at time zone 'utc', s.updated_at, s.created_at) as last_used_at,
         s.user_agent,
         host(s.ip) as ip,
         s.aal::text,
         s.id::text = (auth.jwt() ->> 'session_id') as is_current
    from auth.sessions s
   where s.user_id = auth.uid()
     and (s.not_after is null or s.not_after > now())
   order by 3 desc
   limit 50;
$$;
revoke all on function public.my_auth_sessions() from public, anon;
grant execute on function public.my_auth_sessions() to authenticated;

-- 2. Sign out one of your other devices. Deleting the session also removes its refresh tokens.
create or replace function public.revoke_my_session(p_session uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_session::text = (auth.jwt() ->> 'session_id') then
    raise exception 'use sign out for this device';
  end if;
  delete from auth.sessions where id = p_session and user_id = auth.uid();
  return found;
end;
$$;
revoke all on function public.revoke_my_session(uuid) from public, anon;
grant execute on function public.revoke_my_session(uuid) to authenticated;

-- 3. At most 5 stores owned per login, enforced in the database (the app checks too).
create or replace function public.enforce_store_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('store-cap:' || new.user_id::text));
  if (select count(*) from public.merchants where user_id = new.user_id) >= 5 then
    raise exception 'store_limit_reached' using errcode = 'P0001', hint = 'A login can own up to 5 stores.';
  end if;
  return new;
end;
$$;
drop trigger if exists merchants_store_cap on public.merchants;
create trigger merchants_store_cap before insert on public.merchants
  for each row execute function public.enforce_store_cap();
