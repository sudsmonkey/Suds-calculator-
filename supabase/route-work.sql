-- ============================================================================
-- Suds Monkey: route work (commercial jobs done monthly or more often)
-- ============================================================================
-- Paste into Supabase -> SQL Editor -> Run. Safe to run more than once.
-- Run after supabase/manual-jobs.sql and supabase/mark-paid.sql.
--
-- Both live in blocked_work, so Send Invoice (send-invoice work_id), Mark
-- Paid (admin_mark_paid 'work') and stripe-webhook's paid_at work unchanged:
--  * kind 'route_plan': one row per route customer, from admin's "What's
--    the time for?" form (Commercial, then "Is this route work?" Yes).
--    route_freq 'monthly' | 'twice', route_service / route_service2
--    'outside' | 'inout' for visit 1 / 2, amount / route_amount2 the price.
--    route_service 'alternate' (monthly only): in and out, then outside only
--    the next month (amount, then route_amount2), counted from route_month;
--    'alternate_out' is the flipped order (outside only first).
--  * kind 'route': one row per visit per month (route_month = the 1st),
--    made by admin_route_fill when the Route tab opens. date = the 1st
--    until it's done, then the day it was marked complete. No time, and no
--    blocked_slots, so route visits never take a calendar slot.
-- Both kinds are left out of the Bookings tab and crm.html (kind=eq.job).
-- ============================================================================

alter table public.blocked_work add column if not exists route_plan_id  text;
alter table public.blocked_work add column if not exists route_month    date;
alter table public.blocked_work add column if not exists route_visit    int;
alter table public.blocked_work add column if not exists route_freq     text;
alter table public.blocked_work add column if not exists route_service  text;
alter table public.blocked_work add column if not exists route_service2 text;
alter table public.blocked_work add column if not exists route_amount2  numeric;
alter table public.blocked_work add column if not exists route_active   boolean not null default true;
-- Route timer (Dec 17): Start / Stop on the Route tab.
alter table public.blocked_work add column if not exists job_started_at timestamptz;
alter table public.blocked_work add column if not exists job_finished_at timestamptz;

-- One card per visit per month, however many times the tab is opened.
create unique index if not exists blocked_work_route_visit_once
  on public.blocked_work (route_plan_id, route_month, route_visit) where kind = 'route';

create or replace function public._sm_route_label(p_service text) returns text
  language sql immutable as $$
  select case p_service when 'outside' then 'Outside windows' else 'Window cleaning inside and out' end
$$;

-- Makes this month's visit cards for every active route customer that
-- doesn't have them yet. Admin key only. Returns how many were made.
create or replace function public.admin_route_fill(p_key text, p_month date default null)
  returns json language plpgsql security definer set search_path = public as $$
declare
  m date := date_trunc('month', coalesce(p_month, (now() at time zone 'America/Chicago')::date))::date;
  n int;
begin
  perform _sm_admin(p_key);
  insert into blocked_work (kind, name, company, phone, email, address, job_type, notes, invoice_desc,
                            amount, date, completed, route_plan_id, route_month, route_visit, route_service)
  select 'route', p.name, p.company, p.phone, p.email, p.address, 'commercial', p.notes,
         _sm_route_label(s.service) || coalesce(' · ' || nullif(trim(p.invoice_desc), ''), ''),
         s.price, m, false, p.id::text, m, s.visit, s.service
    from blocked_work p
    -- 'alternate' (once a month): in and out the first month, outside only
    -- the next, and so on, counted from the month the customer joined.
    -- 'alternate_out' is the same order flipped (the Route tab's ⇄ switch).
    cross join lateral (
      select ((extract(year from age(m, coalesce(p.route_month, m))) * 12
             + extract(month from age(m, coalesce(p.route_month, m))))::int % 2) as odd
    ) g
    cross join lateral (
      select 1 as visit,
             case when coalesce(p.route_service, 'inout') not in ('alternate', 'alternate_out') then coalesce(p.route_service, 'inout')
                  when (g.odd = 1) <> (p.route_service = 'alternate_out') then 'outside'
                  else 'inout' end as service,
             case when p.route_service in ('alternate', 'alternate_out')
                       and (g.odd = 1) <> (p.route_service = 'alternate_out') then coalesce(p.route_amount2, p.amount, 0)
                  else coalesce(p.amount, 0) end as price
      union all
      select 2, coalesce(p.route_service2, p.route_service, 'inout'), coalesce(p.route_amount2, p.amount, 0)
       where p.route_freq = 'twice'
    ) s
   where p.kind = 'route_plan' and p.route_active
     and coalesce(p.route_month, m) <= m
  on conflict (route_plan_id, route_month, route_visit) where kind = 'route' do nothing;
  get diagnostics n = row_count;
  return json_build_object('ok', true, 'made', n, 'month', m);
end $$;
revoke all on function public.admin_route_fill(text, date) from public;
grant execute on function public.admin_route_fill(text, date) to anon;
