-- Customer properties (crm.html: a customer's Properties list and "Add job").
-- A commercial customer can have several service addresses; Levi saves them on
-- the customer's card and picks one when he adds a job for them. Addresses from
-- their past jobs show up there by themselves; this table holds the ones he saved.
--
-- cust_key is the CRM's customer key: 'e:<email>', else 'p:<last 10 phone
-- digits>', else 'n:<name>' (custKey in crm.html). Private: reached only with
-- the admin key, through admin_rows / admin_insert / admin_update / admin_delete.
--
-- Run in Supabase -> SQL Editor. Safe to run again. Needs lock-bookings.sql.

create table if not exists public.customer_sites (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  cust_key   text not null,
  label      text,                       -- e.g. "Main St office"
  address    text not null check (length(trim(address)) > 0)
);
create index if not exists customer_sites_cust_key on public.customer_sites (cust_key);
alter table public.customer_sites enable row level security;
revoke all on public.customer_sites from anon, authenticated;

-- admin_rows & co. may reach it. expenses.sql, customer-types.sql and
-- customer-contacts.sql redefine this too: the four lists must stay the same.
create or replace function public._sm_admin_table(p_table text) returns void
  language plpgsql immutable as $$
begin
  if p_table is null or p_table not in ('bookings', 'blocked_slots', 'blocked_work', 'ticker_jobs', 'expenses', 'customer_types', 'customer_sites', 'customer_contacts') then
    raise exception 'table not allowed: %', p_table;
  end if;
end $$;
