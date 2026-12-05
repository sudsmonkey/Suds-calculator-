-- Drops Rush and Save pricing from the offer engine (Dec 2026). For a
-- database that already ran supabase/vendor-portal.sql. Run once in Supabase
-- -> SQL Editor. Safe to run again.
-- After this, a pro's suggested times are offered to the customer at the
-- normal price (the booking page no longer adds Rush or Save either).

create or replace function public._sm_advance(p_booking_id text) returns void
  language plpgsql security definer set search_path = public as $$
declare
  b       bookings;
  lead    job_offers;
  nxt     uuid;
  n_other int;
  opt     jsonb;
  base    numeric;
  today_d date := (now() at time zone _sm_tz())::date;
begin
  select * into b from bookings where id::text = p_booking_id for update;
  if not found then return; end if;

  if b.status = 'countered' then
    if b.counter_expires_at < now() then
      update bookings set status = 'no_pro' where id = b.id;
      perform _sm_notify(jsonb_build_object('type', 'no_pro', 'booking_id', b.id));
    end if;
    return;
  end if;
  if coalesce(b.status, '') <> 'pending' then return; end if;
  if exists (select 1 from job_offers where booking_id = b.id and status = 'accepted') then
    return;                                                  -- already has a pro
  end if;

  update job_offers set status = 'expired', responded_at = now()
   where booking_id = b.id and status = 'offered' and expires_at < now();
  if exists (select 1 from job_offers where booking_id = b.id and status = 'offered') then
    return;                                                  -- someone's turn
  end if;

  select * into lead from job_offers where booking_id = b.id and round = 1;
  if not found then
    -- Start: offer to the top-ranked pro.
    if b.pro_deadline is null then
      update bookings set pro_deadline = _sm_add_business_time(now(), _sm_offer_window())
       where id = b.id returning * into b;
    end if;
    nxt := _sm_next_pro(p_booking_id);
    if nxt is null then
      update bookings set status = 'no_pro' where id = b.id;
      perform _sm_notify(jsonb_build_object('type', 'no_pro', 'booking_id', b.id));
      return;
    end if;
    select count(*) into n_other from contractors where status = 'approved' and id <> nxt;
    perform _sm_offer(p_booking_id, nxt, 1, '{0,1,2}',
      case when n_other > 0 then least(_sm_add_business_time(now(), _sm_lead_window()), b.pro_deadline)
           else b.pro_deadline end);
    return;
  end if;

  -- The lead has answered (or run out of time). Next pro, while time remains.
  if now() < b.pro_deadline then
    nxt := _sm_next_pro(p_booking_id);
    if nxt is not null then
      perform _sm_offer(p_booking_id, nxt, 2,
        case when lead.status = 'held' then '{0}'::int[] else '{0,1,2}'::int[] end,
        b.pro_deadline);
      return;
    end if;
  end if;

  -- Nobody below took it.
  if lead.status = 'held' then
    opt := b.pick_options -> lead.held_option;
    if _sm_slot_free(p_booking_id, opt->>'date_iso', opt->>'time') then
      perform _sm_assign(lead.id, opt, lead.held_option);
      perform _sm_notify(jsonb_build_object('type', 'won', 'offer_id', lead.id));
      return;
    end if;
  end if;

  if lead.counter_options is not null and jsonb_array_length(lead.counter_options) > 0 then
    base := coalesce(b.base_total, nullif(regexp_replace(coalesce(b.total, ''), '[^0-9.]', '', 'g'), '')::numeric);
    update bookings set
      status = 'countered',
      counter_contractor_id = lead.contractor_id,
      counter_expires_at = _sm_add_business_time(now(), _sm_counter_window()),
      customer_token = coalesce(customer_token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
      counter_options = (
        select jsonb_agg(jsonb_build_object(
                 'date_iso', c->>'date_iso',
                 'time',     c->>'time',
                 'date',     to_char((c->>'date_iso')::date, 'FMMonth FMDD, YYYY'),
                 'rush',     0,
                 'price',    base)
               order by ord)
          from jsonb_array_elements(lead.counter_options) with ordinality as e(c, ord))
    where id = b.id;
    perform _sm_notify(jsonb_build_object('type', 'counter', 'booking_id', b.id));
    return;
  end if;

  update bookings set status = 'no_pro' where id = b.id;
  perform _sm_notify(jsonb_build_object('type', 'no_pro', 'booking_id', b.id));
end $$;

drop function if exists public._sm_save_pct();
drop function if exists public._sm_save_days();
revoke all on function public._sm_advance(text) from public, anon, authenticated;
