-- Crew vs. own business (Dec 2026).
-- A pro either works as Suds Monkey crew (customers see Suds Monkey, no
-- business name, no insurance / workers' comp upload) or runs their own
-- business (the original sub flow). They pick it on portal.html's signup.
-- For a database that already ran supabase/vendor-portal.sql.
-- Run once in Supabase -> SQL Editor. Safe to run again.

alter table public.contractors
  add column if not exists work_type text not null default 'sub';
do $$ begin
  alter table public.contractors add constraint contractors_work_type_check check (work_type in ('crew', 'sub'));
exception when duplicate_object then null; end $$;

create or replace function public.portal_me(p_code text) returns json
  language plpgsql security definer set search_path = public as $$
declare
  c contractors := _sm_contractor_login(p_code);
begin
  return json_build_object(
    'id', c.id, 'name', c.name, 'company_name', c.company_name,
    'work_type', c.work_type,
    'phone', c.phone, 'email', c.email, 'service_area', c.service_area,
    'status', c.status,
    'has_insurance', c.insurance_path is not null,
    'has_w9', c.w9_path is not null,
    'comp_type', c.comp_type,
    'has_comp', c.comp_path is not null,
    'payout_rate', c.payout_rate,
    'rush_share', _sm_rush_pro_share(),
    'terms_version', _sm_terms_version());
end $$;

-- Same as vendor-portal.sql's version, plus p_work_type. Crew skip the
-- insurance and workers' comp checks and have no business name.
drop function if exists public.portal_submit_profile(text, text, text, text, text, text, text, text, text, text, text);
drop function if exists public.portal_submit_profile(text, text, text, text, text, text, text, text, text, text, text, text);
create or replace function public.portal_submit_profile(
  p_code text, p_company text, p_phone text, p_email text, p_service_area text,
  p_insurance_path text, p_w9_path text, p_comp_type text, p_comp_path text,
  p_signature text, p_terms_version text, p_work_type text default 'sub') returns json
  language plpgsql security definer set search_path = public as $$
declare
  c contractors := _sm_contractor_login(p_code);
  prefix text := c.id::text || '/';
  crew boolean := p_work_type = 'crew';
begin
  if c.status not in ('invited', 'submitted') then
    raise exception 'Your profile is already approved. Call Suds Monkey to change it.';
  end if;
  if p_work_type is null or p_work_type not in ('crew', 'sub') then
    raise exception 'Choose how you''ll work with Suds Monkey.';
  end if;
  if coalesce(trim(p_phone), '') = '' or coalesce(trim(p_email), '') = '' then
    raise exception 'Add your phone and email.';
  end if;
  if coalesce(trim(p_service_area), '') = '' then
    raise exception 'Add the areas you cover.';
  end if;
  if not crew and (coalesce(p_insurance_path, c.insurance_path) is null or coalesce(p_insurance_path, c.insurance_path) not like prefix || '%') then
    raise exception 'Upload your insurance certificate.';
  end if;
  if coalesce(p_w9_path, c.w9_path) is null or coalesce(p_w9_path, c.w9_path) not like prefix || '%' then
    raise exception 'Upload your W-9.';
  end if;
  if not crew then
    if p_comp_type is null or p_comp_type not in ('policy', 'exempt') then
      raise exception 'Choose your workers'' comp option.';
    end if;
    if coalesce(p_comp_path, c.comp_path) is null or coalesce(p_comp_path, c.comp_path) not like prefix || '%'
       or (p_comp_path is null and c.comp_type is distinct from p_comp_type) then
      raise exception 'Upload your workers'' comp certificate or signed exemption.';
    end if;
  end if;
  if p_terms_version is distinct from _sm_terms_version() then
    raise exception 'The terms were updated. Refresh the page and review them again.';
  end if;
  if length(coalesce(trim(p_signature), '')) < 3 then
    raise exception 'Type your full name to sign the terms.';
  end if;

  update contractors set
    work_type         = p_work_type,
    company_name      = case when crew then null else nullif(trim(p_company), '') end,
    phone             = trim(p_phone),
    email             = trim(p_email),
    service_area      = trim(p_service_area),
    insurance_path    = case when crew then insurance_path else coalesce(p_insurance_path, insurance_path) end,
    w9_path           = coalesce(p_w9_path, w9_path),
    comp_type         = case when crew then comp_type else p_comp_type end,
    comp_path         = case when crew then comp_path else coalesce(p_comp_path, comp_path) end,
    terms_version     = p_terms_version,
    terms_signature   = trim(p_signature),
    terms_accepted_at = now(),
    submitted_at      = now(),
    status            = 'submitted'
  where id = c.id;
  return json_build_object('ok', true);
end $$;

create or replace function public.admin_pros(p_key text) returns json
  language plpgsql security definer set search_path = public as $$
begin
  perform _sm_admin(p_key);
  return (select coalesce(json_agg(row_to_json(x) order by
             array_position(array['submitted','invited','approved','paused'], x.status), x.rank nulls last, x.created_at desc), '[]'::json)
          from (select id, name, company_name, work_type, phone, email, service_area, status, access_code, payout_rate, rank,
                       insurance_path, w9_path, comp_type, comp_path, terms_version, terms_signature, terms_accepted_at,
                       submitted_at, approved_at, created_at,
                       (select count(*) from job_offers o where o.contractor_id = c.id and o.status = 'accepted') as jobs_taken
                  from contractors c) x);
end $$;

grant execute on function public.portal_submit_profile(text, text, text, text, text, text, text, text, text, text, text, text) to anon;
