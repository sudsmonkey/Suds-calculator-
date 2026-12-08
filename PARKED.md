# Parked

One list of what's been decided but not built yet, roughly in the order we
plan to pick it up. Details live in the linked notes files.

## Next up

1. **Stripe invoicing goes live** (see `STRIPE-INVOICING.md`, `SECURITY-NOTES.md`)
   - Lock `send-invoice` to the network admin key (today anyone with the
     public site key could send an invoice as Suds Monkey).
   - Change the admin password (it's visible in the public repo).
   - In Stripe: turn on card, Apple Pay, Google Pay and Cash App Pay; add the
     logo and coral color; set the reply-to email (the rain guarantee says
     "reply to your invoice email").
   - Show **Paid ✓** on admin's booking cards (Stripe webhook on `invoice.paid`).
   - Decide: send automatically when the pro taps Mark complete, or only from
     admin; and Stripe's invoice email vs a Suds Monkey one ("Book again").
   - Test end to end in Stripe test mode before switching to live.
2. **sudsmonkey.io on Vercel** (Levi has bought the domain and signed up)
   - Vercel: import the repo, preset "Other", no build; add the domain and
     `www` → apex; put Vercel's DNS records in Namecheap.
   - Then switch every `sudsmonkey.github.io/Suds-calculator-` reference
     (canonicals, Open Graph, sitemap, robots, JSON-LD, admin's `PORTAL_URL`,
     bright-endpoint's `SITE_URL`) and redeploy bright-endpoint.
   - Add `sudsmonkey.io/*` to the Google Maps key's allowed referrers; add the
     domain in Search Console. Vercel Hobby is non-commercial; Pro is $20/mo.

## After that

- **App (PWA), portal first.** Web app manifest + icon so pros can add the
  portal to their home screen and open it signed in; then push notifications
  for job offers (offers are time-limited, email is slow). Push needs a small
  Supabase piece to send them, and on iPhone only works once added to the
  home screen. Admin second (new bookings and leads). Not for customers.
- **Record terms acceptance** on each booking (time + terms version) and show
  it on the admin card.
- **Referral credit** via a Stripe credit note on an unpaid invoice (see the
  Ideas note in the FAQ doc). Needs an after-the-job flow first.
- **Business hours** in the home page's structured data don't match Saturday
  8 AM or the FAQ's 8–7 reply window. Levi treats hours as a separate thing.

## Experiments

- **Auto-scroll tour** on the home page, live only for `index.html?tour=1`
  (`&speed=N`, `&pill=0` for recordings). Decide whether to turn it on for
  everyone; if so, add a `tour` funnel event to compare quote rates.

## Smaller / someday

- Day-before reminder email.
- Home-size check on the quote.
- VSL video.
- "Draft · for lawyer review" pass on `terms.html`.
- Portal items in `VENDOR-PORTAL.md` → "Not built yet".
- Storm-windows wizard report in `STORM-FLOW-NOTES.md` (not reproduced).
