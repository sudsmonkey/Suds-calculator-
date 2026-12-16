-- ============================================================================
-- After-the-job emails (Dec 2026): the thank-you and the quarterly check-in.
-- Run in Supabase -> SQL Editor after confirm-booking.sql (uses confirm_token
-- and the same hourly pg_cron call). Safe to run again.
--
-- Rules (Levi, Dec 16), applied by bright-endpoint's afterJobSweep():
--   * Thank-you: residential jobs marked complete, from 9 AM the morning after
--     the job (only jobs from the last 3 days, so old jobs never get one).
--   * Quarterly check-in: 90 days after the job, unless that customer (same
--     email) already has a later booking. Has an unsubscribe link.
-- ============================================================================

alter table public.bookings add column if not exists thanks_sent_at  timestamptz;
alter table public.bookings add column if not exists checkin_sent_at timestamptz;

-- Customers who said no more check-in emails (by email, lower case).
create table if not exists public.email_optouts (
  email      text primary key,
  created_at timestamptz not null default now()
);
alter table public.email_optouts enable row level security;
revoke all on public.email_optouts from anon, authenticated;

-- unsubscribe.html calls this with the token from the check-in email link.
create or replace function public.stop_checkins(p_token text) returns json
  language plpgsql security definer set search_path = public as $$
declare
  tok uuid;
  em  text;
begin
  begin
    tok := p_token::uuid;
  exception when others then
    return json_build_object('ok', false);
  end;
  select lower(trim(email)) into em from bookings where confirm_token = tok;
  if em is null or em = '' then return json_build_object('ok', false); end if;
  insert into email_optouts (email) values (em) on conflict (email) do nothing;
  return json_build_object('ok', true);
end $$;
revoke all on function public.stop_checkins(text) from public;
grant execute on function public.stop_checkins(text) to anon, authenticated;

-- See what's gone out:
--   select first_name, date_iso, thanks_sent_at, checkin_sent_at from public.bookings
--    where thanks_sent_at is not null or checkin_sent_at is not null order by date_iso desc;
-- Who unsubscribed:  select * from public.email_optouts order by created_at desc;
