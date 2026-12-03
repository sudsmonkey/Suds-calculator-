-- Gives the network admin key the short form (like K7MQ-2XPA-9DRT) and lets
-- it be typed in any case, with or without dashes. For a database that already
-- ran supabase/vendor-portal.sql and supabase/add-owner-pro.sql.
-- Run once in Supabase -> SQL Editor. The result is your NEW admin key; the
-- old 32-character key stops working. If you've run supabase/funnel.sql,
-- run it again afterwards so the Funnel tab accepts the new key format too.

create or replace function public._sm_admin(p_key text) returns void
  language plpgsql security definer set search_path = public as $$
begin
  if length(_sm_norm_code(p_key)) < 12
     or not exists (select 1 from network_settings where _sm_norm_code(admin_key) = _sm_norm_code(p_key)) then
    raise exception 'invalid admin key' using errcode = '28000';
  end if;
end $$;
revoke all on function public._sm_admin(text) from public, anon, authenticated;

alter table public.network_settings alter column admin_key set default public._sm_new_code();

update public.network_settings set admin_key = public._sm_new_code() where id = 1
returning admin_key;
