-- Signs the owner up as the network's first pro, already approved and
-- ranked #1, without the portal onboarding (no W-9 / insurance uploads).
-- Run once in Supabase -> SQL Editor, after supabase/vendor-portal.sql.
-- Edit the name / phone / email first. payout_rate 1.00 = keep 100%.
--
-- Part 1 switches portal codes to the short form (K7MQ-2XPA-9DRT). It's the
-- same change as the current supabase/vendor-portal.sql, here so you don't
-- have to re-run that whole file. Safe to run more than once.
-- Part 2 adds you and shows your code. Your portal link:
--   https://sudsmonkey.github.io/Suds-calculator-/portal.html?code=YOUR_CODE

-- Part 1: short codes ------------------------------------------------------
create or replace function public._sm_new_code() returns text
  language plpgsql volatile as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  b   bytea := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
  idx int[] := array[0,1,2,3,4,5,7,9,10,11,12,13];
  out text := '';
begin
  for i in 1..12 loop
    if i in (5, 9) then out := out || '-'; end if;
    out := out || substr(alphabet, (get_byte(b, idx[i]) % length(alphabet)) + 1, 1);
  end loop;
  return out;
end $$;

create or replace function public._sm_norm_code(p text) returns text
  language sql immutable as $$ select regexp_replace(upper(coalesce(p, '')), '[^A-Z0-9]', '', 'g') $$;

alter table public.contractors alter column access_code set default public._sm_new_code();

create or replace function public._sm_contractor_login(p_code text) returns public.contractors
  language plpgsql security definer set search_path = public as $$
declare
  c contractors;
begin
  select * into c from contractors
   where _sm_norm_code(access_code) = _sm_norm_code(p_code) and length(_sm_norm_code(p_code)) >= 12;
  if not found then
    raise exception 'invalid access code' using errcode = '28000';
  end if;
  return c;
end $$;
revoke all on function public._sm_contractor_login(text) from public, anon, authenticated;

-- Part 2: you, as pro #1 ---------------------------------------------------
insert into public.contractors
  (name, company_name, phone, email, status, rank, payout_rate, approved_at)
values
  ('Levi', 'Suds Monkey', '(405) 882-2277', 'levi@okcsuds.com', 'approved', 1, 1.00, now())
returning access_code;
