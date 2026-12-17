-- Route visit invoice line, in and out visits (Dec 17): "Window cleaning
-- inside and out" (was "Inside and outside windows"). Outside visits stay
-- "Outside windows". Run once in Supabase -> SQL Editor. Safe to run again.
-- Also renames route visits already made that haven't been invoiced yet.

create or replace function public._sm_route_label(p_service text) returns text
  language sql immutable as $$
  select case p_service when 'outside' then 'Outside windows' else 'Window cleaning inside and out' end
$$;

update public.blocked_work
   set invoice_desc = 'Window cleaning inside and out' || substr(invoice_desc, length('Inside and outside windows') + 1)
 where kind = 'route' and stripe_invoice_id is null
   and invoice_desc like 'Inside and outside windows%';

-- Result: should say "Window cleaning inside and out".
select public._sm_route_label('inout') as in_and_out_line, public._sm_route_label('outside') as outside_line;
