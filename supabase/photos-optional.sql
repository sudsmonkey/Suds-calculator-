-- Makes after photos optional on "Mark complete" (Dec 2026). For a database
-- that already ran supabase/job-timer.sql. Run once in Supabase -> SQL Editor.
-- Safe to run again.

create or replace function public.portal_complete(p_code text, p_offer_id uuid, p_photo_paths text[]) returns json
  language plpgsql security definer set search_path = public as $$
declare
  c contractors := _sm_contractor(p_code);
begin
  update job_offers
     set completed_at = now(), photo_paths = coalesce(p_photo_paths, '{}')
   where id = p_offer_id and contractor_id = c.id and status = 'accepted' and completed_at is null;
  if not found then raise exception 'This job can''t be marked complete.'; end if;
  update bookings set completed = true, job_finished_at = now()
   where id = (select booking_id from job_offers where id = p_offer_id);
  return json_build_object('ok', true, 'released_at', now() + _sm_payout_hold());
end $$;
