# Security notes

A quick audit of what's publicly visible in this repo (client-side keys,
hardcoded secrets). Parked here to revisit — nothing urgent since Stripe
invoicing isn't live yet, but worth closing out before it is.

## 1. Supabase key — fine, no action needed

`sb_publishable_...` in `admin.html`, `calendar.html`, `consult.html`,
`index.html`. This is a publishable key, meant to be public — it's only as
safe as the Row Level Security policies on the tables it can reach. Not a
leak.

## 2. Google Maps API key — verify restrictions

`AIzaSyCrEnJzvM5RCL_Y_TOymjadeQdmgB1swI8`, hardcoded in `admin.html`,
`calendar.html`, `consult.html`. Maps JavaScript API keys have to live in
client-side code, so being visible isn't itself a mistake — but it needs to
be **restricted** in Google Cloud Console:
- HTTP referrer restriction to `sudsmonkey.github.io` (and any custom
  domain in use)
- API restriction to just the Maps JavaScript API + Places API

Without those restrictions, anyone who copies the key out of the page
source could use it elsewhere and run up the Google Cloud bill on this
account. **Action:** confirm both restrictions are set in Google Cloud
Console — two-minute check.

## 3. Admin password — fixed Dec 2026

admin.html now signs in with the network admin key, checked by the database
(`admin_check` in `supabase/stripe.sql`). `ADMIN_PASSWORD` is gone, and
send-invoice only takes the admin key (or a job a pro just finished).
What's still open:

- **Bookings locked down (Dec 2026, `supabase/lock-bookings.sql`).** Before it,
  admin.html and crm.html read and edited `bookings`, `blocked_slots`,
  `blocked_work` and `ticker_jobs` with the public site key, so anyone with
  that key could read every customer's details and edit, delete or "finish"
  bookings (which fires a real Stripe invoice). Now:
  - admin.html and crm.html carry the `smAdminRest` shim (first `<script>` in
    `<body>`): their old table calls are answered through `admin_rows` /
    `admin_insert` / `admin_update` / `admin_delete`, which check the admin key.
    Filters, order and limit are applied in the browser. Before the SQL is run
    the shim falls back to the tables directly, so the pages can ship first.
  - The public key can only insert a booking (never paid, invoiced, finished,
    completed, or with a status other than pending) and read `date_iso`,
    `time`, `status` of bookings, `date`, `time` of blocked_slots and
    `job_1..3` of ticker_jobs. Nothing on blocked_work.
  - New tables admin edits directly must be added to the shim's `TABLES` and
    to `_sm_admin_table` in lock-bookings.sql.
- **Still open:** bright-endpoint's new-booking email can be re-sent by anyone
  who knows a booking's email, date, time and package (no once-only flag).
  Much harder to exploit now that bookings can't be read. Anyone can still
  insert a booking with a made-up price; it shows up in admin like any other.
- **Old passwords are public:** the old admin password (below) and the old calculator password (in the
  old `suds-calculator3 (1).zip`). Neither unlocks anything now; change them
  anywhere they were reused.

The old notes, for history:

`ADMIN_PASSWORD = '(old password, removed)'` in `admin.html`, hardcoded in plaintext,
visible to anyone who views source on the live site or browses this public
repo. Unlike the two above, this one is *supposed* to be secret — it's the
only barrier in front of:

- Customer PII (names, phones, emails, addresses) in the Bookings tab
- Full booking/calendar control (block/unblock slots, move dates, mark
  complete)
- Price editing on any booking
- The Stripe "Send Invoice" button, once live — sends a real payment
  request to a real customer

It was originally accepted as "not real security, just keeps casual
visitors out" (see the comment in `admin.html` above `ADMIN_PASSWORD`) back
when the worst case was someone poking at slot availability. That bar is
lower than what the admin panel now guards, especially once invoicing is
live and real money moves through a "Send Invoice" tap.

**Options to revisit before going live with invoicing:**
- Move the check server-side (a Supabase Edge Function that verifies the
  password and returns a session token, rather than comparing a hardcoded
  string in the browser)
- At minimum, treat the old admin password as burned (visible in a public repo) and
  rotate it to something not reused anywhere else, even if the mechanism
  stays client-side for now

No other stray secrets, `.env` files, or credentials found elsewhere in the
repo as of this audit.

## 4. Dec 17 review (ChatGPT's static review, checked against the code)

Fixed in `supabase/security-fixes.sql` + bright-endpoint + send-invoice:
- New-booking emails go out once per booking (`booking_notified_at` claim) and
  at most `BOOKING_EMAILS_PER_DAY` = 3 a day to one address.
- The hourly sweep needs `network_settings.sweep_secret`, which only the cron
  job sends.
- send-invoice returns the hosted invoice link only with the admin key, and
  passes its table per request (no shared `TABLE` variable).
- job-photos uploads only into an accepted, unfinished job's folder (20 max),
  images only, 10 MB; consult-photos images only, 20 MB.
- The old nested zip (an old calculator copy with the old password) is deleted.

Checked, no change: RLS (read-only check run Dec 17, all locked), admin key
(12 random characters, rotate with short-admin-key.sql), Google Maps key
(restricted by Levi). Left on purpose (Levi): the booking price is still sent by
the page and not re-checked by the server.
