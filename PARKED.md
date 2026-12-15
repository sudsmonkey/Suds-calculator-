# Parked

One list of what's been decided but not built yet, roughly in the order we
plan to pick it up. Details live in the linked notes files.

## Next up

1. **Stripe invoicing: built, Levi's setup left** (see `STRIPE-INVOICING.md`)
   - Code is done and tested in Stripe test mode (Dec 12): invoice sent,
     due today, paid, Paid ✓ on admin. Left: "Going live" in
     STRIPE-INVOICING.md (live key, live webhook + secret, payment methods
     and branding in live mode, clear the test invoice ids).
   - Still to decide: Stripe's invoice email vs a Suds Monkey one ("Book again").
2. **sudsmonkey.io on Vercel: live** (Dec 15). Left for Levi:
   - Redeploy bright-endpoint so email links point at sudsmonkey.io.
   - Add `sudsmonkey.io/*` and `www.sudsmonkey.io/*` to the Google Maps key's
     allowed referrers; add the domain in Search Console and submit
     `https://sudsmonkey.io/sitemap.xml`.
   - Later: point the old GitHub Pages address at the new one (or turn Pages
     off) so search engines see one site. Vercel Hobby is non-commercial; Pro
     is $20/mo.
   - Update the Google Business Profile's website link to sudsmonkey.io.
   - Forward the old okcsuds site (GoDaddy) to sudsmonkey.io: GoDaddy → the
     domain → DNS → Forwarding → https://sudsmonkey.io, Permanent (301),
     Forward only (not masking). Email (MX) is unaffected; keep renewing the
     domain, a GoDaddy Website Builder plan can go.
   - Then: make the repo private, as its own step. Catches: on GitHub's free
     plan Pages stops (old address dies, so forward it first); Vercel Hobby
     only deploys a private repo's commits from the account owner, and these
     commits are authored "Claude" (test a deploy, may need Pro or a setting);
     raw.githubusercontent.com setup links stop working (use the GitHub page).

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
- **A2P 10DLC texting registration** (so "on our way, ~20 min out" texts
  aren't blocked). The booking page's consent checkboxes are already in place.
- **Marketing list in the CRM**: bookings and consults already save
  `sms_opt_in` / `marketing_opt_in` (calendar.html, consult.html), but nothing
  shows them. Add opt-in badges on admin's booking card and the CRM customer
  view, and a CRM "Marketing list" (everyone who said yes: name, phone, email,
  date, copy/export). Manual jobs and leads need an opt-in too, and STOP
  replies from the texting service should be recorded as opt-outs.
- **After-the-job opt-in**: in the thank-you / invoice email, a clear
  "Want first dibs on seasonal deals?" yes button that opens a page with the
  full opt-in wording; their yes is saved with the date (same marketing
  opt-in). For customers who skipped the box at booking, and old customers.
- **`sameAs` links in the home page's structured data**: Levi sends the
  links to his Google Business Profile, Facebook, Instagram, Yelp, Nextdoor
  etc., and they go in the `HomeAndConstructionBusiness` block (edit the
  generator in admin.html's Reviews tab too, see SEO-BACKLOG.md). Ties the
  profiles together as one business for Google and AI answer tools.
- **Business hours** in the home page's structured data don't match Saturday
  8 AM or the FAQ's 8–7 reply window. Levi treats hours as a separate thing.

## Smaller / someday

- Day-before reminder email.
- Home-size check on the quote.
- VSL video.
- "Draft · for lawyer review" pass on `terms.html`.
- Portal items in `VENDOR-PORTAL.md` → "Not built yet".
- Storm-windows wizard report in `STORM-FLOW-NOTES.md` (not reproduced).
