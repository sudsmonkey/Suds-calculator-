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
-- Until this is run, admin saves the price the old way and the pay stays put.
-- ============================================================================

alter table public.bookings add column if not exists price_adjusted boolean not null default false;

create or replace function public.admin_set_total(p_key text, p_booking_id text, p_total numeric) returns json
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
  perform _sm_admin(p_key);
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
    rush := least(coalesce((opt->>'rush')::numeric, 0), p_total);
    select payout_rate into rate from contractors where id = o.contractor_id;
    pay := round((p_total - rush) * coalesce(rate, 0.70) + rush * _sm_rush_pro_share(), 2);
    update job_offers set payout = pay where id = o.id;
  end if;

  return json_build_object('ok', true, 'total', label, 'payout', pay);
end $$;
grant execute on function public.admin_set_total(text, text, numeric) to anon;
