-- ============================================================================
-- Suds Monkey: price edits in admin update the pro's pay
-- ============================================================================
-- Paste into Supabase -> SQL Editor -> Run. Safe to run more than once.
-- Run after supabase/vendor-portal.sql.
--
-- Tapping the price on an admin booking card saves it through
-- admin_set_total. The customer's invoice bills the new price (send-invoice
-- reads bookings.total), and if a pro has the job, their pay is worked out
-- again the same way as when they accepted: (price - rush) x their rate,
-- plus their share of any rush fee (the rush fee itself doesn't change).
-- A price changed in admin before a pro accepts also stays: _sm_assign keeps
-- it (instead of the picked time's price) and works the pay out from it.
-- Also: the pro portal's "Screens came off outside" button
-- (portal_remove_screen_charge), at the bottom.
-- Until this is run, admin saves the price the old way and the pay stays put.
-- ============================================================================

alter table public.bookings add column if not exists price_adjusted boolean not null default false;
alter table public.bookings add column if not exists pro_payout numeric;

-- Save a new price on a booking and work the accepted pro's pay out again
-- from it. Shared by admin_set_total and portal_remove_screen_charge.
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

create or replace function public.admin_set_total(p_key text, p_booking_id text, p_total numeric) returns json
  language plpgsql security definer set search_path = public as $$
begin
  perform _sm_admin(p_key);
  return _sm_set_total(p_booking_id, p_total);
end $$;
grant execute on function public.admin_set_total(text, text, numeric) to anon;

-- Accepting keeps a price set in admin (same function as in vendor-portal.sql).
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

-- ---------------------------------------------------------------------------
-- Screen charge: the pro takes it off when the customer said "I'm not sure"
-- and the screens turned out to come off from outside (the FAQ promises
-- this). Only on a job they have, before they finish it and before an
-- invoice goes out, and only once: it's marked in the quote answers, which
-- admin and the portal both show.
-- ---------------------------------------------------------------------------
create or replace function public.portal_remove_screen_charge(p_code text, p_offer_id uuid) returns json
  language plpgsql security definer set search_path = public as $$
declare
  c    contractors := _sm_contractor(p_code);
  o    job_offers;
  b    bookings;
  amt  numeric := 50;
  cur  numeric;
  res  json;
begin
  select * into o from job_offers
   where id = p_offer_id and contractor_id = c.id and status = 'accepted' and completed_at is null;
  if not found then raise exception 'This job can''t be changed now.'; end if;
  select * into b from bookings where id = o.booking_id for update;
  if coalesce(b.wizard_answers, '') not ilike '%Screens: Yes%mixed%'
     or b.wizard_answers ilike '%Screen charge: removed%' then
    raise exception 'This job has no screen charge to remove.';
  end if;
  if b.stripe_invoice_id is not null then
    raise exception 'This job is already invoiced. Call Levi to change it.';
  end if;
  -- Today's screen removal price (admin's Pricing tab), else $50.
  begin
    select coalesce((prices->>'screen_removal')::numeric, 50) into amt from site_pricing where id = 1;
  exception when others then amt := 50;
  end;
  amt := coalesce(amt, 50);
  cur := nullif(regexp_replace(coalesce(b.total, ''), '[^0-9.]', '', 'g'), '')::numeric;
  if cur is null then raise exception 'This job has no price to change.'; end if;
  res := _sm_set_total(b.id::text, greatest(cur - amt, 0));
  update bookings
     set wizard_answers = wizard_answers || ' | Screen charge: removed ($' || trim_scale(amt)::text || ', screens came off outside)'
   where id = b.id;
  return res;
end $$;
grant execute on function public.portal_remove_screen_charge(text, uuid) to anon;
