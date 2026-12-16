-- ============================================================================
-- "Please confirm your booking" emails (Dec 2026). Run in Supabase -> SQL
-- Editor after vendor-portal.sql (uses its _sm_notify and pg_cron/pg_net).
-- Safe to run again.
--
-- Rules (Levi, Dec 16), applied by bright-endpoint's confirmSweep():
--   * Only residential bookings made 5 or more days before the job.
--   * The email goes out 2 business days before the job (a Monday job's goes
--     out Thursday), from 9 AM Chicago time.
--   * No tap by the day before the job -> one reminder that day.
--   * Tapping "Yes, I'm still good" opens confirm.html?t=<token>, which calls
--     confirm_booking() below; Levi gets an email and admin shows Confirmed.
--   * Moving a booking (new date or time) starts it over.
-- ============================================================================

alter table public.bookings add column if not exists confirm_token uuid default gen_random_uuid();
update public.bookings set confirm_token = gen_random_uuid() where confirm_token is null;
create unique index if not exists bookings_confirm_token_key on public.bookings (confirm_token);

alter table public.bookings add column if not exists confirm_sent_at     timestamptz;  -- first "please confirm" email
alter table public.bookings add column if not exists confirm_reminded_at timestamptz;  -- the day-before reminder
alter table public.bookings add column if not exists confirmed_at        timestamptz;  -- customer tapped the button
alter table public.bookings add column if not exists confirmed_notified  boolean not null default false;  -- Levi emailed

-- A moved booking asks again.
create or replace function public._sm_confirm_reset() returns trigger
  language plpgsql as $$
begin
  if new.date_iso is distinct from old.date_iso or new.time is distinct from old.time then
    new.confirm_sent_at     := null;
    new.confirm_reminded_at := null;
    new.confirmed_at        := null;
    new.confirmed_notified  := false;
  end if;
  return new;
end $$;
drop trigger if exists bookings_confirm_reset on public.bookings;
create trigger bookings_confirm_reset before update on public.bookings
  for each row execute function public._sm_confirm_reset();

-- confirm.html calls this with the token from the email link. Returns what
-- the page shows; never anything private beyond the customer's own booking.
create or replace function public.confirm_booking(p_token text) returns json
  language plpgsql security definer set search_path = public as $$
declare
  tok uuid;
  b   record;
  newly boolean := false;
begin
  begin
    tok := p_token::uuid;
  exception when others then
    return json_build_object('ok', false);
  end;
  select * into b from bookings where confirm_token = tok;
  if not found then return json_build_object('ok', false); end if;
  if b.confirmed_at is null then
    update bookings set confirmed_at = now() where id = b.id and confirmed_at is null;
    newly := found;
  end if;
  if newly then
    perform _sm_notify(jsonb_build_object('type', 'confirmed', 'booking_id', b.id::text));
  end if;
  return json_build_object('ok', true, 'first_name', b.first_name, 'date_iso', b.date_iso,
                           'time', b.time, 'package', b.package, 'already', not newly);
end $$;
revoke all on function public.confirm_booking(text) from public;
grant execute on function public.confirm_booking(text) to anon, authenticated;

-- Every hour, ask bright-endpoint to send whatever is due. It re-checks every
-- booking and stamps confirm_sent_at / confirm_reminded_at before sending, so
-- an extra call never sends twice.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'suds-confirm-emails') then
    perform cron.unschedule('suds-confirm-emails');
  end if;
  perform cron.schedule('suds-confirm-emails', '5 * * * *',
    $c$select public._sm_notify('{"type":"confirm_sweep"}'::jsonb)$c$);
exception when others then
  raise notice 'pg_cron not enabled (%): confirm emails won''t go out on their own', sqlerrm;
end $$;

-- Check: select jobname, schedule from cron.job;
-- See who's been asked:
--   select first_name, date_iso, time, confirm_sent_at, confirm_reminded_at, confirmed_at
--     from public.bookings where confirm_sent_at is not null order by date_iso;
