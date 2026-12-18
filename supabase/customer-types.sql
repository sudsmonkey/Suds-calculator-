-- Customer types (crm.html's Customers tabs: Residential / Route / Commercial).
-- The CRM sorts customers by itself; this table holds the ones Levi set by hand
-- on a customer's card, which win over the automatic guess.
--
-- id is the CRM's customer key: 'e:<email>', else 'p:<last 10 phone digits>',
-- else 'n:<name>' (custKey in crm.html). Private: reached only with the admin
-- key (admin_rows / admin_set_customer_type).
--
-- Run in Supabase -> SQL Editor. Safe to run again. Needs lock-bookings.sql.

create table if not exists public.customer_types (
  id         text primary key,
  cat        text not null check (cat in ('residential', 'route', 'commercial')),
  updated_at timestamptz not null default now()
);
alter table public.customer_types enable row level security;
revoke all on public.customer_types from anon, authenticated;

-- admin_rows & co. may reach it (same list as expenses.sql, plus customer_types).
create or replace function public._sm_admin_table(p_table text) returns void
  language plpgsql immutable as $$
begin
  if p_table is null or p_table not in ('bookings', 'blocked_slots', 'blocked_work', 'ticker_jobs', 'expenses', 'customer_types', 'customer_sites', 'customer_contacts') then
    raise exception 'table not allowed: %', p_table;
  end if;
end $$;

-- Set one customer's type; p_cat null goes back to automatic.
-- customer-hide.sql replaces this function (it keeps a hidden flag): if you run this
-- file again, run customer-hide.sql after it.
create or replace function public.admin_set_customer_type(p_key text, p_id text, p_cat text) returns boolean
  language plpgsql security definer set search_path = public as $$
begin
  perform _sm_admin(p_key);
  if p_id is null or length(p_id) < 3 then raise exception 'customer key missing'; end if;
  if p_cat is null then
    delete from customer_types where id = p_id;
  else
    insert into customer_types (id, cat) values (p_id, p_cat)
      on conflict (id) do update set cat = excluded.cat, updated_at = now();
  end if;
  return true;
end $$;

revoke all on function public.admin_set_customer_type(text, text, text) from public;
grant execute on function public.admin_set_customer_type(text, text, text) to anon;
