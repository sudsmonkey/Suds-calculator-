-- Which SQL patches has this database had? Paste into Supabase -> SQL Editor
-- and run. Read-only: it changes nothing. "missing" = run that file.
select patch, case when done then 'done' else 'missing' end as status
from (values
  ('vendor-portal.sql',   to_regclass('public.job_offers') is not null),
  ('add-owner-pro.sql',   exists (select 1 from information_schema.tables where table_name = 'contractors')
                          and exists (select 1 from public.contractors where status = 'approved')),
  ('short-admin-key.sql', exists (select 1 from pg_proc where proname = '_sm_admin'
                                  and pg_get_functiondef(oid) like '%_sm_norm_code%')),
  ('funnel.sql',          exists (select 1 from pg_constraint where conname = 'funnel_events_event_check'
                                  and pg_get_constraintdef(oid) like '%source%')),
  ('no-rush-save.sql',    exists (select 1 from pg_proc where proname = '_sm_advance'
                                  and pg_get_functiondef(oid) not like '%_sm_save_pct%')),
  ('pricing.sql',         to_regclass('public.site_pricing') is not null
                          and exists (select 1 from pg_proc where proname = 'admin_set_pricing')),
  ('saturday-slots.sql',  exists (select 1 from pg_proc where proname = 'portal_decline'
                                  and pg_get_functiondef(oid) like '%Saturdays are 8 AM only%')),
  ('leads.sql',           to_regclass('public.leads') is not null),
  ('job-timer.sql',       exists (select 1 from information_schema.columns
                                  where table_name = 'bookings' and column_name = 'job_finished_at')),
  ('wizard-answers.sql',  exists (select 1 from information_schema.columns
                                  where table_name = 'bookings' and column_name = 'wizard_answers')),
  ('crew.sql',            exists (select 1 from information_schema.columns
                                  where table_name = 'contractors' and column_name = 'work_type')),
  ('stripe.sql',          exists (select 1 from pg_trigger where tgname = 'sm_auto_invoice')
                          and exists (select 1 from pg_proc where proname = 'admin_check')),
  ('pro-pay.sql',         exists (select 1 from pg_proc where proname = 'portal_remove_screen_charge')),
  ('photos-optional.sql', exists (select 1 from pg_proc where proname = 'portal_complete'
                                  and pg_get_functiondef(oid) not like '%at least one after photo%')),
  ('manual-jobs.sql',     exists (select 1 from information_schema.columns
                                  where table_name = 'blocked_work' and column_name = 'invoice_desc')
                          and exists (select 1 from pg_proc where proname = 'admin_send_job')),
  ('push.sql',            to_regclass('public.pro_push_subs') is not null
                          and exists (select 1 from pg_proc where proname = 'portal_push_save'))
) as t(patch, done);
