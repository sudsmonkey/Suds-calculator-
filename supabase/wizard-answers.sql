-- ============================================================================
-- Suds Monkey: save the quote wizard's answers on each booking
-- ============================================================================
-- Paste into Supabase -> SQL Editor -> Run. Safe to run more than once.
-- Run after supabase/vendor-portal.sql (this replaces its portal_jobs so the
-- pro portal gets the answers too).
--
-- calendar.html and consult.html send the answers as one line,
-- "Sq ft: 2400 | Stories: 2 | French pane: None | ...". Admin's booking card,
-- the pro portal's job cards and the job emails show them. Until this has
-- been run, the pages put the answers in the booking's notes instead.
-- ============================================================================

alter table public.bookings add column if not exists wizard_answers text;
-- portal_jobs below also reads the job timer's started_at (supabase/job-timer.sql);
-- make sure it's there so this file works whether or not that was run.
do $$ begin
  if to_regclass('public.job_offers') is not null then
    alter table public.job_offers add column if not exists started_at timestamptz;
  end if;
end $$;

create or replace function public.portal_jobs(p_code text) returns json
  language plpgsql security definer set search_path = public as $$
declare
  c contractors := _sm_contractor(p_code);
  others_waiting boolean;
  result json;
begin
  perform _sm_tick();

  select coalesce(json_agg(j order by j.sort_key), '[]'::json) into result
  from (
    select
      o.id,
      o.booking_id,
      o.status,
      o.round,
      o.allowed_options,
      o.held_option,
      o.counter_options,
      -- 'lead': top pro with others behind them (alternates are holds);
      -- 'solo': only pro (can take any time); 'next': lower-ranked pro.
      case when o.round > 1 then 'next'
           when exists (select 1 from contractors x where x.status = 'approved' and x.id <> c.id
                          and not exists (select 1 from job_offers y where y.booking_id = o.booking_id and y.contractor_id = x.id))
             then 'lead'
           else 'solo' end                                   as mode,
      o.offered_at,
      o.expires_at,
      b.pro_deadline,
      b.status                                               as booking_status,
      case when b.status = 'countered' then b.counter_expires_at end as counter_expires_at,
      o.accepted_option,
      o.payout,
      o.started_at,
      o.completed_at,
      case when o.completed_at is not null
           then o.completed_at + _sm_payout_hold() end      as released_at,
      coalesce(array_length(o.photo_paths, 1), 0)           as photo_count,
      b.package,
      b.add_ons,
      b.address,
      b.notes,
      b.wizard_answers,
      b.first_name,
      b.date_iso,
      b.time,
      -- Contact details only once the pro has the job.
      case when o.status = 'accepted' then b.last_name end as last_name,
      case when o.status = 'accepted' then b.phone end     as phone,
      (select json_agg(opt || jsonb_build_object('payout', _sm_payout(opt, c.payout_rate)) order by ord)
         from jsonb_array_elements(b.pick_options) with ordinality as e(opt, ord)) as options,
      (select json_agg(opt || jsonb_build_object('payout', _sm_payout(opt, c.payout_rate)) order by ord)
         from jsonb_array_elements(case when b.status = 'countered' then b.counter_options end) with ordinality as e(opt, ord)) as counter_priced,
      coalesce(b.date_iso::text, '') || ' ' || o.offered_at::text as sort_key
    from job_offers o
    join bookings b on b.id = o.booking_id
    where o.contractor_id = c.id
      and (o.status in ('offered', 'held', 'accepted')
           or (o.status = 'declined' and b.status = 'countered' and b.counter_contractor_id = c.id))
  ) j;

  return result;
end $$;

-- Bookings made before this have no answers saved. For one of those, the
-- funnel tracking (supabase/funnel.sql) usually still has them: find the
-- visit that booked within a few minutes of the booking and list its answers.
-- Put the customer's first name in place of 'Marjorie' and run just this:
--
-- with bk as (select created_at from public.bookings where first_name ilike 'Marjorie' order by created_at desc limit 1),
-- visit as (
--   select e.session_id from public.funnel_events e, bk
--    where e.event = 'booked' and e.created_at between bk.created_at - interval '5 minutes' and bk.created_at + interval '5 minutes'
--    order by abs(extract(epoch from e.created_at - bk.created_at)) limit 1)
-- select e.created_at, e.event, e.detail, e.page
--   from public.funnel_events e join visit using (session_id)
--  order by e.created_at;
