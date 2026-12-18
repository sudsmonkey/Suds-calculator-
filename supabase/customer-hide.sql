-- Hidden customers (crm.html: "Delete customer" on a customer's Edit contact info).
-- Deleting a customer only hides them from the Customers list: their jobs, invoices
-- and payments stay, so Income and Invoices don't change. "Hidden customers" at the
-- bottom of the list shows them, and "Bring back" un-hides one.
--
-- Kept on customer_types (by the CRM's customer key, see customer-types.sql): a row
-- can now hold a type, a hidden flag, or both.
--
-- Run in Supabase -> SQL Editor. Safe to run again. Needs customer-types.sql.

alter table public.customer_types add column if not exists hidden boolean not null default false;
alter table public.customer_types alter column cat drop not null;

-- Set one customer's type; p_cat null goes back to automatic (keeps a hidden flag).
create or replace function public.admin_set_customer_type(p_key text, p_id text, p_cat text) returns boolean
  language plpgsql security definer set search_path = public as $$
begin
  perform _sm_admin(p_key);
  if p_id is null or length(p_id) < 3 then raise exception 'customer key missing'; end if;
  insert into customer_types (id, cat) values (p_id, p_cat)
    on conflict (id) do update set cat = excluded.cat, updated_at = now();
  delete from customer_types where id = p_id and cat is null and not hidden;
  return true;
end $$;

-- Hide (true) or bring back (false) one customer.
create or replace function public.admin_set_customer_hidden(p_key text, p_id text, p_hidden boolean) returns boolean
  language plpgsql security definer set search_path = public as $$
begin
  perform _sm_admin(p_key);
  if p_id is null or length(p_id) < 3 then raise exception 'customer key missing'; end if;
  insert into customer_types (id, hidden) values (p_id, coalesce(p_hidden, false))
    on conflict (id) do update set hidden = excluded.hidden, updated_at = now();
  delete from customer_types where id = p_id and cat is null and not hidden;
  return true;
end $$;

revoke all on function public.admin_set_customer_type(text, text, text) from public;
grant execute on function public.admin_set_customer_type(text, text, text) to anon;
revoke all on function public.admin_set_customer_hidden(text, text, boolean) from public;
grant execute on function public.admin_set_customer_hidden(text, text, boolean) to anon;
