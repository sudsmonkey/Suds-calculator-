-- "Save My Price" on the quote screen (Dec 2026). Run once in Supabase ->
-- SQL Editor, after supabase/leads.sql. Safe to run again.
--
-- A saved price is a lead with kind = 'saved': it shows up in admin's Leads
-- tab next to the storm inquiries. details holds the package and the
-- calendar.html query string (link) the customer's email button opens.
-- Emails go through bright-endpoint ({ type: 'lead', lead_id }), once per lead.

alter table public.leads drop constraint if exists leads_kind_check;
alter table public.leads add constraint leads_kind_check check (kind in ('storm', 'saved'));

create or replace function public.submit_saved_quote(
  p_first_name text, p_email text, p_phone text, p_details jsonb, p_estimate numeric
) returns uuid
  language plpgsql security definer set search_path = public as $$
declare
  new_id uuid;
begin
  if coalesce(trim(p_first_name), '') = '' then raise exception 'Please add your name.'; end if;
  if coalesce(trim(p_email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Please add a valid email.'; end if;
  if length(coalesce(p_first_name, '')) > 80 or length(coalesce(p_phone, '')) > 40
     or length(coalesce(p_details::text, '')) > 4000 then
    raise exception 'That''s a bit long. Please shorten it.';
  end if;
  if p_details is null or coalesce(p_details->>'link', '') !~ '^pkg=' then raise exception 'Something went wrong. Please try again.'; end if;
  -- Light spam brake: one saved price per email per 10 minutes.
  if exists (select 1 from leads where kind = 'saved' and lower(email) = lower(trim(p_email))
              and created_at > now() - interval '10 minutes') then
    raise exception 'We just sent your price. Check your email.';
  end if;
  insert into leads (kind, first_name, phone, email, contact_pref, details, estimate)
  values ('saved', trim(p_first_name), nullif(trim(p_phone), ''), trim(p_email), 'email', p_details, p_estimate)
  returning id into new_id;
  return new_id;
end $$;

revoke all on function public.submit_saved_quote(text, text, text, jsonb, numeric) from public;
grant execute on function public.submit_saved_quote(text, text, text, jsonb, numeric) to anon;
