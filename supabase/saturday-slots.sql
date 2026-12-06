-- Opens Saturday 8 AM to bookings (Dec 2026). The site's calendars already
-- offer it; this lets a pro suggest a Saturday 8 AM time too.
-- For a database that already ran supabase/vendor-portal.sql.
-- Run once in Supabase -> SQL Editor. Safe to run again.

create or replace function public.portal_decline(p_code text, p_offer_id uuid, p_counter jsonb default null) returns json
  language plpgsql security definer set search_path = public as $$
declare
  c   contractors := _sm_contractor(p_code);
  o   job_offers;
  b   bookings;
  t   jsonb;
  d   date;
  today_d date := (now() at time zone _sm_tz())::date;
  clean jsonb := '[]'::jsonb;
begin
  perform _sm_tick();
  select * into o from job_offers where id = p_offer_id and contractor_id = c.id and status = 'offered' for update;
  if not found then raise exception 'This offer is no longer open.'; end if;
  select * into b from bookings where id = o.booking_id;

  if p_counter is not null and jsonb_typeof(p_counter) = 'array' and jsonb_array_length(p_counter) > 0 then
    if o.round <> 1 then raise exception 'Only the first pro asked can suggest other times.'; end if;
    if jsonb_array_length(p_counter) > 2 then raise exception 'Suggest up to 2 times.'; end if;
    for t in select * from jsonb_array_elements(p_counter) loop
      begin
        d := (t->>'date_iso')::date;
      exception when others then
        raise exception 'Pick a date for each time.';
      end;
      if not ((t->>'time') = any (_sm_slots())) then raise exception 'Times must be 8 AM or 1 PM.'; end if;
      if d <= today_d or d > today_d + 60 then raise exception 'Pick days from tomorrow to 60 days out.'; end if;
      -- The customer may get up to 2 hours (after the pros' time is up) to
      -- pick, so the time must start after that.
      if ((d + to_timestamp(t->>'time', 'HH:MI AM')::time) at time zone _sm_tz())
         <= _sm_add_business_time(greatest(b.pro_deadline, now()), _sm_counter_window()) then
        raise exception 'That time is too soon for the customer to answer. Pick a later one.';
      end if;
      if extract(isodow from d) = 7 then raise exception 'We''re closed Sundays.'; end if;
      if extract(isodow from d) = 6 and (t->>'time') <> '8:00 AM' then raise exception 'Saturdays are 8 AM only.'; end if;
      if exists (select 1 from jsonb_array_elements(b.pick_options) p
                  where p->>'date_iso' = d::text and p->>'time' = t->>'time') then
        raise exception 'That''s one of the customer''s times. Accept it instead.';
      end if;
      if clean @> jsonb_build_array(jsonb_build_object('date_iso', d::text, 'time', t->>'time')) then
        raise exception 'Pick two different times.';
      end if;
      if not _sm_slot_free(b.id::text, d::text, t->>'time') then
        raise exception 'That time is already booked. Pick another.';
      end if;
      clean := clean || jsonb_build_array(jsonb_build_object('date_iso', d::text, 'time', t->>'time'));
    end loop;
  end if;

  update job_offers
     set status = 'declined', responded_at = now(),
         counter_options = case when jsonb_array_length(clean) > 0 then clean end
   where id = o.id;
  perform _sm_advance(b.id::text);
  return json_build_object('ok', true, 'countered', jsonb_array_length(clean) > 0);
end $$;
