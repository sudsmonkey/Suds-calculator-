-- ============================================================================
-- Suds Monkey: quarterly review asks for route customers (Levi, Dec 17)
-- ============================================================================
-- Paste into Supabase -> SQL Editor -> Run. Safe to run more than once.
-- Run after supabase/route-work.sql (and vendor-portal.sql, for _sm_notify).
--
-- Every third month after a customer joined the route (3, 6, 9... months
-- on), the first route invoice sent that month also gets a short email
-- asking for a Google review (bright-endpoint's routeReview). It keeps
-- asking each quarter until Levi taps "Left a review" on the Route tab
-- (route_review_left). route_review_month on the plan stamps the month
-- asked, so a month never gets two.
-- ============================================================================

alter table public.blocked_work add column if not exists route_review_left  boolean not null default false;
alter table public.blocked_work add column if not exists route_review_month date;

-- First invoice on a route visit (send-invoice stamps invoice_sent_at).
create or replace function public._sm_route_invoice_sent() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'route' and old.invoice_sent_at is null and new.invoice_sent_at is not null then
    perform _sm_notify(jsonb_build_object('type', 'route_review', 'work_id', new.id::text));
  end if;
  return new;
exception when others then
  raise warning 'route review notify failed: %', sqlerrm;
  return new;
end $$;

drop trigger if exists sm_route_invoice_sent on public.blocked_work;
create trigger sm_route_invoice_sent after update of invoice_sent_at on public.blocked_work
  for each row execute function public._sm_route_invoice_sent();
