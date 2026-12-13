-- ============================================================================
-- Suds Monkey: invoice numbers and PDF copies (for crm.html)
-- ============================================================================
-- Paste into Supabase -> SQL Editor -> Run. Safe to run more than once.
-- Run after supabase/stripe.sql and supabase/manual-jobs.sql.
--
-- send-invoice saves Stripe's invoice number (like "A1B2C3D4-0001") and the
-- link to the invoice's PDF on the booking / manual job. Older invoices get
-- theirs filled in the first time crm.html opens (send-invoice's backfill).
-- ============================================================================

alter table public.bookings     add column if not exists invoice_number text;
alter table public.bookings     add column if not exists invoice_pdf    text;
alter table public.blocked_work add column if not exists invoice_number text;
alter table public.blocked_work add column if not exists invoice_pdf    text;
