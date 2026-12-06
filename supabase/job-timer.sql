-- Job timer for the pro portal. Run once in the Supabase SQL editor.
-- "Start job" stamps started_at; "Mark complete" already stamps completed_at.
-- Time on the job = completed_at - started_at. Both times are also copied
-- onto the booking (job_started_at / job_finished_at) for admin's cards.
-- Safe to run again.

alter table public.job_offers add column if not exists started_at timestamptz;
alter table public.bookings add column if not exists job_started_at timestamptz;
alter table public.bookings add column if not exists job_finished_at timestamptz;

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
  if t is not null then
    update bookings set job_started_at = t
     where id = (select booking_id from job_offers where id = p_offer_id);
  end if;
  if t is null then
    select started_at into t from job_offers
     where id = p_offer_id and contractor_id = c.id and status = 'accepted' and completed_at is null;
    if t is null then raise exception 'This job can''t be started.'; end if;
  end if;
  return json_build_object('ok', true, 'started_at', t);
end $$;

create or replace function public.portal_complete(p_code text, p_offer_id uuid, p_photo_paths text[]) returns json
  language plpgsql security definer set search_path = public as $$
declare
  c contractors := _sm_contractor(p_code);
begin
  if coalesce(array_length(p_photo_paths, 1), 0) = 0 then
    raise exception 'Add at least one after photo.';
  end if;
  update job_offers
     set completed_at = now(), photo_paths = p_photo_paths
   where id = p_offer_id and contractor_id = c.id and status = 'accepted' and completed_at is null;
  if not found then raise exception 'This job can''t be marked complete.'; end if;
  update bookings set completed = true, job_finished_at = now()
   where id = (select booking_id from job_offers where id = p_offer_id);
  return json_build_object('ok', true, 'released_at', now() + _sm_payout_hold());
end $$;


-- Copy any times already recorded onto their bookings.
update bookings b set job_started_at = o.started_at, job_finished_at = o.completed_at
  from job_offers o
 where o.booking_id = b.id and o.status = 'accepted'
   and (o.started_at is not null or o.completed_at is not null);

grant execute on function public.portal_start_job(text, uuid) to anon;
