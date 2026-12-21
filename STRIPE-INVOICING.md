# Stripe invoicing

When a pro taps **Mark complete** in the portal, they see "Good job, nice
work!" with any one-off add-ons to type in (what it was + price, **Save
add-on**), then tap **Send invoice**, and the customer gets a Stripe
invoice by email with a payment link (card, Apple Pay, Google Pay, Cash App
Pay). Since Dec 21 (`supabase/pro-invoice.sql`) nothing is sent on Mark
complete by itself: that file drops the `sm_auto_invoice` trigger, and
`portal_send_invoice` calls `send-invoice` the same way it did. One-off
add-ons live in their own `job_extras` table (never in `bookings.add_ons`);
`portal_add_extra` raises the total and the pro's pay by their split, and
`send-invoice` puts each on its own "Add-on: …" line. When they pay, admin's booking card shows **Paid ✓**. Admin can also
send an invoice by hand (**Send Invoice**) or send it again (**Resend**).

## The pieces

| Piece | Where | What it does |
|---|---|---|
| `send-invoice` | `supabase/functions/send-invoice/index.ts` | Holds the Stripe secret key. Bills `bookings.total` for one booking, saves the invoice on the booking. |
| `stripe-webhook` | `supabase/functions/stripe-webhook/index.ts` | Stripe calls it on `invoice.paid`; it checks Stripe's signature and sets `bookings.paid_at`. |
| `supabase/stripe.sql` | SQL Editor | Invoice columns, the trigger that calls send-invoice when `job_finished_at` is first set (portal_complete), and `admin_check` for admin sign-in. |
| `admin.html` | `invoiceStateHtml()`, `sendInvoice()` | Shows Send Invoice / Invoicing… / View Invoice + Resend / Paid ✓. Never writes invoice columns itself. |

Booking columns: `stripe_invoice_id` (`'pending'` while one is being made),
`invoice_url`, `invoice_sent_at`, `invoice_error` (last failure, shown on the
card), `paid_at`. `invoice_number` and `invoice_pdf` (`supabase/invoice-number.sql`,
on bookings and blocked_work) are saved by send-invoice in a separate step that
can't fail an invoice; crm.html shows them and calls `{ backfill: true, key }`
once per load to fill them in on older invoices.

## Paid outside Stripe

Admin's booking cards and the CRM's customer cards have **Mark Paid** (Cash, Check, Venmo, Zelle,
Other) on any job, past or future: `admin_mark_paid` (`supabase/mark-paid.sql`, admin key) sets
`paid_at` and `paid_method`. Undo clears only hand-marked payments (`paid_method` set), never a
Stripe one. The Mark-complete auto invoice skips a booking that's already paid. A Stripe invoice
already out is not touched: mark it paid in Stripe too, or Stripe keeps sending reminders.

## Rules (in send-invoice)

- With the network admin key (admin.html): any booking, and Resend.
- Without a key (the trigger): only a booking whose job is finished and has no
  invoice yet. So a stranger calling it can only cause an invoice that was
  due anyway.
- One invoice per booking: the booking is claimed before Stripe is called, so
  a double tap or the trigger plus admin at once makes one invoice.
- No amount (commercial consults) or no email: skipped, nothing sent.
- If Stripe fails before the invoice is final, the draft is deleted and the
  error shows on the card; tap Send Invoice to try again. If it fails after
  (the send step), the invoice is kept and Resend sends it.
- Due the day it's sent ("due upon completion", as the terms say). The line reads "Package — date (add-ons: …)".
- The amount is whatever `total` says when the job is finished, so edit the
  price on the card before the pro finishes if it changed.

## Setup (test mode first)

Stripe has a test mode with its own keys. Do everything below with test keys,
run one job through, then repeat steps 1, 4 and 5 with live keys.

1. **Stripe key.** Stripe Dashboard → turn on **Test mode** → Developers →
   API keys → copy the **Secret key** (`sk_test_...`).
2. **SQL.** Supabase → SQL Editor → paste `supabase/stripe.sql` → Run.
3. **send-invoice.** Supabase → Edge Functions → open `send-invoice` (or
   Deploy a new function with that exact name) → replace the code with
   `supabase/functions/send-invoice/index.ts` → Deploy. In the function's
   settings turn **Verify JWT off**.
4. **stripe-webhook.** Same thing, named `stripe-webhook`, code from
   `supabase/functions/stripe-webhook/index.ts`, **Verify JWT off**.
   Then in Stripe → Developers → Webhooks → Add endpoint:
   URL: the function's own address from its page in Supabase (copy button). The live one is
   `https://ykjkcegpwiqhpfcgkwro.supabase.co/functions/v1/rapid-function`: the dashboard
   name is stripe-webhook but the address kept the random name (Stripe 404ed Dec 17-21),
   event `invoice.paid`. Open the endpoint and copy its **Signing secret**
   (`whsec_...`).
5. **Secrets.** Supabase → Edge Functions → Secrets: set
   `STRIPE_SECRET_KEY` (step 1) and `STRIPE_WEBHOOK_SECRET` (step 4).
6. **Stripe settings** (once, they carry over to live):
   - Settings → Payment methods: card, Apple Pay, Google Pay, Cash App Pay.
   - Settings → Branding: logo, coral `#F56E64`.
   - Settings → Public details: support email and phone (customers reply to
     the invoice email to reach you).
   - Settings → Billing → Invoices: reminders if you want them.
7. **Admin sign-in.** admin.html now asks for the network admin key instead
   of the old password (Supabase → SQL Editor:
   `select admin_key from network_settings;`).

**Test run:** make a booking with your own email (in test mode Stripe only
emails addresses on your Stripe team), have a pro mark it complete, check the
email, pay with card `4242 4242 4242 4242` (any future date, any CVC), and
check admin shows Paid ✓.

**Going live:** Stripe → turn off Test mode → copy the live secret key
(`sk_live_...`) into `STRIPE_SECRET_KEY`; add the same webhook endpoint in
live mode and put its signing secret into `STRIPE_WEBHOOK_SECRET`. Test-mode
invoice ids on old bookings won't exist in live mode; that only matters for
Resend on those.

## Checking

- A card says **Invoicing…** for more than a minute: the function didn't
  answer. Supabase → Edge Functions → send-invoice → Logs. To free it:
  `update bookings set stripe_invoice_id = null where stripe_invoice_id = 'pending' and id = '…';`
- Nothing happens on Mark complete: check `select * from net._http_response order by created desc limit 5;`
  (pg_net's log) and the send-invoice logs.
- Paid ✓ never shows: Stripe → Webhooks → the endpoint → recent deliveries.

## Manual jobs

Jobs Levi enters himself (admin's "What's the time for?" list, `blocked_work`)
get a Send Invoice button too: `send-invoice` with `{ work_id, key }` (admin key
only, never automatic). The invoice line is the job's "Invoice line item"
(`invoice_desc`) when one was typed, else "Residential/Commercial window
cleaning — date". The same `invoice_desc` is used on jobs sent to a pro
(`bookings.invoice_desc`). Pro notes never go on an invoice. Recurring copies
(Mark Complete → + Monthly etc.) don't carry the old invoice over.
