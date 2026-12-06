-- Job timer for the pro portal. Run once in the Supabase SQL editor.
-- "Start job" stamps started_at; "Mark complete" already stamps completed_at.
-- Time on the job = completed_at - started_at. Safe to run again.

alter table public.job_offers add column if not exists started_at timestamptz;

create or replace function public.portal_start_job(p_code text, p_offer_id uuid) returns json
  language plpgsql security definer set search_path = public as $$
declare
  c contractors := _sm_contractor(p_code);
  t timestamptz;
begin
  update job_offers
     set started_at = now()
   where id = p_offer_id and contractor_id = c.id and status = 'accepted'
     and started_at is null and completed_at is null
  returning started_at into t;
  if t is null then
    select started_at into t from job_offers
     where id = p_offer_id and contractor_id = c.id and status = 'accepted' and completed_at is null;
    if t is null then raise exception 'This job can''t be started.'; end if;
  end if;
  return json_build_object('ok', true, 'started_at', t);
end $$;

grant execute on function public.portal_start_job(text, uuid) to anon;
