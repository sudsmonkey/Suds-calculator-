-- Suds Monkey: editable pricing (admin.html → Pricing tab). See PRICING.md.
--
-- One row holds every price the calculator uses, as a JSON object of
-- overrides. Keys left out fall back to the defaults written in
-- calculator.html (DEFAULT_PRICING), so an empty object = today's prices.
--
-- Anyone can read the prices (the calculator does, with the publishable key).
-- Only admin_set_pricing can change them, and it needs the network admin key
-- (network_settings, supabase/vendor-portal.sql — run that first).
--
-- Safe to run more than once.

create table if not exists public.site_pricing (
  id int primary key default 1 check (id = 1),
  prices jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
insert into public.site_pricing (id) values (1) on conflict do nothing;

alter table public.site_pricing enable row level security;
drop policy if exists "Anyone can read prices" on public.site_pricing;
create policy "Anyone can read prices" on public.site_pricing
  for select to anon, authenticated using (true);
grant select on public.site_pricing to anon, authenticated;
revoke insert, update, delete on public.site_pricing from anon, authenticated;

-- The keys the calculator understands. Anything else is rejected so a typo
-- can't silently do nothing.
create or replace function public._sm_pricing_keys() returns text[]
  language sql immutable as $$
  select array[
    'rate_lemur', 'rate_gorilla', 'rate_silver',
    'story_1_5', 'story_2', 'story_3', 'bonus_room_sqft',
    'french_some', 'french_most_lemur', 'french_most_gorilla', 'french_most_silver',
    'screen_removal', 'addon_screens', 'addon_tracks', 'addon_mirror',
    'storm_floor1', 'storm_floor2',
    'member_discount_pct', 'referral_off'
  ]
$$;

create or replace function public.admin_set_pricing(p_key text, p_prices jsonb) returns json
  language plpgsql security definer set search_path = public as $$
declare
  k text;
  v jsonb;
begin
  perform _sm_admin(p_key);
  if p_prices is null or jsonb_typeof(p_prices) <> 'object' then
    raise exception 'Prices must be a JSON object.';
  end if;
  for k, v in select * from jsonb_each(p_prices) loop
    if not (k = any (_sm_pricing_keys())) then
      raise exception 'Unknown price: %', k;
    end if;
    if jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric < 0 then
      raise exception 'Price % must be a number of 0 or more.', k;
    end if;
    if k = 'member_discount_pct' and (v #>> '{}')::numeric > 100 then
      raise exception 'Member discount can''t be over 100%%.';
    end if;
    if k like 'rate_%' and (v #>> '{}')::numeric > 10 then
      raise exception 'Per-sq-ft rate % looks too high (over $10).', k;
    end if;
  end loop;
  update site_pricing set prices = p_prices, updated_at = now() where id = 1;
  return json_build_object('ok', true, 'updated_at', now());
end $$;

revoke all on function public.admin_set_pricing(text, jsonb) from public;
grant execute on function public.admin_set_pricing(text, jsonb) to anon, authenticated;
