-- Storm window / historic home inquiries from the calculator's "Send a
-- Message" form (Dec 2026). Run once in Supabase -> SQL Editor, after
-- supabase/vendor-portal.sql (uses _sm_admin for the admin key). Safe to run again.
--
-- The site can only add a lead (submit_lead) -- it can't read them back.
-- Admin's Leads tab reads and updates them with the network admin key.
-- Emails go through the bright-endpoint function ({ type: 'lead', lead_id }),
-- once per lead (notified).

create table if not exists public.leads (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  kind         text not null default 'storm' check (kind in ('storm')),
  first_name   text not null,
  last_name    text,
  phone        text,
  email        text not null,
  address      text,
  contact_pref text check (contact_pref in ('call', 'text', 'email')),
  notes        text,
  details      jsonb,              -- calculator answers: sq ft, stories, storm window counts, historic
  estimate     numeric,            -- the Storm Package price they saw
  status       text not null default 'new' check (status in ('new', 'contacted', 'booked', 'closed')),
  notified     boolean not null default false,
  updated_at   timestamptz not null default now()
);
create index if not exists leads_created_idx on public.leads (created_at desc);
alter table public.leads enable row level security;   -- no policies: only the functions below touch it

create or replace function public.submit_lead(
  p_first_name text, p_last_name text, p_phone text, p_email text, p_address text,
  p_contact_pref text, p_notes text, p_details jsonb, p_estimate numeric
) returns uuid
  language plpgsql security definer set search_path = public as $$
declare
  new_id uuid;
begin
  if coalesce(trim(p_first_name), '') = '' then raise exception 'Please add your name.'; end if;
  if coalesce(trim(p_email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Please add a valid email.'; end if;
  if p_contact_pref is not null and p_contact_pref not in ('call', 'text', 'email') then raise exception 'Pick call, text or email.'; end if;
  if p_contact_pref in ('call', 'text') and length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) < 10 then
    raise exception 'Please add a phone number so we can %.', p_contact_pref;
  end if;
  if length(coalesce(p_notes, '')) > 2000 or length(coalesce(p_address, '')) > 300 then raise exception 'That''s a bit long. Please shorten it.'; end if;
  -- Light spam brake: one inquiry per email per 10 minutes.
  if exists (select 1 from leads where lower(email) = lower(trim(p_email)) and created_at > now() - interval '10 minutes') then
    raise exception 'We already got your request. We''ll be in touch soon.';
  end if;
  insert into leads (first_name, last_name, phone, email, address, contact_pref, notes, details, estimate)
  values (trim(p_first_name), nullif(trim(p_last_name), ''), nullif(trim(p_phone), ''), trim(p_email),
          nullif(trim(p_address), ''), p_contact_pref, nullif(trim(p_notes), ''), p_details, p_estimate)
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.admin_leads(p_key text) returns json
  language plpgsql security definer set search_path = public as $$
begin
  perform _sm_admin(p_key);
  return coalesce((select json_agg(l order by l.created_at desc) from leads l), '[]'::json);
end $$;

create or replace function public.admin_set_lead_status(p_key text, p_id uuid, p_status text) returns json
  language plpgsql security definer set search_path = public as $$
begin
  perform _sm_admin(p_key);
  if p_status not in ('new', 'contacted', 'booked', 'closed') then raise exception 'Unknown status.'; end if;
  update leads set status = p_status, updated_at = now() where id = p_id;
  if not found then raise exception 'Lead not found.'; end if;
  return json_build_object('ok', true);
end $$;

revoke all on function public.submit_lead(text, text, text, text, text, text, text, jsonb, numeric) from public;
revoke all on function public.admin_leads(text) from public;
revoke all on function public.admin_set_lead_status(text, uuid, text) from public;
grant execute on function public.submit_lead(text, text, text, text, text, text, text, jsonb, numeric) to anon;
grant execute on function public.admin_leads(text) to anon;
grant execute on function public.admin_set_lead_status(text, uuid, text) to anon;
