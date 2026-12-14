-- ============================================================================
-- Suds Monkey: Stripe invoicing
-- ============================================================================
-- Paste into Supabase -> SQL Editor -> Run. Safe to run more than once.
-- Run after supabase/vendor-portal.sql and supabase/job-timer.sql.
--
-- * Invoice columns on bookings. Only the send-invoice and stripe-webhook
--   Edge Functions write them (with the service role key).
-- * When a pro taps Mark complete (portal_complete sets job_finished_at),
--   this asks send-invoice to bill the customer. Admin.html can still send
--   or resend by hand.
-- See STRIPE-INVOICING.md.
-- ============================================================================

alter table public.bookings add column if not exists invoice_url       text;
alter table public.bookings add column if not exists stripe_invoice_id text;
alter table public.bookings add column if not exists invoice_sent_at   timestamptz;
alter table public.bookings add column if not exists invoice_error     text;
alter table public.bookings add column if not exists paid_at           timestamptz;
alter table public.bookings add column if not exists job_finished_at   timestamptz;

create or replace function public._sm_invoice_fn_url() returns text
  language sql immutable as $$ select 'https://ykjkcegpwiqhpfcgkwro.supabase.co/functions/v1/send-invoice'::text $$;

-- Queue the invoice through pg_net. Does nothing if pg_net isn't enabled
-- (then admin sends it by hand).
create or replace function public._sm_auto_invoice() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if new.job_finished_at is not null and old.job_finished_at is null and new.stripe_invoice_id is null
     and new.paid_at is null then
    if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'net' and p.proname = 'http_post') then
      execute 'select net.http_post(url := $1, body := $2, headers := $3)'
        using _sm_invoice_fn_url(), jsonb_build_object('booking_id', new.id::text),
              jsonb_build_object('Content-Type', 'application/json',
                                 'Authorization', 'Bearer sb_publishable_wVwjixnqqbFjjJqH7f9nhA_qHGpE4md',
                                 'apikey', 'sb_publishable_wVwjixnqqbFjjJqH7f9nhA_qHGpE4md');
    end if;
  end if;
  return new;
exception when others then
  raise warning 'auto invoice failed: %', sqlerrm;
  return new;
end $$;

drop trigger if exists sm_auto_invoice on public.bookings;
create trigger sm_auto_invoice
  after update of job_finished_at on public.bookings
  for each row execute function public._sm_auto_invoice();

-- Admin sign-in check (admin.html). Returns true for the network admin key,
-- false otherwise.
create or replace function public.admin_check(p_key text) returns boolean
  language plpgsql security definer set search_path = public as $$
begin
  perform _sm_admin(p_key);
  return true;
exception when others then
  return false;
end $$;
grant execute on function public.admin_check(text) to anon;
