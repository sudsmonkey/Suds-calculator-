-- ============================================================================
-- Suds Monkey: mark a job paid outside Stripe (cash, check, Venmo...)
-- ============================================================================
-- Paste into Supabase -> SQL Editor -> Run. Safe to run more than once.
-- Run after supabase/stripe.sql and supabase/manual-jobs.sql.
--
-- * paid_method on bookings and blocked_work: how it was paid when Levi
--   marks it by hand. Stripe payments (stripe-webhook) leave it empty.
-- * admin_mark_paid: admin key only. Sets paid_at + paid_method on a
--   website booking or a manual job, past or future. With p_method null it
--   undoes a hand-marked payment (never a Stripe one).
-- * The Mark-complete auto invoice skips a booking that's already paid.
-- ============================================================================

alter table public.bookings     add column if not exists paid_method text;
alter table public.blocked_work add column if not exists paid_method text;

create or replace function public.admin_mark_paid(p_key text, p_kind text, p_id text, p_method text)
  returns json language plpgsql security definer set search_path = public as $$
declare
  n int;
  m text := nullif(left(trim(coalesce(p_method, '')), 30), '');
begin
  perform _sm_admin(p_key);
  if m is null then
    if p_kind = 'work' then
      update blocked_work set paid_at = null, paid_method = null where id::text = p_id and paid_method is not null;
    else
      update bookings set paid_at = null, paid_method = null where id::text = p_id and paid_method is not null;
    end if;
  else
    if p_kind = 'work' then
      update blocked_work set paid_at = now(), paid_method = m where id::text = p_id and paid_at is null;
    else
      update bookings set paid_at = now(), paid_method = m where id::text = p_id and paid_at is null;
    end if;
  end if;
  get diagnostics n = row_count;
  return json_build_object('ok', n > 0);
end $$;
grant execute on function public.admin_mark_paid(text, text, text, text) to anon;

-- Same as stripe.sql's, plus: no invoice for a booking already paid.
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
