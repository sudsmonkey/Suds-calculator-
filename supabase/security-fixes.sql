-- Security fixes from the Dec 17 review. Run once in Supabase -> SQL Editor,
-- BEFORE redeploying bright-endpoint (it reads the new columns). Safe to run
-- again. Deletes nothing.
--
--  1. bookings.booking_notified_at: bright-endpoint stamps it when the
--     new-booking emails go out, so the same booking can't be emailed twice.
--     Bookings already made are stamped now, so they can't be re-sent either.
--  2. network_settings.sweep_secret: a random secret only the database knows.
--     The hourly cron job sends it, and bright-endpoint refuses a sweep
--     without it.
--  3. job-photos: uploads only into the folder of a job a pro has accepted
--     and not finished yet (at most 20 photos), images only, 10 MB each.
--  4. consult-photos: images only, 20 MB each.

-- 1 ---------------------------------------------------------------------------
alter table public.bookings add column if not exists booking_notified_at timestamptz;
update public.bookings set booking_notified_at = now() where booking_notified_at is null;

-- 2 ---------------------------------------------------------------------------
alter table public.network_settings add column if not exists sweep_secret text;
update public.network_settings
   set sweep_secret = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
 where id = 1 and sweep_secret is null;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'suds-confirm-emails') then
    perform cron.unschedule('suds-confirm-emails');
  end if;
  perform cron.schedule('suds-confirm-emails', '5 * * * *',
    $c$select public._sm_notify(jsonb_build_object('type', 'confirm_sweep',
         'secret', (select sweep_secret from public.network_settings where id = 1)))$c$);
exception when others then
  raise notice 'pg_cron not enabled (%): confirm emails won''t go out on their own', sqlerrm;
end $$;

-- 3 ---------------------------------------------------------------------------
create or replace function public._sm_photo_upload_ok(p_name text) returns boolean
  language sql stable security definer set search_path = public, storage as $$
  select exists (select 1 from job_offers o
                  where o.id::text = split_part(p_name, '/', 1)
                    and o.status = 'accepted' and o.completed_at is null)
     and (select count(*) from storage.objects s
           where s.bucket_id = 'job-photos'
             and split_part(s.name, '/', 1) = split_part(p_name, '/', 1)) < 20
$$;
revoke all on function public._sm_photo_upload_ok(text) from public;
grant execute on function public._sm_photo_upload_ok(text) to anon;

drop policy if exists "job photos upload" on storage.objects;
create policy "job photos upload" on storage.objects
  for insert to anon
  with check (bucket_id = 'job-photos' and public._sm_photo_upload_ok(name));

update storage.buckets
   set file_size_limit = 10485760,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
 where id = 'job-photos';

-- 4 ---------------------------------------------------------------------------
update storage.buckets
   set file_size_limit = 20971520,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
 where id = 'consult-photos';

-- Result: one row to read.
select
  (select count(*) from information_schema.columns
    where table_name = 'bookings' and column_name = 'booking_notified_at') = 1      as booking_emails_once,
  (select sweep_secret is not null from public.network_settings where id = 1)      as sweep_locked,
  (select count(*) from storage.buckets where id in ('job-photos', 'consult-photos')
     and allowed_mime_types is not null)                                           as photo_buckets_limited;
