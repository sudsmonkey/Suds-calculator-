-- Customers added by hand (crm.html: "+ Add customer" on the Customers page).
-- The CRM builds its customers from their jobs; this table holds the ones Levi
-- adds before there's any job. When a job or booking comes in with the same
-- email (else phone, else name), it joins that customer (custKey in crm.html).
-- Edit contact info keeps this row in step with their jobs.
--
-- Private: reached only with the admin key, through admin_rows / admin_insert /
-- admin_update / admin_delete.
--
-- Run in Supabase -> SQL Editor. Safe to run again. Needs lock-bookings.sql.

create table if not exists public.customer_contacts (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name       text,
  company    text,
  phone      text,
  email      text,
  address    text,
  check (coalesce(trim(name), '') <> '' or coalesce(trim(company), '') <> '')
);
alter table public.customer_contacts enable row level security;
revoke all on public.customer_contacts from anon, authenticated;

-- admin_rows & co. may reach it. expenses.sql, customer-types.sql and
-- customer-sites.sql redefine this too: the four lists must stay the same.
create or replace function public._sm_admin_table(p_table text) returns void
  language plpgsql immutable as $$
begin
  if p_table is null or p_table not in ('bookings', 'blocked_slots', 'blocked_work', 'ticker_jobs', 'expenses', 'customer_types', 'customer_sites', 'customer_contacts') then
    raise exception 'table not allowed: %', p_table;
  end if;
end $$;
