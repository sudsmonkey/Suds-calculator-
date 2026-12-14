-- ============================================================================
-- Suds Monkey: manual jobs (admin's "What's the time for?" job form)
-- ============================================================================
-- Paste into Supabase -> SQL Editor -> Run. Safe to run more than once.
-- Run after supabase/vendor-portal.sql and supabase/pro-pay.sql.
--
--  * Company name on commercial jobs (blocked_work.company, bookings.company).
--  * Phone, email, address, Residential/Commercial, notes for the pro and an
--    invoice description on manual jobs, plus Stripe invoice columns so a job
--    Levi does himself can be invoiced from admin (send-invoice, work_id).
--    (blocked_work).
--  * Send to a pro: admin_send_job makes a real booking for the job and
--    offers it to the pro you pick, with the pay you typed in (bookings.
--    pro_payout) instead of their percentage. From there it's a normal job:
--    the pro accepts in the portal, the customer gets the usual emails if
--    there's an email, Mark complete sends the Stripe invoice for the price.
--    If the pro passes or runs out of time, it goes down the pro list like
--    any booking, then to you as "no pro".
--  * _sm_assign, _sm_set_total and portal_jobs again, so the set pay is used
--    on accept, kept on a price change, and shown on the offer card. (Same as
--    the copies in vendor-portal.sql / pro-pay.sql.)
-- ============================================================================

alter table public.blocked_work add column if not exists phone text;
alter table public.blocked_work add column if not exists email text;
alter table public.blocked_work add column if not exists address text;
alter table public.blocked_work add column if not exists job_type text;
alter table public.blocked_work add column if not exists notes text;           -- private: for the pro / Levi
alter table public.blocked_work add column if not exists invoice_desc text;    -- printed on the customer's invoice
alter table public.blocked_work add column if not exists company text;         -- commercial jobs: the business's name
alter table public.bookings     add column if not exists company text;         -- same, on a job sent to a pro
-- Stripe invoices for jobs Levi does himself (send-invoice with work_id).
alter table public.blocked_work add column if not exists invoice_url       text;
alter table public.blocked_work add column if not exists stripe_invoice_id text;
alter table public.blocked_work add column if not exists invoice_sent_at   timestamptz;
alter table public.blocked_work add column if not exists invoice_error     text;
alter table public.blocked_work add column if not exists paid_at           timestamptz;

alter table public.bookings add column if not exists price_adjusted boolean not null default false;
alter table public.bookings add column if not exists pro_payout numeric;
alter table public.bookings add column if not exists invoice_desc text;     -- extra words on the invoice line

create or replace function public._sm_set_total(p_booking_id text, p_total numeric) returns json
  language plpgsql security definer set search_path = public as $$
declare
  b     bookings;
  o     job_offers;
  rate  numeric;
  rush  numeric := 0;
  opt   jsonb;
  pay   numeric;
  label text;
begin
  if p_total is null or p_total < 0 then raise exception 'Enter a valid dollar amount.'; end if;
  label := '$' || case when p_total = trunc(p_total) then trunc(p_total)::text
                       else to_char(p_total, 'FM999999990.00') end;

  update bookings set total = label, price_adjusted = true
   where id::text = p_booking_id
  returning * into b;
  if not found then raise exception 'Booking not found.'; end if;

  select * into o from job_offers
   where booking_id::text = p_booking_id and status = 'accepted'
   limit 1;
  if found then
    -- The rush fee on the time they took: one of the customer's picks, or
    -- (accepted_option null) one of the pro's counter times.
    if o.accepted_option is not null then
      opt := b.pick_options -> o.accepted_option;
    else
      select e into opt from jsonb_array_elements(coalesce(b.counter_options, '[]'::jsonb)) e
       where e->>'date_iso' = b.date_iso::text and e->>'time' = b.time
       limit 1;
    end if;
    if b.pro_payout is not null then
      pay := b.pro_payout;                    -- a set pay stays put when the price changes
    else
      rush := least(coalesce((opt->>'rush')::numeric, 0), p_total);
      select payout_rate into rate from contractors where id = o.contractor_id;
      pay := round((p_total - rush) * coalesce(rate, 0.70) + rush * _sm_rush_pro_share(), 2);
    end if;
    update job_offers set payout = pay where id = o.id;
  end if;

  return json_build_object('ok', true, 'total', label, 'payout', pay);
end $$;
revoke all on function public._sm_set_total(text, numeric) from public, anon, authenticated;

create or replace function public._sm_assign(p_offer_id uuid, p_opt jsonb, p_idx int) returns numeric
  language plpgsql security definer set search_path = public as $$
declare
  o     job_offers;
  b     bookings;
  rate  numeric;
  adj   numeric;
  rush  numeric;
  pay   numeric;
begin
  select * into o from job_offers where id = p_offer_id;
  select * into b from bookings where id = o.booking_id;
  rate := (select payout_rate from contractors where id = o.contractor_id);
  -- A price Levi set in admin (price_adjusted) stays: the pro's pay is
  -- worked out from it, and the booking keeps it instead of the picked
  -- time's price. Same formula as _sm_payout / admin_set_total.
  if coalesce(b.price_adjusted, false) then
    adj  := nullif(regexp_replace(coalesce(b.total, ''), '[^0-9.]', '', 'g'), '')::numeric;
  end if;
  if b.pro_payout is not null then
    pay  := b.pro_payout;                     -- a set pay from admin's Send to a pro
  elsif adj is not null then
    rush := least(coalesce((p_opt->>'rush')::numeric, 0), adj);
    pay  := round((adj - rush) * coalesce(rate, 0.70) + rush * _sm_rush_pro_share(), 2);
  else
    pay  := _sm_payout(p_opt, rate);
  end if;
  update job_offers
     set status = 'accepted', responded_at = now(), accepted_option = p_idx, payout = pay
   where id = o.id;
  update job_offers
     set status = 'taken', responded_at = now()
   where booking_id = o.booking_id and id <> o.id and status in ('offered', 'held');
  update bookings
     set status   = 'accepted',
         date_iso = (p_opt->>'date_iso')::date,
         time     = p_opt->>'time',
         date     = coalesce(p_opt->>'date', date),
         total    = case when adj is not null then total else '$' || (p_opt->>'price') end
   where id = o.booking_id;
  perform _sm_notify(jsonb_build_object('type', 'accepted', 'booking_id', o.booking_id));
  return pay;
end $$;
revoke all on function public._sm_assign(uuid, jsonb, int) from public, anon, authenticated;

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
      (select json_agg(opt || jsonb_build_object('payout', coalesce(b.pro_payout, _sm_payout(opt, c.payout_rate))) order by ord)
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

drop function if exists public.admin_send_job(text, uuid, text, text, text, text, text, date, text, numeric, numeric);
drop function if exists public.admin_send_job(text, uuid, text, text, text, text, text, date, text, numeric, numeric, text);
drop function if exists public.admin_send_job(text, uuid, text, text, text, text, text, date, text, numeric, numeric, text, text);

-- Send a manual job to a pro. The booking is made as 'sending' (so the
-- new-booking trigger doesn't offer it to the top-ranked pro), the picked
-- pro gets the offer, then it's opened as a normal 'pending' booking.
create or replace function public.admin_send_job(
  p_key text, p_pro uuid, p_name text, p_phone text, p_email text, p_address text,
  p_job_type text, p_date date, p_time text, p_price numeric, p_payout numeric,
  p_notes text default null, p_invoice_desc text default null, p_company text default null
) returns json
  language plpgsql security definer set search_path = public as $$
declare
  pro    contractors;
  b      bookings;
  first  text;
  last   text;
  label  text;
  dlabel text;
  ttime  text := trim(coalesce(p_time, ''));
begin
  perform _sm_admin(p_key);
  select * into pro from contractors where id = p_pro;
  if not found or pro.status <> 'approved' then raise exception 'That pro isn''t active.'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Add the customer''s name.'; end if;
  if p_date is null then raise exception 'Pick a date.'; end if;
  if ttime = '' then raise exception 'Add a time.'; end if;
  if p_price is null or p_price <= 0 then raise exception 'Add the price.'; end if;
  if p_payout is null or p_payout < 0 then raise exception 'Add the pro''s pay.'; end if;
  if p_payout > p_price then raise exception 'The pro''s pay is more than the price.'; end if;
  if exists (select 1 from bookings x where x.date_iso = p_date and x.time = ttime
                and coalesce(x.status, '') not in ('no_pro')) then
    raise exception 'There''s already a booking at that date and time.';
  end if;

  first  := split_part(trim(p_name), ' ', 1);
  last   := nullif(trim(substr(trim(p_name), length(first) + 1)), '');
  label  := '$' || case when p_price = trunc(p_price) then trunc(p_price)::text
                        else to_char(p_price, 'FM999999990.00') end;
  dlabel := to_char(p_date, 'FMDay, FMMonth FMDD, YYYY');

  insert into bookings (first_name, last_name, email, phone, address, package, total, date, date_iso, time,
                        status, pick_options, base_total, price_adjusted, pro_payout, notes, invoice_desc, company)
  values (first, last, nullif(trim(p_email), ''), nullif(trim(p_phone), ''), nullif(trim(p_address), ''),
          case when p_job_type = 'commercial' then 'Commercial window cleaning' else 'Residential window cleaning' end,
          label, dlabel, p_date, ttime, 'sending',
          jsonb_build_array(jsonb_build_object('date_iso', p_date::text, 'time', ttime, 'date', dlabel,
                                               'price', p_price, 'rush', 0)),
          p_price, true, p_payout, nullif(trim(coalesce(p_notes, '')), ''),
          nullif(trim(coalesce(p_invoice_desc, '')), ''),
          case when p_job_type = 'commercial' then nullif(trim(coalesce(p_company, '')), '') end)
  returning * into b;

  -- The booking holds the slot now; a block on the same slot would stop the
  -- pro from accepting it.
  delete from blocked_slots where date::text = p_date::text and time = ttime;

  update bookings set pro_deadline = _sm_add_business_time(now(), _sm_offer_window())
   where id = b.id returning * into b;
  perform _sm_offer(b.id::text, p_pro, 1, '{0}', b.pro_deadline);
  update bookings set status = 'pending' where id = b.id;

  return json_build_object('ok', true, 'booking_id', b.id, 'pro', pro.name);
end $$;
grant execute on function public.admin_send_job(text, uuid, text, text, text, text, text, date, text, numeric, numeric, text, text, text) to anon;
