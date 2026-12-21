-- Pro sends the invoice (Levi, Dec 21).
--
-- Mark complete no longer sends the customer's invoice by itself. The portal
-- shows "Good job, nice work!", lets the pro add one-off add-ons (a
-- description and a price, e.g. "Sunroom outside" $75: the customer's price
-- goes up and the pro's pay goes up by their usual split), then the pro taps
-- Send invoice. Admin's Send Invoice still works the same.
--
-- Run after stripe.sql, mark-paid.sql and pro-pay.sql. Safe to run twice.

-- 1. No automatic invoice on Mark complete. (stripe.sql and mark-paid.sql
--    still define _sm_auto_invoice; it's simply not attached any more.)
drop trigger if exists sm_auto_invoice on public.bookings;

-- 2. One-off add-ons get their own table (Levi: "its own table of add-ons,
--    just as one thing"), never mixed into the calculator's add-ons
--    (bookings.add_ons), even if the words match one of those. The booking's
--    total includes them; send-invoice puts each one on the invoice as its own
--    line, under the package line.
create table if not exists public.job_extras (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  booking_id    uuid not null,
  offer_id      uuid,
  contractor_id uuid,
  description   text not null check (length(description) between 1 and 60),
  amount        numeric not null check (amount > 0 and amount <= 5000)
);
create index if not exists job_extras_booking on public.job_extras (booking_id);
alter table public.job_extras enable row level security;
revoke all on public.job_extras from anon, authenticated;

-- 3. Add a one-off add-on to the pro's own job, before it's invoiced.
create or replace function public.portal_add_extra(p_code text, p_offer_id uuid, p_desc text, p_amount numeric)
  returns json
  language plpgsql security definer set search_path = public as $$
declare
  c     contractors := _sm_contractor(p_code);
  o     job_offers;
  b     bookings;
  d     text := btrim(regexp_replace(coalesce(p_desc, ''), '\s+', ' ', 'g'));
  amt   numeric := round(coalesce(p_amount, 0), 2);
  cur   numeric;
  rate  numeric;
  res   json;
begin
  select * into o from job_offers
   where id = p_offer_id and contractor_id = c.id and status = 'accepted';
  if not found then raise exception 'This job can''t be changed now.'; end if;
  select * into b from bookings where id = o.booking_id for update;
  if b.stripe_invoice_id is not null then
    raise exception 'This job is already invoiced. Call Levi to change it.';
  end if;
  if b.paid_at is not null then raise exception 'This job is already paid.'; end if;
  if d = '' then raise exception 'Say what the add-on was.'; end if;
  if length(d) > 60 then raise exception 'Keep the description under 60 characters.'; end if;
  if amt < 1 or amt > 5000 then raise exception 'Enter a price between $1 and $5,000.'; end if;
  cur := nullif(regexp_replace(coalesce(b.total, ''), '[^0-9.]', '', 'g'), '')::numeric;
  if cur is null then raise exception 'This job has no price to add to.'; end if;

  -- A pay Levi set by hand goes up by the same split as a normal job.
  if b.pro_payout is not null then
    select payout_rate into rate from contractors where id = o.contractor_id;
    update bookings set pro_payout = round(pro_payout + amt * coalesce(rate, 0.70), 2) where id = b.id;
  end if;
  insert into job_extras (booking_id, offer_id, contractor_id, description, amount)
  values (b.id, o.id, c.id, d, amt);
  res := _sm_set_total(b.id::text, cur + amt);
  return res;
end $$;
grant execute on function public.portal_add_extra(text, uuid, text, numeric) to anon;

-- 4. Send the invoice for the pro's own finished job (same send-invoice
--    function and rules the old automatic one used: no key, the job must be
--    finished and not invoiced yet).
create or replace function public.portal_send_invoice(p_code text, p_offer_id uuid) returns json
  language plpgsql security definer set search_path = public as $$
declare
  c contractors := _sm_contractor(p_code);
  o job_offers;
  b bookings;
begin
  select * into o from job_offers
   where id = p_offer_id and contractor_id = c.id and status = 'accepted';
  if not found then raise exception 'This job can''t be invoiced from here.'; end if;
  select * into b from bookings where id = o.booking_id;
  if b.job_finished_at is null then raise exception 'Mark the job complete first.'; end if;
  if b.paid_at is not null then return json_build_object('ok', true, 'state', 'paid'); end if;
  if b.stripe_invoice_id is not null then return json_build_object('ok', true, 'state', 'sent'); end if;
  if coalesce(b.email, '') = '' then raise exception 'This customer has no email. Ask Levi to send the invoice.'; end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'net' and p.proname = 'http_post') then
    raise exception 'Invoices can''t be sent from here yet. Ask Levi to send it from admin.';
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using _sm_invoice_fn_url(), jsonb_build_object('booking_id', b.id::text),
          jsonb_build_object('Content-Type', 'application/json',
                             'Authorization', 'Bearer sb_publishable_wVwjixnqqbFjjJqH7f9nhA_qHGpE4md',
                             'apikey', 'sb_publishable_wVwjixnqqbFjjJqH7f9nhA_qHGpE4md');
  return json_build_object('ok', true, 'state', 'sending');
end $$;
grant execute on function public.portal_send_invoice(text, uuid) to anon;

-- 5. Which of the pro's finished jobs still need an invoice. The portal shows
--    a "Send invoice" card for each 'none' one.
create or replace function public.portal_invoice_states(p_code text) returns json
  language plpgsql security definer set search_path = public as $$
declare
  c contractors := _sm_contractor(p_code);
begin
  return coalesce((
    select json_agg(json_build_object(
             'offer_id', o.id,
             'state', case when b.paid_at is not null then 'paid'
                           when b.stripe_invoice_id = 'pending' then 'sending'
                           when b.stripe_invoice_id is not null then 'sent'
                           else 'none' end,
             'has_email', coalesce(b.email, '') <> '',
             'total', b.total,
             'extras', coalesce((select json_agg(json_build_object('description', x.description, 'amount', x.amount) order by x.created_at)
                                   from job_extras x where x.booking_id = b.id), '[]'::json)))
      from job_offers o join bookings b on b.id = o.booking_id
     where o.contractor_id = c.id and o.status = 'accepted'
       and b.job_finished_at is not null
       and b.job_finished_at > now() - interval '30 days'), '[]'::json);
end $$;
grant execute on function public.portal_invoice_states(text) to anon;
