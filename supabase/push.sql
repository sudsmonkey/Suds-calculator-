-- Job alerts for pros: phone push notifications from the pro portal app.
-- Run once in the Supabase SQL Editor (safe to run again).
--
-- When a pro taps "Turn on job alerts" in portal.html, the phone gives the
-- page a push address (endpoint + two keys). portal_push_save stores it
-- here. bright-endpoint reads this table (service role) and sends a push
-- along with the "new job offer" and "you got the job" emails. Push
-- addresses the push service says are gone (404/410) are deleted there.
-- Nobody but the service role can read the table.

create table if not exists public.pro_push_subs (
  id            uuid primary key default gen_random_uuid(),
  contractor_id uuid not null references public.contractors(id) on delete cascade,
  endpoint      text not null unique,
  p256dh        text not null,
  auth          text not null,
  user_agent    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists pro_push_subs_contractor on public.pro_push_subs (contractor_id);
alter table public.pro_push_subs enable row level security;
revoke all on public.pro_push_subs from anon, authenticated;

-- Only the browser push services (Apple, Google, Mozilla, Microsoft). The
-- function posts to this address, so it can't be pointed anywhere else.
create or replace function public._sm_push_endpoint_ok(p text) returns boolean
  language sql immutable as $$
  select p ~ '^https://(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)/'
     and length(p) < 1000
$$;

create or replace function public.portal_push_save(p_code text, p_endpoint text, p_p256dh text, p_auth text, p_ua text default null)
  returns json language plpgsql security definer set search_path = public as $$
declare
  c contractors := _sm_contractor_login(p_code);
begin
  if not _sm_push_endpoint_ok(coalesce(p_endpoint, '')) then
    raise exception 'unsupported push address';
  end if;
  if coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{80,100}$' or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{16,30}$' then
    raise exception 'bad push keys';
  end if;
  insert into pro_push_subs (contractor_id, endpoint, p256dh, auth, user_agent)
  values (c.id, p_endpoint, p_p256dh, p_auth, left(p_ua, 300))
  on conflict (endpoint) do update
    set contractor_id = excluded.contractor_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, updated_at = now();
  -- a pro keeps at most 5 phones/browsers; the oldest drop off
  delete from pro_push_subs where id in (
    select id from pro_push_subs where contractor_id = c.id order by updated_at desc offset 5);
  return json_build_object('ok', true);
end $$;

create or replace function public.portal_push_remove(p_code text, p_endpoint text)
  returns json language plpgsql security definer set search_path = public as $$
declare
  c contractors := _sm_contractor_login(p_code);
begin
  delete from pro_push_subs where contractor_id = c.id and endpoint = p_endpoint;
  return json_build_object('ok', true);
end $$;

revoke all on function public._sm_push_endpoint_ok(text) from public, anon, authenticated;
grant execute on function public.portal_push_save(text, text, text, text, text) to anon;
grant execute on function public.portal_push_remove(text, text) to anon;
