-- Signs the owner up as the network's first pro, already approved and
-- ranked #1, without the portal onboarding (no W-9 / insurance uploads).
-- Run once in Supabase -> SQL Editor, after supabase/vendor-portal.sql.
-- Edit the name / phone / email first. payout_rate 1.00 = keep 100%.
-- The result is your portal code:
--   https://sudsmonkey.github.io/Suds-calculator-/portal.html?code=YOUR_CODE

insert into public.contractors
  (name, company_name, phone, email, status, rank, payout_rate, approved_at)
values
  ('Levi', 'Suds Monkey', '(405) 882-2277', 'levi@okcsuds.com', 'approved', 1, 1.00, now())
returning access_code;
