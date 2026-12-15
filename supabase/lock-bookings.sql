-- Locks bookings, blocked_slots, blocked_work and ticker_jobs (Dec 2026 audit).
--
-- Before this, admin.html and crm.html read and edited these tables with the
-- public site key, so anyone holding that key (it's in every page) could read
-- every customer's details and edit, delete or "finish" bookings.
--
-- After it:
--   * admin.html / crm.html reach these tables only through the admin_rows /
--     admin_insert / admin_update / admin_delete functions below, which check
--     the network admin key (_sm_admin). The pages route their old table calls
--     through them (the smAdminRest shim near the top of each page's script).
--   * The public key can only:
--       bookings      : insert a new booking (no paid/invoice/finished fields),
--                       and read date_iso, time, status (taken times)
--       blocked_slots : read date, time
--       ticker_jobs   : read job_1, job_2, job_3
--       blocked_work  : nothing
--
-- ORDER: deploy the new admin.html / crm.html first (they work before and
-- after this file), THEN run this whole file in Supabase -> SQL Editor.
-- Safe to run again. Needs supabase/vendor-portal.sql (for _sm_admin).

-- ---------------------------------------------------------------------------
-- 1. key-checked table access for admin
-- ---------------------------------------------------------------------------
create or replace function public._sm_admin_table(p_table text) returns void
  language plpgsql immutable as $$
begin
  if p_table is null or p_table not in ('bookings', 'blocked_slots', 'blocked_work', 'ticker_jobs') then
    raise exception 'table not allowed: %', p_table;
  end if;
end $$;

-- Raises PostgREST's wording for an unknown column, so the pages' existing
-- "column missing, retry without it" fallbacks keep working.
create or replace function public._sm_admin_cols(p_table text, p_row jsonb) returns text[]
  language plpgsql stable security definer set search_path = public as $$
declare
  k text;
  cols text[] := '{}';
begin
  if p_row is null or jsonb_typeof(p_row) <> 'object' then
    raise exception 'row must be a JSON object';
  end if;
  for k in select jsonb_object_keys(p_row) loop
    if not exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = p_table and column_name = k) then
      raise exception 'Could not find the ''%'' column of ''%'' in the schema cache', k, p_table;
    end if;
    cols := cols || k;
  end loop;
  return cols;
end $$;

create or replace function public.admin_rows(p_key text, p_table text) returns jsonb
  language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform _sm_admin(p_key);
  perform _sm_admin_table(p_table);
  execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I t', p_table) into r;
  return r;
end $$;

-- p_rows: one object or an array of objects. Returns the inserted rows.
create or replace function public.admin_insert(p_key text, p_table text, p_rows jsonb) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare
  item jsonb;
  cols text[];
  one jsonb;
  out_rows jsonb := '[]'::jsonb;
begin
  perform _sm_admin(p_key);
  perform _sm_admin_table(p_table);
  for item in select * from jsonb_array_elements(case when jsonb_typeof(p_rows) = 'array' then p_rows else jsonb_build_array(p_rows) end) loop
    cols := _sm_admin_cols(p_table, item);
    if array_length(cols, 1) is null then
      execute format('insert into public.%I default values returning to_jsonb(%I.*)', p_table, p_table) into one;
    else
      execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1) r returning to_jsonb(%I.*)',
        p_table,
        (select string_agg(format('%I', c), ', ') from unnest(cols) c),
        (select string_agg(format('r.%I', c), ', ') from unnest(cols) c),
        p_table, p_table)
        using item into one;
    end if;
    out_rows := out_rows || jsonb_build_array(one);
  end loop;
  return out_rows;
end $$;

-- Updates the rows whose id is in p_ids with the columns in p_patch.
create or replace function public.admin_update(p_key text, p_table text, p_ids text[], p_patch jsonb) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare
  cols text[];
  r jsonb;
begin
  perform _sm_admin(p_key);
  perform _sm_admin_table(p_table);
  cols := _sm_admin_cols(p_table, p_patch);
  if array_length(cols, 1) is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return '[]'::jsonb;
  end if;
  execute format('with u as (update public.%I t set %s from jsonb_populate_record(null::public.%I, $1) r
                   where t.id::text = any($2) returning t.*)
                  select coalesce(jsonb_agg(to_jsonb(u)), ''[]''::jsonb) from u',
    p_table,
    (select string_agg(format('%I = r.%I', c, c), ', ') from unnest(cols) c),
    p_table)
    using p_patch, p_ids into r;
  return r;
end $$;

create or replace function public.admin_delete(p_key text, p_table text, p_ids text[]) returns jsonb
  language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  perform _sm_admin(p_key);
  perform _sm_admin_table(p_table);
  if coalesce(array_length(p_ids, 1), 0) = 0 then return '[]'::jsonb; end if;
  execute format('with d as (delete from public.%I t where t.id::text = any($1) returning t.*)
                  select coalesce(jsonb_agg(to_jsonb(d)), ''[]''::jsonb) from d', p_table)
    using p_ids into r;
  return r;
end $$;

revoke all on function public._sm_admin_cols(text, jsonb) from public, anon, authenticated;
revoke all on function public.admin_rows(text, text)                  from public;
revoke all on function public.admin_insert(text, text, jsonb)         from public;
revoke all on function public.admin_update(text, text, text[], jsonb) from public;
revoke all on function public.admin_delete(text, text, text[])        from public;
grant execute on function public.admin_rows(text, text)                  to anon;
grant execute on function public.admin_insert(text, text, jsonb)         to anon;
grant execute on function public.admin_update(text, text, text[], jsonb) to anon;
grant execute on function public.admin_delete(text, text, text[])        to anon;

-- The ungated helpers anon never needs to call directly.
do $$
begin
  if to_regprocedure('public._sm_slot_free(text, text, text)') is not null then
    revoke all on function public._sm_slot_free(text, text, text) from public, anon, authenticated;
  end if;
  if to_regprocedure('public._sm_next_pro(text)') is not null then
    revoke all on function public._sm_next_pro(text) from public, anon, authenticated;
  end if;
end $$;


-- ---------------------------------------------------------------------------
-- 2. lock the tables
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
  pol record;
  c text;
  cols text;
  chk text;
  want_cols text[];
begin
  foreach t in array array['bookings', 'blocked_slots', 'blocked_work', 'ticker_jobs'] loop
    if to_regclass('public.' || t) is null then continue; end if;

    execute format('alter table public.%I enable row level security', t);
    -- Drop every existing policy so no old "anyone can read/edit" rule survives.
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', pol.policyname, t);
    end loop;
    execute format('revoke all on public.%I from anon, authenticated', t);

    want_cols := case t
      when 'bookings'      then array['date_iso', 'time', 'status']
      when 'blocked_slots' then array['date', 'time']
      when 'ticker_jobs'   then array['job_1', 'job_2', 'job_3']
      else array[]::text[] end;
    select string_agg(format('%I', x), ', ') into cols
      from unnest(want_cols) x
     where exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = t and column_name = x);
    if cols is not null then
      execute format('grant select (%s) on public.%I to anon, authenticated', cols, t);
      execute format('create policy "public read" on public.%I for select to anon, authenticated using (true)', t);
    end if;
  end loop;

  -- New bookings from the site: allowed, but never pre-paid, pre-invoiced or
  -- pre-finished, and only as a fresh request.
  if to_regclass('public.bookings') is not null then
    execute 'grant insert on public.bookings to anon, authenticated';
    chk := 'true';
    foreach c in array array['paid_at', 'paid_method', 'stripe_invoice_id', 'invoice_url', 'invoice_sent_at',
                             'invoice_number', 'invoice_pdf', 'job_started_at', 'job_finished_at'] loop
      if exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'bookings' and column_name = c) then
        chk := chk || format(' and %I is null', c);
      end if;
    end loop;
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'bookings' and column_name = 'completed') then
      chk := chk || ' and coalesce(completed, false) = false';
    end if;
    if exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'bookings' and column_name = 'status') then
      chk := chk || ' and (status is null or status = ''pending'')';
    end if;
    execute format('create policy "public book" on public.bookings for insert to anon, authenticated with check (%s)', chk);
  end if;
end $$;

-- Check: run these after. Both should show only the rules above.
--   select tablename, policyname, cmd from pg_policies
--    where schemaname = 'public' and tablename in ('bookings','blocked_slots','blocked_work','ticker_jobs');
--   select table_name, column_name, privilege_type from information_schema.column_privileges
--    where grantee = 'anon' and table_name in ('bookings','blocked_slots','ticker_jobs') order by 1, 2;
