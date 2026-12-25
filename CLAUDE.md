# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Deployment

This is a static GitHub Pages site — no build step, no package manager, no server.

**Deploy to production:**
```bash
git push origin <branch>:main --force-with-lease=main:origin/main
git push -u origin <branch>
```
Always push to both: the first deploys the live site, the second keeps the feature branch current. The live site is `https://sudsmonkey.io/` (Vercel, deploys from `main`; `www` redirects to it; DNS at GoDaddy). GitHub Pages still serves the old `https://sudsmonkey.github.io/Suds-calculator-/` copy from the same branch. Every absolute URL (canonicals, Open Graph, JSON-LD, sitemap, robots, admin's `PORTAL_URL`, bright-endpoint's `SITE_URL`) uses `https://sudsmonkey.io`; links between pages stay relative.

**Development branch:** `claude/calculator-visibility-4e46v0`

## Handing Levi things to deploy (his rule, Dec 17)

Levi runs SQL and redeploys Edge Functions himself in the Supabase dashboard, usually from his phone. Every time:
- One page only: the "Suds Monkey deploy page" artifact, https://claude.ai/artifact/4aDZNipvCKHsLAKTAfDXPG
  (slug 1ceeb31b-df06-46cc-9ec8-60d837e5baa3). Republish that same artifact; never make a new one.
- Page layout, always: a one-line "what this is for", then Step 1 SQL (Copy button → SQL Editor → Run), then
  Step 2 the Edge Function by name (Copy button → replace all the code → Deploy). SQL first; leave out a step that isn't needed.
  Each step is a big card with a full-width salmon (#E78477) Copy button; Levi likes copying from the right-hand panel.
  Each card has a "Done" tick (greys it, kept in localStorage), and the last card's green "Deployed ✓ Tell Claude" button
  calls comments.sendToClaude ("Deployed: <the This time line>"), which wakes the session: read it with read_comments.
  Once sent, that button turns grey "Told Claude ✓" and stays so for that deploy (`st.told`, same localStorage as the ticks).
  The page declares capabilities {comments: {}}; keep that when republishing (publish_files keeps it).
- The chat message ends with the same block, set apart by a line above it and nothing else in it: "To deploy:" +
  the page link written out in full, "1. SQL: yes/no", "2. bright-endpoint (or the function's name): yes/no",
  "Tell me 'Deployed' when it's done." No how-to steps in chat: Levi knows how; they're on the page.
  Put the bare URL on its own line under the linked page name too: some views show the blue name without a working link.
- Never paste code in chat and never link .sql / .ts files (phones open them as downloads).

## Deferred work

`PARKED.md` is the master list of decided-but-not-built work (Stripe go-live,
the sudsmonkey.io move, the PWA, terms acceptance, referrals, smaller items).
Add to it when something gets parked; remove items as they ship.

`SEO-BACKLOG.md` holds audited SEO gaps (structured data, Open Graph, per-page
meta) parked until the design passes are done. Read it before touching `<head>`
on any page, or before re-adding the city-name list that used to sit above the
footer on `index.html`.

`STRIPE-INVOICING.md` documents Stripe invoicing: after Mark complete the pro sees "Good job, nice work!",
can add one-off add-ons (`job_extras`, `portal_add_extra`, `supabase/pro-invoice.sql`) and taps Send invoice
(`portal_send_invoice`; nothing is automatic any more), which calls the `send-invoice` Edge Function, which bills
`bookings.total` and saves the invoice on the booking; `stripe-webhook` sets `paid_at`
(admin shows Paid ✓). Both functions' code is in `supabase/functions/`. Admin's
Send/Resend go through the same function with the admin key; admin.html never
writes invoice columns (except Mark Paid's `paid_at` / `paid_method`, through `admin_mark_paid`). Read it before touching `sendInvoice()`,
`invoiceStateHtml()` or the invoice columns.

`SECURITY-NOTES.md` holds a security audit (client-side keys, admin sign-in,
open booking reads, and the Dec 17 review: once-only booking emails, the sweep secret, photo upload limits). Read it before changing admin sign-in or the Google Maps
API key.

`VENDOR-PORTAL.md` documents the Suds Monkey Network vendor portal
(`portal.html`, `respond.html`, the pick-three flow in `calendar.html`,
`supabase/vendor-portal.sql`): setup steps, where the business rules live,
and what's not built yet. Read it before touching bookings' `status` /
`pick_options`, `job_offers`, `contractors`, or the `portal_*` functions.

`FUNNEL.md` documents the in-house funnel tracking (`supabase/funnel.sql`,
the inline `smTrack` snippet before `</head>` on index, calculator, consult,
calendar, game and faq, and admin's Funnel tab; it also logs each visit's `source`). Read it before adding or renaming
a tracked step; event names are checked by the table.

`PRICING.md` documents editable pricing (`supabase/pricing.sql`, the
`DEFAULT_PRICING` / `applyPricing()` block in `calculator.html`, admin's
Pricing tab). Read it before changing any price or adding a new one: a price
key has to be added in three places.

Storm / historic inquiries: the calculator's "Send a Message" (`openContactForm` /
`submitLead`) saves to the `leads` table through `submit_lead` (`supabase/leads.sql`),
then calls the `bright-endpoint` function with `{ type: 'lead', lead_id }`, which
emails the customer and Levi once per lead. Admin's Leads tab reads and updates them
with the network admin key. Customer copy promises a reply "soon", never a set time.

Save My Price: the quote screen's "Save My Price" button (`saveQuote` / `submitSavedQuote` in calculator.html)
saves a `leads` row with `kind = 'saved'` through `submit_saved_quote` (`supabase/saved-quotes.sql`): details hold
the package and `link`, the same `calendarQuery()` string Book Now uses. bright-endpoint's `leadAlert` sends
`savedCustomerEmail` (price, good for 90 days, "Pick a time" button to calendar.html with `fn`/`em`/`ph` added,
which calendar.html prefills) and `savedCompanyEmail`. They show in admin's Leads tab as "saved a price".

`faq.html` is the FAQ page (What to Expect, How You Can Help, 27 questions in
five groups). Its wording comes from the "FAQ / What to Expect and How to Help"
Claude Doc; keep the `<details>` questions and the FAQPage JSON-LD in `<head>`
in sync when editing. Linked from the menu on every page and index's footer.
index.html carries a collapsible copy of it (`.home-faq`, between the HOME-FAQ
markers, just before the truck band and game): after editing faq.html, run
`python3 scripts/home-faq.py` to regenerate it (What to expect starts open).

`terms.html` is the service terms page (8 locked terms, Dec 2026). calendar.html's
residential booking needs the "I agree to the Suds Monkey terms" checkbox (`#termsAgree`,
gated in `updateBtn`; consults skip it). The terms open in a sheet over the page
(`openTerms`, reads `ol.terms` from terms.html); the box can't be ticked until
they've been opened, and the sheet's "I agree" ticks it and shows Time on site / Payment rows
(`syncJourneyRows`). bright-endpoint's `goodToKnowHtml()` (terms summary + links) and
`dayGuideHtml()` (how the day goes) go in the customer emails; the walkthrough is in the
terms only, never in emails. Terms acceptance isn't recorded on the booking yet.

`STORM-FLOW-NOTES.md` holds a parked, not-yet-reproduced report about the
storm-windows question in `calculator.html`'s residential wizard (jumping
straight to the Storm Package skips the sq-ft slider) — what's verified so
far and the open ambiguity in what's actually wrong. Read it before
touching `selectStormQ`, `selectHistoric`, or `enterStormMode`.

`crm.html` is the standalone CRM (a home tile grid: Customers, Invoices, and Quotes / Reports / Team as "Coming soon"
placeholders; a Schedule screen at `#schedule`, off the grid for now; laid out after Levi's old invoicing app), kept separate from
admin.html on purpose: new CRM features go there, not into admin. Same admin-key sign-in
(`suds_network_admin_key`). It reads `bookings` and `blocked_work` jobs, groups customers by
email, then phone, then name, and sends/resends invoices through `send-invoice` exactly like
admin (never writes invoice columns). Invoices: ALL / DUE / PAID totals, list grouped by job date;
DUE includes finished jobs not invoiced yet. Customers has All / Residential / Route / Commercial tabs (`custCat`): a customer
with any route visit is Route, else any commercial job (a company, a consult.html Site Visit / Phone Consultation, or a
manual job with job_type commercial) is Commercial, else Residential. A type Levi sets in the customer's Edit contact info (Type: Residential / Route /
Commercial with the current one picked, `custTypePick`; the card only shows it; saved only when changed) wins: saved by customer key in `customer_types` (`supabase/customer-types.sql`,
`admin_set_customer_type`; null = back to automatic). Tapping the initials or name on a customer's card opens Edit contact info (`editContact` / `saveContact`): name, company, phone,
email, address, type, saved to every bookings and blocked_work row with their customer key (route plans too) through admin_update; a new email
moves their Type to the new key. Businesses show by company only ("Zima Cleaning", `c.company`); the person is the card's Contact line (`c.person`). List rows show no money or job count, only a coral "$X owed" under the name. "Delete customer" (bottom of Edit contact info, `hideCustomer`) only hides them: `customer_types.hidden`
(`supabase/customer-hide.sql`, `admin_set_customer_hidden`; it also replaces `admin_set_customer_type`, so re-run it after customer-types.sql);
their jobs and invoices stay in Invoices and Income. "Hidden customers (N)" under the list shows them, with Bring back. Properties (`propsHtml`, commercial/route customers, or any with 2+ addresses):
saved service addresses in `customer_sites` (`supabase/customer-sites.sql`, by customer key; moved on an email change) plus any other
address from their jobs (`sitesOf`). "+ Add job" / "Add job here" (`addJob` / `saveJob`) inserts a blocked_work `kind: 'job'` row like
admin's manual job (contact info, company, property address, date, optional 8 AM / 1 PM, invoice line, price, notes; a past date = completed;
never sent to a pro). "Add new" is always the top row of the Customers list, on every tab (`addCustomer` / `saveNewCustomer`, Type starts on the tab you're on):
saves a `customer_contacts` row (`supabase/customer-contacts.sql`) that is its own customer until a job with the same customer key joins it
(`buildCustomers` merges them; Edit contact info updates the row too; its address shows under Properties).
customer-types.sql, expenses.sql, customer-sites.sql and customer-contacts.sql all redefine `_sm_admin_table`: keep the four lists the same. Each invoice shows Stripe's number with View and PDF links
(`invoice_number` / `invoice_pdf`, `supabase/invoice-number.sql`). Unpaid 14+ days after sending = Overdue (`OVERDUE_DAYS`).
Expenses tile (`#expenses`, `supabase/expenses.sql`): private `expenses` table (amount, `spent_on`, `category` from
`EXP_CATS`: travel, supplies, tools, vehicle, insurance, software, marketing, other; `fees` is kept for Stripe processing fees,
not built yet), reached with the admin key through admin_rows & co. (expenses.sql adds it to `_sm_admin_table`'s list) and
receipt photos shrunk to a JPEG in `expense_receipts` (`admin_expense_receipt_set` / `admin_expense_receipt`). Year view:
Income (jobs paid that year), Expenses, Kept, then one list: the Latest 3 expenses, then every category as a row in the same format (total, count; Other always last); tapping a category
opens its expenses under it (`expCat`).
Not linked from any public page; `noindex`. Tile icons are `icons/*.svg`, drawn by `scripts/icons.py`
(after the ChatGPT set Levi picked: 48px grid, thin #A6382E outline `W`, small coral/mint accents); edit the script and re-run it,
never the SVGs by hand. `icons/index.html` previews the whole set.

QR landing: `calculator.html?lp=door&utm_source=doorhanger` (the door hanger's QR, Dec 24) adds `.lp-trust` above the first
question: Google rating line, two short homeowner reviews (Eric, Leslie, from index's set), a "See all our Google reviews" link (`.lp-all`, a Google search for "Suds Monkey Window Cleaning reviews", which opens straight on the business panel; the bare g.page profile link made people search again), three chips and a "Start my price" button
(`advanceTo('calibrateStep1')`). Any `?lp=` value shows it; the plain calculator never does. With `body.lp` nothing scrolls by itself: `advanceTo` only moves the page when its third argument (`tapped`) is true (Start my price, Next →), and picking a package does not scroll to the summary. Keep its rating / review count in step
with index's JSON-LD.

AI assistants: `llms.txt` (a plain-text guide: packages, the quote questions, how to book) and
`api/quote.js`, a Vercel function at `https://sudsmonkey.io/api/quote?sqft=…&stories=…&screens=…&french=…&storm_windows=…&historic=…`
that returns each package's price, member price and a `book_url` (calendar.html with pkg, price, wizard,
`utm_source=ai`), or the missing questions. Its price math is a copy of calculator.html's (see PRICING.md);
storm/historic homes get the Storm estimate and the message route. Keep llms.txt's wording in step with the site.
`api/availability.js` lists open residential slots with calendar.html's rules (LEAD_DAYS, 25 days, `slotsFor`,
`confirmDeadline`; keep in step). api/quote takes `times=` plus customer details and adds them to `book_url`
as `t1`-`t3`, `fn`, `ln`, `em`, `ph`, `ad`, `nt`; calendar.html fills those in (`applyUrlPicks` skips times no
longer open). The customer still ticks the terms and taps Book: no booking is ever made by the API itself.

Please-confirm emails: residential bookings made 5+ days before the job (`CONFIRM_MIN_LEAD_DAYS`) get a
"Still good for [day]?" email 2 business days before it (`CONFIRM_BUSINESS_DAYS_BEFORE`; a Monday job's goes out
Thursday), from 9 AM Chicago; no tap by the day before gets one reminder that day. pg_cron posts
`{ type: 'confirm_sweep' }` hourly (`supabase/confirm-booking.sql`) to bright-endpoint's `confirmSweep()`, which stamps
`confirm_sent_at` / `confirm_reminded_at` before sending. The salmon (#E78477) "Yes, I'm still good" button opens
`confirm.html?t=<confirm_token>`, which calls `confirm_booking()`: sets `confirmed_at` and emails Levi (`confirmedAlert`).
admin's booking card shows it (`confirmStateHtml`). Moving a booking's date or time clears them (trigger) so it asks again.
Skips pending / no_pro, tentative, completed and commercial bookings.

After-the-job emails: the same hourly sweep runs `afterJobSweep()` in bright-endpoint
(`supabase/after-job-emails.sql`). Completed residential jobs get the thank-you (`thanksEmail`: review button,
share link `/?ref=1`, their package's member price good for `MEMBER_MONTHS` = 13) from 9 AM the morning after the
job, only for jobs from the last 3 days; 90 days after the job they get the quarterly check-in (`checkinEmail`: all three
packages at their member price, each booking to calendar.html prefilled) unless the same email has a later booking or
is in `email_optouts` (the "No more check-in emails" link, `unsubscribe.html` → `stop_checkins()`). Prices come from the
booking's quote answers via `homePrices()`, a third copy of the calculator's math (see PRICING.md). Stamped in
`thanks_sent_at` / `checkin_sent_at`. Look: no header, mint cards, salmon #E78477 buttons.

Route work: commercial jobs done monthly or more often (every two months or less often is not route work, for now).
admin's "What's the time for?" form asks "Is this route work?" after Commercial; Yes asks Once / Twice a month and each
visit's service (Outside only / In and out) and price, with no date, time or pro. Saved as a blocked_work row with
kind `route_plan` (`supabase/route-work.sql`); opening admin's Route tab runs `admin_route_fill`, which makes that month's
visit rows (kind `route`, `route_month` = the 1st, one per visit). Once a month can also be Alternate (`route_service`
'alternate': in and out, then outside only the next month, prices `amount` / `route_amount2`, counted from `route_month`).
Cards have no day or time and go gray when done. Each card has Start / Stop (`routeStart`, stamps `job_started_at` /
`job_finished_at` on the visit; the done card shows time on site) or "Mark complete without timer", and until invoiced a "Switch to In and out / Outside only" link (`routeSwitch`:
⇄ then This visit only / From now on (`routeSwitchDo`); price prompt defaults to the plan's price for that service,
invoice line keeps its " · " extra; From now on updates the plan too, and on an Alternate plan flips its order:
`route_service` 'alternate' ↔ 'alternate_out'). Stop
then asks Send invoice / Paid on site / Not now: the manual-job invoice (`send-invoice` work_id) and
`admin_mark_paid` ('On site'), never automatic. Route rows stay out of Bookings and Block Slots' list (kind=eq.job);
crm.html reads kind=in.(job,route) and shows a route visit once it's done ("Route · " on its line).
Route customers get no thank-you email (Stripe's invoice and receipt cover it), but every 3 months after joining
(`ROUTE_REVIEW_EVERY`) the first route invoice sent that month triggers `routeReviewEmail` (`supabase/route-reviews.sql`:
`_sm_route_invoice_sent` → bright-endpoint `routeReview`, claimed in the plan's `route_review_month`), until Levi taps
"Mark review left" on the Route tab (`route_review_left`). Notes from the planning talk: the "Route work" Claude Doc.

Home screen icons: index, admin, portal, crm and game each have their own `apple-touch-icon`
(`app-icons/<name>-180.png`, plus a `-512` copy) and `apple-mobile-web-app-title`, right after `<title>`.
Home is the white monkey face on coral; the others are one symbol on a brand colour (admin gear, portal
squeegee, CRM scoreboard bars, game controller). Drawn by `scripts/app-icons.py`. iPhone keeps the old
icon until the page is removed and added to the home screen again. Browser-tab icon (favicon) on every page: the
monkey face and bubbles (no wordmark), coral on clear (`favicon.ico` + `app-icons/favicon-32/192.png`), drawn by the same script.

Pro portal app: `portal.webmanifest` + `portal-sw.js` make portal.html installable, and its
"Turn on job alerts" card saves a push address (`supabase/push.sql`) that bright-endpoint pushes to
with each offer / won email (`pushToPro`, VAPID secrets). See VENDOR-PORTAL.md, "The portal as an app".

Phone boxes: every `<input type="tel">` on admin, calculator, calendar, consult and portal is
formatted as (405) 555-1234 by the same inline snippet just before `</body>` (`smFormatPhone`; a
leading +1/1 is dropped). Use `type="tel"` for any new phone field and it's covered. calendar and
consult won't book without all 10 digits.

Grim & Sudsy videos (Levi's story series, a bleak quote plus a cheerful window tagline): `scripts/grim/grim.py '{"quote","author","tagline","emoji"}' out.mp4`
makes one ("SUDS MONKEY / Window Cleaning / When service evolves" over the glass, Suds Monkey slanted like the logo; "Grim & Sudsy" in script on the glass; the game's squeegee already moving and finishing on the left, the quote on the glass, the tagline smaller and grey under it).
"Generate video, number N, X" means: read quote N's tagline X from the quote bank on the "Suds Monkey videos" artifact
(slug aa6d5388-8ebc-453a-8b82-ef5be6fc87da, db docs `taglines/q<N>`, fields a, b, c...), render it, add it to that page. The page's "Make video" button under a tagline sends the same ask as an artifact comment
("Make video: #N X. Quote: ... Tagline: ..."): read it with read_comments, make only that one, upload it, add it to Finished videos, and set `videos/q<N>` field <letter> to its file name and <letter>_t to the exact tagline text from the box
and <letter>_at to the time it was made (the page's swipe reel is shuffled, but videos from the last day come first, newest first)
(that lights up its Play). The tagline list is the source of truth: if a box no longer matches its video's <letter>_t, Play goes grey; delete that video. Resolve the thread; don't tell Levi in chat or in the thread (he watches them in the page's reel).

Versions: production versions are v1.0, v1.1, v2.0…: a git tag plus `versions/v<n>/` phone screenshots and a row in
`versions/README.md`. Levi says when to cut the next one.

## Architecture

Four standalone HTML files — all CSS and JS are inlined. No framework, no bundler, no shared modules.

| File | Purpose |
|------|---------|
| `index.html` | Suds Calculator — instant quote tool for residential packages |
| `calendar.html` | Booking calendar — date/time selection and Supabase booking submission |
| `admin.html` | Admin dashboard — password-gated; block/unblock slots, view bookings |
| `game.html` | "Squeege Master 3000" — browser mini-game used as a marketing engagement hook |

### Data flow

`index.html` → `calendar.html` via URL query params:
- `?pkg=NAME&price=TOTAL&addons=ADDON:PRICE,...&wizard=...&shared=yes`

`calendar.html` reads those params to populate the summary card and Supabase booking record.
The `wizard` string ("Sq ft: 2400 | Stories: 2 | ...") is saved as `bookings.wizard_answers`
(`supabase/wizard-answers.sql`; consult.html saves its own answers the same way) and shown as
"Quote answers" on admin's booking card, the pro portal's upcoming-job card (not the offer
card: pros see them once they've accepted), Levi's new-booking email and the pro's won-job email. If the
column is missing, the pages put the answers in `notes` instead.

### Supabase (sole backend)

- **URL:** `https://ykjkcegpwiqhpfcgkwro.supabase.co`
- **Key:** `sb_publishable_wVwjixnqqbFjjJqH7f9nhA_qHGpE4md` (publishable, safe to commit)
- All API calls are direct REST (`fetch` to `/rest/v1/...`) — no Supabase JS SDK

**Tables:**

`bookings` — customer booking records
- Key columns: `date_iso` (YYYY-MM-DD), `time` (matches SLOTS values), `first_name`, `last_name`, `email`, `phone`, `package`, `total`, `date` (human-readable display), `add_ons`, `notes`, `monkey_bonus`

`blocked_slots` — admin-created blocks
- Key columns: `id`, `date` (YYYY-MM-DD), `time`, `created_at`

**RLS:** locked by `supabase/lock-bookings.sql` (see SECURITY-NOTES.md): anon can insert a booking and read only `date_iso`/`time`/`status` of bookings and `date`/`time` of blocked_slots; admin.html and crm.html reach these tables through the admin-key-checked `admin_rows`/`admin_insert`/`admin_update`/`admin_delete` via the `smAdminRest` shim.

### Availability logic

`SLOTS = ['8:00 AM', '1:00 PM']` — defined as a constant in both `calendar.html` and `admin.html`. Saturdays are 8 AM only and Sundays are closed: `slotsFor(dateStr)` in calendar.html and admin.html, mirrored in calculator.html's availability pill, portal.html's suggest-times picker and `portal_decline` (`supabase/saturday-slots.sql`). A date is "full" when taken slot count ≥ `slotsFor(date).length`. Commercial consults stay weekdays only.

Both `bookings.date_iso` and `blocked_slots.date` are queried and merged to determine availability.

Residential booking starts `LEAD_DAYS = 2` days out (calendar.html's pick list; admin can still book from tomorrow), and a slot also has to start after the pros' 2-business-hour confirm deadline (`confirmDeadline` / `slotTooSoon`). calculator.html's "next available" pill on the package cards uses the same two rules (its own copies, keep them in sync). The `slotHour()` helper in `index.html`'s availability IIFE converts slot strings to 24h integers; today's slots require 1-hour notice (current hour + 1 > slot hour → hidden).

### Calendar rendering pattern

`renderCalendar()` is async (fetches month availability upfront). **Do not call `renderCalendar()` un-awaited from within `selectDate()`** — this causes a race condition where the async month fetch competes with `fetchTakenSlots()` and can leave the time grid in a stale state. Instead, toggle the `.selected` class directly using `data-date` attributes on calendar day elements.

### Admin auth

admin.html signs in with the network admin key (`network_settings.admin_key`), checked
by `admin_check` (`supabase/stripe.sql`, falls back to `admin_pros`) and kept in
`localStorage 'suds_network_admin_key'`. It also sets `suds_admin='1'`, which the public
pages read only to skip funnel tracking.

## Homepage photo loading (index.html)

Only the first hero photo loads up front (preloaded in `<head>`). Hero photos 2-4 and the truck band wait for the load
event (`html.wait-photos`), and the slideshow only fades to a photo that has arrived. Under 900px the hero and truck use
phone-size copies, `web/img-hero-m.webp` (1000px) and `web/img-truck-m.webp` (1200px): replacing either photo means
replacing both sizes. The header logo is `web/logo-header.png`, a small copy of `logo.png`.
The page doesn't load Google's font stylesheet: its Latin `@font-face` rules are copied into index's `<style>` (same
font files as the other pages), and the stylesheet is only added if a font file fails. Adding a font or weight to
index means adding its rule there.

## Critical constraint

**DO NOT TOUCH the slider card in `index.html`** — not height, padding, margins, content, or structure. This is the sq-ft range input + story buttons section (`.input-card`, `#sqftSlider`, `.slider-section`). It is fragile and must not be modified.

## Design tokens

Consistent across all files (defined as CSS custom properties):
```
--orange: #F56E64      (primary CTA, coral)
--dark:   #A6382E      (headings, deep coral)
--mint:   #9ED9C0      (Silverback accent, availability dots)
--cream:  #FDF9F5      (page background)
--mid:    #7C7268      (secondary text)
--radius: 20px
```

Fonts: Anton (display), Nunito 700/800/900 (UI labels, prices), DM Sans 400/500/600 (body), Barlow Condensed Italic 800 (decorative). All loaded from Google Fonts CDN.

## Package structure (index.html)

Four packages in order: Lemur, Gorilla, Silverback Supreme, Silverback Storm.
- Lemur/Gorilla/Silverback → `selectPkg()` → `goToCalendar()` → `calendar.html`
- Storm → contact-only (phone/email), no online booking
- Prices are calculated dynamically from `sqft` slider + add-on checkboxes via `updatePrices()`
- Buttons and prices are blurred/hidden until `body.calibrated` class is applied (user has set sq-ft)
- `?ref=1` URL param activates a $25 referral discount ("Monkey Bonus")

## Availability pills (index.html)

An IIFE at the bottom of the script fetches the next 45 weekdays from Supabase and finds the first open slot. It sets `.avail-pill.open` (mint) on every package's pill, Silverback included (the `.coral` variant is no longer used). Pills are hidden on network error.
