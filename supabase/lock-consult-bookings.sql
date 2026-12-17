-- Locks the old consult_bookings table (Dec 17). Nothing on the site uses it any
-- more (consults save to bookings), but strangers could read it. Deletes nothing:
-- the rows stay, only the public read is taken away.
do $$
declare p record;
begin
  execute 'alter table public.consult_bookings enable row level security';
  for p in select policyname from pg_policies
            where schemaname = 'public' and tablename = 'consult_bookings'
              and cmd in ('SELECT', 'ALL') and ('anon' = any(roles) or 'public' = any(roles)) loop
    execute format('drop policy %I on public.consult_bookings', p.policyname);
  end loop;
  execute 'revoke select on public.consult_bookings from anon';
end $$;

-- Check: should say "locked", and how many old rows it holds.
select 'consult_bookings' as table_name,
       case when has_table_privilege('anon', 'public.consult_bookings', 'select') then 'still readable' else 'locked' end as stranger_can_read,
       (select count(*) from public.consult_bookings) as rows_in_it;
