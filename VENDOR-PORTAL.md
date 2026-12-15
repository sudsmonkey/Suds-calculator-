# Vendor portal (Suds Monkey Network)

Built from the "Vendor Portal Notes" doc. A customer picks three times; pros
are offered the job one at a time in the rank order you set, with room for a
small back-and-forth on times (see "The offer chain" below). Payouts and
Stripe come later.

## What's in the repo

| File | What it does |
|------|--------------|
| `supabase/vendor-portal.sql` | Creates `contractors`, `job_offers` and `network_settings` (the admin key), adds new columns to `bookings`, the offer engine (ranked chain, holds, counter times), the `portal_*`, `customer_*` and `admin_*` functions, the `job-photos` and `contractor-docs` buckets, and a once-a-minute background check plus alert emails (pg_cron + pg_net). Safe to run more than once. |
| `calendar.html` | Residential bookings use a scrolling list of days with 8 AM / 1 PM buttons, a pinned "preferred + two backups" header, the same price on every day, and a "Got it! We're confirming your time" screen. Consult links still use the month grid. |
| `admin.html` → **Pros** tab | Invite a pro (name, phone, email, pay rate) to get their link, with buttons to copy, text or email it. Review each pro's profile, insurance, W-9, workers' comp and signed terms, then Approve or Send back. Pause or reactivate pros, change a pro's pay rate, and set the order pros are asked in (↑ ↓; new approvals go last). The tab shows a badge when someone needs review. |
| `portal.html` | The pro's phone page. Until a pro is approved it shows onboarding: business info, service area, insurance upload, W-9 upload, workers' comp (certificate, or signed exemption if they have no employees), and the network terms with a checkbox and typed-name signature, then "We're reviewing your info". After approval: Jobs tab: New offers (payout, countdown, address with a map link, the customer's times; Accept, Hold an alternate, or "None of these work" to suggest up to 2 of their own times), Waiting to hear (holds, and counter times the customer is choosing between), and Upcoming jobs (customer name and phone; Start job starts a running timer (`job_offers.started_at`, `portal_start_job`), then Mark complete stops it; after photos are optional, `supabase/photos-optional.sql` is the patch for that). Payouts tab: amounts on the 3-day hold and amounts released, with each job's time on the job. Both times are copied onto the booking (`bookings.job_started_at` / `job_finished_at`), and admin's booking cards show "In progress" or the time on the job next to the email estimate. `supabase/job-timer.sql` is the stand-alone patch for databases set up before the timer. |
| `respond.html` | The customer's page from the "please pick one" email (`?t=` a long random token): the pro's suggested times with prices, Book, or "Neither works". |
| `supabase/functions/bright-endpoint/index.ts` | Alert emails the database sends: new offer to a pro (with portal link), "you got the job" to a pro, the customer's counter times (link to `respond.html`), and "no pro" to you. Each is sent once. New bookings get a "Got it! We're confirming your time" email. After a pro accepts, `portal.html` triggers a one-time "Your Suds Monkey pro is set for Tuesday 8 AM" email (set `SHOW_PRO_NAME` to name the pro), and you get a copy saying which pro took it. |

## Setup (needs a laptop or the Supabase dashboard)

1. **Run the SQL.** Supabase dashboard → SQL Editor → New query → paste all of
   `supabase/vendor-portal.sql` → Run.
2. **Get your admin key.** In the SQL Editor, run
   `select admin_key from network_settings;`. Open `admin.html` → Pros and paste
   it once. Keep it private: anyone with it can add and approve pros.
3. **Review the terms.** The network terms pros sign are a draft written for
   this build (`termsHtml()` in `portal.html`). Have them checked, ideally by a
   lawyer, before inviting anyone. If the wording changes after pros have
   signed, change `TERMS_VERSION` in `portal.html` and `_sm_terms_version()` in
   the SQL together.
4. **Invite your first pro** from admin → Pros, and text them the link. They
   finish onboarding on their phone, then you approve them.
5. **Redeploy the email function** so customers get the "confirming your time" and
   "your pro is set" emails instead of "You're booked!", and pros get offer
   alerts: Supabase → Edge Functions → `bright-endpoint` → paste the new
   `index.ts` → Deploy.
6. **Check the background extensions.** Running the SQL tries to turn on
   `pg_cron` (moves bookings along every minute) and `pg_net` (lets the
   database send alert emails). If the SQL output says either isn't enabled,
   turn it on in Supabase → Database → Extensions and run the SQL again.
   Without them, nothing moves until someone opens the portal, and pros get no
   email when it's their turn.
7. **Quote answers on job cards.** Run `supabase/wizard-answers.sql` (after
   this file). It adds `bookings.wizard_answers` and replaces `portal_jobs` so
   the portal's upcoming-job card shows the customer's quote answers (only once
   the pro has accepted; offer cards don't show them). If
   you re-run `vendor-portal.sql` later, its `portal_jobs` already includes them.

Until step 1 is done, `calendar.html` still saves bookings. The new columns
don't exist yet, so it leaves them out and writes the two backup times into the
booking's notes.

## Rules in the code (change in one place)

| Rule | Where |
|------|-------|
| 2-hour confirm window for the pros, starting when the customer books | `_sm_offer_window()` in the SQL, `CONFIRM_MINS` in `calendar.html` |
| The top pro's share of those 2 hours (the rest goes to the next pros) | `_sm_lead_window()` in the SQL (1 hour) |
| Customer's time to pick a counter time | `_sm_counter_window()` in the SQL (2 hours, same clock) |
| Platform hours 8 AM to 7 PM Oklahoma time, Monday to Friday (the window only counts down inside them) | `_sm_hours_open()` / `_sm_hours_close()` / `_sm_tz()` in the SQL, `PLATFORM_OPEN` / `PLATFORM_CLOSE` in `calendar.html`. Keep the two in sync. |
| 3-day payout hold | `_sm_payout_hold()` in the SQL |
| Pro's share of the job price | `contractors.payout_rate`, one per pro. Set it when you invite them; change it from admin → Pros. New pros default to 70%. |
| Terms version pros sign | `TERMS_VERSION` in `portal.html` and `_sm_terms_version()` in the SQL |

## The offer chain

Pros are asked one at a time, in the order set in admin → Pros, inside one
shared 2 hours (8 AM–7 PM weekdays):

1. **Pro #1** gets about the first hour and sees all three customer times.
   - Takes the preferred time → booked.
   - Can only do an alternate → **holds** it. The next pro is offered only the
     preferred time (alternates show as "Held"). If nobody takes it, #1 gets
     the alternate automatically and an email.
   - Can't do any → may suggest up to 2 of their own times. The next pros can
     then take any of the customer's three times.
2. **Pros #2, #3, …** get the rest of the 2 hours, one after another (the next
   one is asked as soon as the previous passes). Only #1 can suggest times.
3. **Nobody took a customer time:** #1's held alternate wins; otherwise the
   customer is emailed #1's suggested times and has 2 hours (same clock) to
   pick one on `respond.html`, at the normal price.
   Suggested times must start after the customer's deadline.
4. **Still nothing** (no hold, no suggestions, customer said neither or ran out
   of time) → `no_pro`, and you get an email to follow up.

If #1 is the only approved pro, they can take any of the three times directly.

## How it behaves

- Customer-facing copy stays neutral about who does the job, per "Network
  language" in the Vendor Portal Notes doc: say "your Suds Monkey pro", never
  "our crew", "I", "independent contractor" or "marketplace". Pro-facing
  pages (`portal.html`, its terms) can be direct.

- The booking's `date_iso` / `time` / `total` start as the customer's preferred
  pick. If the pro accepts a backup time, they switch to that pick. This keeps
  availability checks and `admin.html` working unchanged.
- Only the preferred time blocks availability until a pro accepts. With one
  pro, a backup time can be taken by someone else in the meantime; accepting it
  then fails with "That time was just taken".
- Each offer's deadline (`job_offers.expires_at`) is set when the customer
  books: 2 hours, counting only 8 AM to 7 PM on weekdays. For example, a 3 PM
  booking is due at 5 PM, a 6:30 PM booking at 9:30 AM, and an 11 PM booking at
  10 AM. A Friday 6:30 PM booking is due Monday 9:30 AM, and any weekend booking
  is due Monday 10 AM. The
  customer's screen and email give the exact time. Overnight, the portal shows
  "Answer by 9:30 AM" instead of a long countdown.
- Booking `status`: `pending` (pros' turn) → `accepted`, or `countered`
  (customer choosing) → `accepted` / `no_pro`. `admin.html` doesn't show the
  status yet; the "no pro" email tells you.
- No same-day jobs: the list starts tomorrow. Every day is the same price
  (Rush and Save pricing were dropped in Dec 2026; `supabase/no-rush-save.sql`
  updates a database set up before then). A slot is hidden if the pro's deadline would land after it starts, so after
  5 PM tomorrow's 8 AM disappears and tomorrow's 1 PM stays. After 5 PM on
  Friday, and all weekend, Monday's 8 AM disappears.
- A pro's pay rate is shown in the terms they sign. If you change it later,
  open offers use the new rate, jobs they've already accepted keep their
  payout, and you should tell them about the change.
- Pros see the customer's phone and last name only after they accept.
- Pro statuses: `invited` (link sent) → `submitted` (waiting for you) →
  `approved` (gets offers) ⇄ `paused`. "Send back" returns a submitted pro to
  `invited` so they can fix something. Only approved pros get offers or see
  jobs. Pros who aren't approved can be removed; approved pros can only be paused.
- Insurance certificates, W-9s and workers' comp documents go to the private `contractor-docs` bucket,
  in a folder named after the pro's id. Nothing on the website can read them.
  View them in Supabase → Storage → contractor-docs. Uploads are only accepted
  into the folder of a pro who is still onboarding.
- The admin actions (`admin_*`) check the admin key, the same key admin.html signs in with.

## Not built yet

- A **New code** button in admin → Pros that replaces a pro's portal code and
  kills the old link (today you can only pause them).
- A small "Pro login" link to `portal.html` in the site menu or footer.
- Text messages. Pros and customers get email only for now; a pro who
  doesn't check email may miss their turn.
- Showing `status` / `no_pro` and the after photos in `admin.html`.
- Editing a pro's details from `admin.html`, and an insurance expiry date or
  reminder.
- Which Oklahoma workers' comp exemption form to accept: check with your
  insurance agent. The portal takes any signed exemption as a file.
- Viewing a pro's insurance, W-9 or workers' comp from `admin.html`. Use the Supabase dashboard.
- Stripe payouts and complaint handling before pay is released.
- Multi-pro availability (a slot is still "taken" by one booking site-wide).
- Security note: anyone with the site key can upload to `job-photos` (they can't
  read or list it). Tighten this before the network grows.

## Price edits and pro pay

A pro's pay is set when they accept: (price − rush) × their rate + 90% of the
rush fee. Changing the price on an admin booking card goes through
`admin_set_total` (`supabase/pro-pay.sql`), which saves the new price (the
customer's invoice bills it) and works the pro's pay out again the same way.
A price changed before a pro accepts also stays: `_sm_assign` keeps a
`price_adjusted` total instead of the picked time's price and pays the pro
from it. An invoice already sent keeps its old amount (admin warns before
saving). Pros can't change prices; they call Levi, who edits it in admin.

**Screen charge button.** When the customer answered "I'm not sure" about
screens (wizard answer `Screens: Yes — mixed`), the quote includes the screen
removal charge. The pro's upcoming-job card shows "Screens came off outside?
Remove charge"; after an "Are you sure?" it calls
`portal_remove_screen_charge` (`supabase/pro-pay.sql`), which takes today's
`screen_removal` price off the total, recalculates the pro's pay and adds
"Screen charge: removed" to the quote answers. Only once, before Mark
complete, and not once an invoice has gone out.


## Manual jobs and Send to a pro

Admin's Block Slots tab → "What's the time for?" → Job takes the customer's
name, phone, email, address, Residential/Commercial, an **invoice line item**
(`invoice_desc`, what the customer's Stripe invoice lists, like "Lemur" on a
website booking), private **notes for the pro** (`notes`), date, time and
price (`supabase/manual-jobs.sql` adds the columns to `blocked_work`). The
manual card on Bookings shows them with tap-to-call, text, email and map
links, plus Send Invoice: `send-invoice` with `{ work_id, key }` bills
`blocked_work.amount` and saves the invoice columns on that row;
`stripe-webhook` marks either table paid.

"Send to a pro" picks an approved pro and a set **Pro's pay** (a dollar
amount, not their percentage). Instead of a `blocked_work` row it calls
`admin_send_job`, which makes a real `bookings` row (package "Residential
window cleaning" / "Commercial window cleaning", one pick option,
`price_adjusted`, `pro_payout`, `notes`, `invoice_desc`) and offers it to that
pro only, then opens it as `pending`. It's a normal job from there: offer
email, accept in the portal, customer emails if there's an email, Stripe
invoice for the price on Mark complete. If the pro passes or runs out of
time, it goes down the pro list like any booking, then "no pro".
`bookings.pro_payout` wins in `_sm_assign`, `_sm_set_total` (a price change
keeps the set pay) and the portal's offer card. Multi-day jobs can't be sent.

## The portal as an app, and job alerts

- **App:** `portal.webmanifest` + `portal-sw.js` (service worker, scope
  `portal*`). Added to the home screen, the portal opens full screen with the
  mint squeegee icon (`app-icons/portal-*`, plus `portal-maskable-512.png` for
  Android, drawn by `scripts/app-icons.py`). The worker is network-first and
  keeps the last good page only so the app opens with no signal; it never
  touches Supabase. In a phone browser a tip card shows how to add it
  (iPhone: Share, Add to Home Screen; Android: a button). Hiding it is
  remembered (`suds_portal_install_hidden`). On iPhone the home-screen app has
  its own storage, so the pro enters their code once more inside it.
- **Job alerts (push):** the "Turn on job alerts" card (`setupAlerts`) asks
  the phone for permission and a push address and saves it with
  `portal_push_save` (`supabase/push.sql`, table `pro_push_subs`, up to 5 per
  pro; service role only). bright-endpoint's `networkAlert` sends a push with
  the `offer` and `won` emails (`pushToPro`: plain Web Crypto, VAPID + aes128gcm,
  no library) and deletes addresses the push service says are gone. The
  alert text: "New job offer · Package · City · You earn $X · Answer by …"
  and "You got the job · Package · Day time". Tapping it opens the portal; an
  open portal refreshes its job list. iPhone needs iOS 16.4+ and the portal on
  the home screen; Android works in Chrome too.
- **Keys:** VAPID pair. The public key is `VAPID_PUBLIC_KEY` in portal.html;
  both halves are bright-endpoint secrets `VAPID_PUBLIC_KEY` /
  `VAPID_PRIVATE_KEY`. Without the secrets no push is sent and email works as
  before. Changing the pair means every pro turns alerts on again.
