# Parked

One list of what's been decided but not built yet, roughly in the order we
plan to pick it up. Details live in the linked notes files.

## Next up

1. **Stripe invoicing: live** (see `STRIPE-INVOICING.md`). Left to decide:
   Stripe's invoice email vs a Suds Monkey one ("Book again").
2. **sudsmonkey.io on Vercel: live** (Dec 15). Left for Levi:
   - Done: bright-endpoint redeployed, Maps key allows sudsmonkey.io,
     Search Console verified (manual TXT record) and sitemap submitted.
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
3. **After-the-job emails** (Dec 16; drafts in the "After-the-job emails
   (drafts)" Claude Doc). The look is settled from the previews sent to
   levi@okcsuds.com: no coral header, starts at "Hi [First name]", mint price
   cards. Buttons and the circle around each package picture share one
   colour: salmon #E78477 with white words (decided Dec 16; a little different
   from the site's deep coral Book Now on purpose. Gmail's dark mode shifts
   button colours on its own, so judge them in light mode). The quarterly
   check-in shows all three packages (Light Lemur, Gorilla Grande, Silverback
   Supreme), each with a small package picture, its member price and its own
   booking button (calendar.html with pkg, price, fn). Opening: "Hope you've
   been enjoying the clear view..." then "A lot of our customers keep things
   fresh with a quick outside clean every quarter, then a full inside-and-out
   once or twice a year." No line about tracks and screens.
   The thank-you email has no booking button (decided Dec 16): booking right
   after a job would break Levi's 21-day rule, and the quarterly email is the
   reminder anyway. It keeps the mint member-price card on its own.
   Leave a review goes to https://g.page/r/CfzTM0fSodQqEAE/review (Google
   Business Profile's review link, also on index.html's `.review-cta`).
   Left to decide with Levi: who gets what (what to offer after a Silverback
   job), a couple more drafts, then build it into bright-endpoint.
   The drafts doc still describes the one-package quarterly email, deep coral buttons.
4. **"Please confirm your booking" email** for bookings made far ahead (Dec 16).
   A short "you're booked for [date] at [time], please confirm" email with a
   confirm button, so Levi isn't texting customers to check they still want
   the job. Decided Dec 16: only for bookings made 5 or more days before the
   job (for now). Levi doesn't want a Monday job's email going out on Friday:
   it should reach them by Thursday, so it likely goes out 2 business days
   before the job (not yet confirmed). It should also pick up bookings that
   already exist. Draft preview: "CONFIRM v1" sent to levi@okcsuds.com (mint
   booking card, "Yes, I'm still good" button, call/text line for changes).
   Left to decide: what happens if they don't confirm.
   Its confirm button uses the same salmon #E78477 with white words as the
   after-the-job emails (Levi, Dec 16).

## After that

- **AI booking, step 2: book without a link** (Dec 16). Step 1 is live:
  `/api/availability` + `/api/quote` give a fully filled booking link and the
  customer taps Book. Step 2 lets an assistant acting on its own make the
  booking request, and the customer gets a "Confirm your booking" email to
  tap. Needs: email sent from the server (bright-endpoint or a Resend key in
  Vercel), a limit per email/phone/address so nobody can spam strangers, and
  where terms acceptance happens (on the confirm page). Maybe an OpenAPI file
  so ChatGPT custom GPTs can call it as an action.

- **Partner crews in Our Barrel** (Dec 16, idea only; Levi isn't there yet).
  Co-brand with real window cleaning companies in the Network: a "Partner
  crew" card in Our Barrel (index.html) beside Levi's crew, showing the
  partner's logo in the ringed circle instead of a photo, with its company
  name (`contractors.company_name`). Live since Dec 16 as a "Coming soon"
  card (`.barrel-partner` / `.partner-soon`, dashed mint circle). A real
  partner replaces it only with their logo, a written agreement (hold
  harmless) and proof of their own insurance; never a made-up company.

- **App (PWA) for admin/CRM.** The pro portal is an app with job-offer
  alerts now (VENDOR-PORTAL.md, "The portal as an app"). Admin/CRM alerts
  for new bookings and leads would reuse the same pieces. Levi gets offers
  as a pro, so this waits until he wants it. Not for customers.
- **Record terms acceptance** on each booking (time + terms version) and show
  it on the admin card.
- **Referral credit** via a Stripe credit note on an unpaid invoice (see the
  Ideas note in the FAQ doc). Needs an after-the-job flow first.
- **A2P 10DLC texting registration** (so "on our way, ~20 min out" texts
  aren't blocked). The booking page's consent checkboxes are already in place.
- **`sameAs` links in the home page's structured data**: Instagram
  (sudsmonkey_405) is in. Facebook: the page is "Suds Monkey Window
  Cleaning"; the app only gives share links (facebook.com/share/1CsPfe7Cc7/)
  and opening them as admin lands on the dashboard. Get the page's real
  address from a computer's address bar (facebook.com/... or
  profile.php?id=...), not a share link. Levi sends the links to his Google
  Business Profile, Yelp, Nextdoor etc. too, and they go in the `HomeAndConstructionBusiness` block (edit the
  generator in admin.html's Reviews tab too, see SEO-BACKLOG.md). Ties the
  profiles together as one business for Google and AI answer tools.
- **Business hours** in the home page's structured data don't match Saturday
  8 AM or the FAQ's 8–7 reply window. Levi treats hours as a separate thing.

## CRM (`crm.html`)

Grouped here; new CRM features go in crm.html, not admin.

- **Quotes / estimates** (the "Coming soon" tile): build out estimates for
  commercial and big jobs, the thing Levi still uses Markate for. Line
  items, send to the customer, accept, then turn into a job and invoice.
- **Marketing list**: bookings and consults already save
  `sms_opt_in` / `marketing_opt_in` (calendar.html, consult.html), but nothing
  shows them. Add opt-in badges on admin's booking card and the CRM customer
  view, and a CRM "Marketing list" (everyone who said yes: name, phone, email,
  date, copy/export). Manual jobs and leads need an opt-in too, and STOP
  replies from the texting service should be recorded as opt-outs.
- **After-the-job opt-in**: in the thank-you / invoice email, a clear
  "Want first dibs on seasonal deals?" yes button that opens a page with the
  full opt-in wording; their yes is saved with the date (same marketing
  opt-in). For customers who skipped the box at booking, and old customers.
- **Reports / Team** tiles are still "Coming soon".

## Merch

- **Suds Monkey merch shop** on sudsmonkey.io (like Pink's merch section):
  a shop page backed by print-on-demand (e.g. Printful: they print and ship
  each order, no stock). Also free hats/tees for top customers.
- **Starting line-up: one beanie, two styles of baseball hat and a couple
  of shirts** (hat and shirt styles to pick, e.g. a trucker and a dad cap). The beanie is light coral with the
  white monkey face (the same
  art as the home-screen icon, `app-icons/home-*.png` / `scripts/app-icons.py`).
  Print-on-demand beanies come in set colours; an exact brand coral
  (#F56E64) likely means a custom-knit run with a minimum order. Needs the
  monkey as a clean vector for embroidery.

## Smaller / someday

- Day-before reminder email.
- Home-size check on the quote.
- VSL video.
- "Draft · for lawyer review" pass on `terms.html`.
- Portal items in `VENDOR-PORTAL.md` → "Not built yet".
- Storm-windows wizard report in `STORM-FLOW-NOTES.md` (not reproduced).
