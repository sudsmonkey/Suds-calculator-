-- Expenses (crm.html's Expenses tile). Levi's business spending, by category,
-- with an optional receipt photo, so a year's income minus expenses is one tap.
--
-- Private: the public site key can't read or write either table. crm.html
-- reaches them with the network admin key through admin_rows / admin_insert /
-- admin_update / admin_delete (supabase/lock-bookings.sql, whose table list
-- this file widens) and the two receipt functions below.
--
-- Receipt photos are kept in their own table (one shrunk JPEG per expense, as
-- a data: URL) so the expense list loads without them; a receipt loads when
-- it's opened.
--
-- Run in Supabase -> SQL Editor. Safe to run again. Needs lock-bookings.sql.

create table if not exists public.expenses (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  spent_on    date not null default current_date,
  amount      numeric(10,2) not null check (amount > 0),
  category    text not null check (category in
                ('travel','supplies','tools','vehicle','insurance','software','marketing','fees','other')),
  note        text,
  has_receipt boolean not null default false
);
create index if not exists expenses_spent_on on public.expenses (spent_on);

create table if not exists public.expense_receipts (
  expense_id uuid primary key references public.expenses(id) on delete cascade,
  image      text not null check (image like 'data:image/%' and length(image) < 3000000),
  created_at timestamptz not null default now()
);

alter table public.expenses enable row level security;
alter table public.expense_receipts enable row level security;
revoke all on public.expenses, public.expense_receipts from anon, authenticated;

-- admin_rows & co. may now reach expenses too (and customer_types, from customer-types.sql).
create or replace function public._sm_admin_table(p_table text) returns void
  language plpgsql immutable as $$
begin
  if p_table is null or p_table not in ('bookings', 'blocked_slots', 'blocked_work', 'ticker_jobs', 'expenses', 'customer_types', 'customer_sites', 'customer_contacts') then
    raise exception 'table not allowed: %', p_table;
  end if;
end $$;

-- One receipt photo. p_image null removes it.
create or replace function public.admin_expense_receipt_set(p_key text, p_id uuid, p_image text) returns boolean
  language plpgsql security definer set search_path = public as $$
begin
  perform _sm_admin(p_key);
  if p_image is null then
    delete from expense_receipts where expense_id = p_id;
  else
    insert into expense_receipts (expense_id, image) values (p_id, p_image)
      on conflict (expense_id) do update set image = excluded.image, created_at = now();
  end if;
  update expenses set has_receipt = (p_image is not null) where id = p_id;
  return found;
end $$;

create or replace function public.admin_expense_receipt(p_key text, p_id uuid) returns text
  language plpgsql stable security definer set search_path = public as $$
declare img text;
begin
  perform _sm_admin(p_key);
  select image into img from expense_receipts where expense_id = p_id;
  return img;
end $$;

revoke all on function public.admin_expense_receipt_set(text, uuid, text) from public;
revoke all on function public.admin_expense_receipt(text, uuid) from public;
grant execute on function public.admin_expense_receipt_set(text, uuid, text) to anon;
grant execute on function public.admin_expense_receipt(text, uuid) to anon;
