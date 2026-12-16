# Pricing

Every price in the residential calculator (`calculator.html`) can be changed
from `admin.html` → **Pricing**, with no code change.

## Setup (once)

1. Run `supabase/pricing.sql` in Supabase → SQL Editor. It needs
   `supabase/vendor-portal.sql` to have been run first (it checks the network
   admin key from `network_settings`).
2. In admin, the network admin key must be saved on the device (Pros tab).

Until step 1 is done the calculator keeps using its built-in prices, and the
Pricing tab says to run the SQL.

## How it works

- `site_pricing` holds one row with a `prices` JSON object. Anyone can read it;
  only `admin_set_pricing(p_key, p_prices)` can write it, and only with the
  network admin key. It rejects unknown keys, negatives, non-numbers, a member
  discount over 100% and per-sq-ft rates over $10.
- `calculator.html` starts from `DEFAULT_PRICING`, then `loadPricing()` fetches
  the saved row and `applyPricing()` lays it on top and reprices. If the fetch
  fails, the defaults stay.
- `admin.html` shows every price (saved value, or the default when nothing is
  saved), highlights changed fields, confirms the list of changes, and saves
  all of them.
- Bookings already made keep the price in their row; changing prices never
  touches existing bookings.

## The prices

| Key | What it is | Default |
| --- | --- | --- |
| `rate_lemur`, `rate_gorilla`, `rate_silver` | Package price per sq ft | 0.08, 0.11, 0.13 |
| `story_1_5`, `story_2`, `story_3` | Height charge (1.5 only when they want the upstairs windows) | 25, 25, 50 |
| `bonus_room_sqft` | Sq ft taken off for 1.5 stories when the upstairs is skipped. Never shown on the site. | 175 |
| `french_some` | French panes: some in front | 25 |
| `french_most_lemur`, `_gorilla`, `_silver` | Mostly French panes, per package | 75, 100, 100 |
| `screen_removal` | Screens removed from inside, or not sure | 50 |
| `addon_screens`, `addon_tracks`, `addon_mirror` | Screen brushing, deep clean tracks, per mirror | 50, 50, 10 | (not offered since Dec 16, 2026: the add-on boxes were removed from the Lemur, Gorilla and Silverback cards; the keys stay so they can come back)
| `storm_floor1`, `storm_floor2` | Storm windows, per window | 90, 135 |
| `member_discount_pct` | Member price, % off | 20 |
| `referral_off` | `?ref=` link discount, $ off | 10 |

## Adding a new price

Add the key in three places, or the save is rejected or ignored:
`_sm_pricing_keys()` in `supabase/pricing.sql` (then re-run it),
`DEFAULT_PRICING` + `applyPricing()` in `calculator.html`, and
`PRICE_DEFAULTS` + `PRICE_FORM` in `admin.html`.

`api/quote.js` (the price API for AI assistants, sudsmonkey.io/api/quote) has
its own copy of `DEFAULT_PRICING` and of the price math in `updatePrices()` /
`roundToNine()`. It reads the same `site_pricing` row, so a changed price needs
no code change; a new key, or a change to how a price is worked out, goes in
`api/quote.js` too, or AI quotes stop matching the calculator.

## Not covered

- The commercial consult flow (`consult.html`) has no prices.
- Prices are calculated in the browser and passed to `calendar.html` in the
  URL, as before; this doesn't change that.

bright-endpoint (`supabase/functions/bright-endpoint/index.ts`, `DEFAULT_PRICES` / `homePrices()`) has a third copy,
for the after-the-job emails' member prices. It reads `site_pricing` too, so edited prices carry over; a new price key
or a change to the math has to go there as well.
