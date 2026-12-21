// Price API for AI assistants and other software: GET /api/quote?sqft=2400&stories=2&screens=outside&french=none
// Runs on Vercel (sudsmonkey.io/api/quote). Returns the same prices the
// residential calculator shows, plus a booking link per package. The customer
// still picks the time and agrees to the terms on calendar.html.
//
// The math is a copy of calculator.html's updatePrices() / roundToNine() /
// calendarQuery(): change one, change the other (PRICING.md). Prices come
// from the site_pricing row admin's Pricing tab saves, over the same defaults.

const SUPABASE = 'https://ykjkcegpwiqhpfcgkwro.supabase.co';
const KEY = 'sb_publishable_wVwjixnqqbFjjJqH7f9nhA_qHGpE4md';
const SITE = 'https://sudsmonkey.io';
const PHONE = '(405) 882-2277';

const DEFAULT_PRICING = {
  rate_lemur: 0.08, rate_gorilla: 0.11, rate_silver: 0.13,
  story_1_5: 25, story_2: 25, story_3: 50,
  bonus_room_sqft: 175,
  french_some: 25,
  french_most_lemur: 75, french_most_gorilla: 100, french_most_silver: 100,
  screen_removal: 50,
  addon_screens: 50, addon_tracks: 50, addon_mirror: 10,
  storm_floor1: 90, storm_floor2: 135,
  member_discount_pct: 20,
  referral_off: 10
};

const PACKAGES = [
  { key: 'lemur', name: 'Light Lemur', includes: 'Exterior glass only, light track detail, streak-free finish.' },
  { key: 'gorilla', name: 'Gorilla Grande', includes: 'Interior and exterior glass, light hard water removal, overspray removal, light track detail, streak-free finish.' },
  { key: 'silver', name: 'Silverback Supreme', includes: 'Interior and exterior glass, deep clean tracks, light hard water removal, overspray removal, screen brushing.' }
];

// The questions, worded as the calculator asks them, for an assistant to put to the customer.
const QUESTIONS = {
  sqft: 'About how many square feet is the home? (500 to 6,000)',
  stories: 'How many stories is the home? (1, 1.5, 2, or 3 for 3+). 1.5 means a bonus room or attic with windows.',
  bonus_upstairs: 'For 1.5 stories: do you want the bonus room or attic windows cleaned? (yes or no)',
  screens: 'Do the windows have screens, and do they come out from inside or outside? (none, inside, outside, unsure)',
  french: 'Any French pane windows (small panes divided by grids)? (none, some = some in the front and none in the back, most = more than 75% of the windows)',
  storm_windows: 'Does the home have storm windows (a second window over the original)? (yes or no)',
  historic: 'Is the home in a historic neighborhood? (yes or no)',
  last_cleaned: 'Optional: how often are the windows cleaned? (while = it has been a while, yearly = once a year or more)',
  unusual: 'Optional: any clerestory windows, glass railings, skylights, curtain walls or sun rooms? (comma list: clerestory, glass-railing, skylights, curtain-wall, sun-room)'
};

function roundToNine(n, skipZeroTens) {
  const r = Math.round(n);
  const ones = r % 10;
  let p = ones <= 5 ? r - ones - 1 : r + (9 - ones);
  if (!skipZeroTens && Math.floor(p / 10) % 10 === 0) p -= 10;
  return p - 1; // prices end in 8 (Dec 20, 2026)
}

async function loadPricing() {
  const P = Object.assign({}, DEFAULT_PRICING);
  let source = 'defaults';
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 3000);
    const r = await fetch(SUPABASE + '/rest/v1/site_pricing?id=eq.1&select=prices', {
      headers: { apikey: KEY, Authorization: 'Bearer ' + KEY }, signal: ctl.signal
    });
    clearTimeout(t);
    const rows = r.ok ? await r.json() : null;
    const over = rows && rows[0] && rows[0].prices;
    if (over) {
      Object.keys(over).forEach(k => {
        const v = Number(over[k]);
        if (k in P && isFinite(v) && v >= 0) P[k] = v;
      });
      source = 'site';
    }
  } catch (e) { /* keep the defaults, as the calculator does */ }
  return { P, source };
}

const pick = (v, allowed) => {
  const s = String(v == null ? '' : v).trim().toLowerCase();
  return allowed.includes(s) ? s : null;
};
const yesNo = v => {
  const s = String(v == null ? '' : v).trim().toLowerCase();
  if (['yes', 'y', 'true', '1'].includes(s)) return true;
  if (['no', 'n', 'false', '0'].includes(s)) return false;
  return null;
};

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body, null, 2));
}

module.exports = async function handler(req, res) {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  if (req.method !== 'GET') return send(res, 405, { error: 'Use GET with query parameters.', docs: SITE + '/llms.txt' });

  const q = new URL(req.url, SITE).searchParams;
  const sqftRaw = Number(String(q.get('sqft') || '').replace(/[^0-9.]/g, ''));
  const stories = pick(q.get('stories'), ['1', '1.5', '2', '3', '3+']);
  const screens = pick(q.get('screens'), ['none', 'no', 'inside', 'outside', 'unsure']);
  const french = pick(q.get('french'), ['none', 'no', 'some', 'most']);
  const storm = yesNo(q.get('storm_windows'));
  const historic = yesNo(q.get('historic'));
  const bonus = yesNo(q.get('bonus_upstairs'));
  const lastCleaned = pick(q.get('last_cleaned'), ['while', 'yearly']);
  const unusualOk = ['clerestory', 'glass-railing', 'skylights', 'curtain-wall', 'sun-room'];
  const unusual = String(q.get('unusual') || '').toLowerCase().split(',').map(s => s.trim()).filter(s => unusualOk.includes(s));

  const missing = [];
  if (!sqftRaw) missing.push('sqft');
  if (!stories) missing.push('stories');
  if (stories === '1.5' && bonus === null) missing.push('bonus_upstairs');
  if (!screens) missing.push('screens');
  if (!french) missing.push('french');
  if (storm === null) missing.push('storm_windows');
  if (historic === null) missing.push('historic');
  if (missing.length) {
    return send(res, 400, {
      error: 'Some answers are missing or not one of the allowed values. Ask the customer, then call again.',
      missing,
      ask: Object.fromEntries(missing.map(k => [k, QUESTIONS[k]])),
      example: SITE + '/api/quote?sqft=2400&stories=2&screens=outside&french=none&storm_windows=no&historic=no',
      docs: SITE + '/llms.txt'
    });
  }
  if (sqftRaw < 500 || sqftRaw > 6000) {
    return send(res, 422, {
      error: 'Online prices cover homes from 500 to 6,000 sq ft.',
      next_step: 'For a larger home, the customer can send a message from ' + SITE + '/calculator.html or call or text ' + PHONE + '.'
    });
  }

  const { P, source } = await loadPricing();
  // The slider moves in 50 sq ft steps.
  const sqft = Math.round(sqftRaw / 50) * 50;
  const storyNum = stories === '3+' ? 3 : Number(stories);
  const skipBonus = storyNum === 1.5 && bonus === false;
  const priceSqft = skipBonus ? Math.max(500, sqft - P.bonus_room_sqft) : sqft;
  const storyCharge = skipBonus ? 0 : ({ 1: 0, 1.5: P.story_1_5, 2: P.story_2, 3: P.story_3 })[storyNum] || 0;
  const hasScreens = screens !== 'none' && screens !== 'no';
  const screenCharge = hasScreens && screens !== 'outside' ? P.screen_removal : 0;
  const frenchMost = { lemur: P.french_most_lemur, gorilla: P.french_most_gorilla, silver: P.french_most_silver };
  const memberOff = Math.min(100, P.member_discount_pct) / 100;

  // The wizard answers, in calendar.html's format, so the booking carries them.
  const answers = ['Sq ft: ' + sqft];
  answers.push(storyNum === 1.5
    ? 'Stories: 1.5 (bonus room windows: ' + (skipBonus ? 'no, priced as 1 story minus the bonus room' : 'yes') + ')'
    : 'Stories: ' + storyNum);
  answers.push('French pane: ' + (french === 'most' ? 'Majority of windows' : french === 'some' ? 'Some windows' : 'None'));
  answers.push(hasScreens
    ? 'Screens: Yes — ' + (screens === 'inside' ? 'removable from inside' : screens === 'outside' ? 'removable from outside' : 'mixed')
    : 'Screens: No');
  answers.push('Last cleaned: ' + (lastCleaned === 'while' ? "It's been a while" : lastCleaned === 'yearly' ? 'Once a year or more' : 'Not specified'));
  if (unusual.length) answers.push('Unusual windows: ' + unusual.join(', '));
  answers.push('Quoted by: AI assistant (api/quote)');

  const notes = [
    'Prices are in US dollars for the Oklahoma City metro and are good for 90 days.',
    'Booking opens 2 days out and runs about 25 days ahead. The customer picks the time and agrees to the terms on the booking page.',
    'Payment is due when the job is done, by the emailed invoice (card, Apple Pay, Google Pay or Cash App).'
  ];
  if (screens === 'inside' || screens === 'unsure') notes.push('Includes a $' + P.screen_removal + ' screen removal charge. If the screens turn out to come off from the outside, it comes off the invoice.');
  if (unusual.length) notes.push('Unusual windows (' + unusual.join(', ') + ') can change the final price. They are noted on the booking.');
  notes.push('Ongoing service gets member pricing (member_price), good for 13 months after the first clean. The first clean is the price.');

  // Storm windows or a historic home: the Storm package, booked by message, not online.
  if (storm || historic) {
    const f1 = Math.max(0, parseInt(q.get('storm_floor1') || '0', 10) || 0);
    const f2 = Math.max(0, parseInt(q.get('storm_floor2') || '0', 10) || 0);
    return send(res, 200, {
      business: 'Suds Monkey Window Cleaning',
      pricing_source: source,
      package: {
        name: 'Silverback Storms',
        includes: 'Primary and storm windows cleaned inside and out, with the space between cleaned and vacuumed.',
        price_per_storm_window: { first_floor: P.storm_floor1, second_floor: P.storm_floor2 },
        estimate: (f1 || f2) ? roundToNine(f1 * P.storm_floor1 + f2 * P.storm_floor2) : null,
        estimate_needs: (f1 || f2) ? undefined : 'Pass storm_floor1 and storm_floor2 (the number of storm windows on each floor) for an estimate.',
        bookable_online: false
      },
      next_step: 'Storm window and historic homes are booked by message. The customer sends one from ' + SITE + '/calculator.html (Send a Message), or calls or texts ' + PHONE + '. We reply soon.',
      answers: answers.join(' | ')
    });
  }

  // Optional: the customer's picked times (from /api/availability) and details,
  // carried into the booking link so calendar.html opens filled in.
  const times = String(q.get('times') || '').split(',').map(t => t.trim())
    .filter(t => /^\d{4}-\d{2}-\d{2}\|(8:00 AM|1:00 PM)$/.test(t)).slice(0, 3);
  const clip = (k, n) => String(q.get(k) || '').trim().slice(0, n);
  const extra = [['fn', clip('first_name', 60)], ['ln', clip('last_name', 60)], ['em', clip('email', 120)],
    ['ph', clip('phone', 30)], ['ad', clip('address', 200)], ['nt', clip('notes', 500)]]
    .concat(times.map((t, i) => ['t' + (i + 1), t]))
    .filter(([, v]) => v).map(([k, v]) => '&' + k + '=' + encodeURIComponent(v)).join('');

  const packages = PACKAGES.map(pkg => {
    const french$ = french === 'most' ? (frenchMost[pkg.key] || 0) : french === 'some' ? P.french_some : 0;
    const base = priceSqft * ({ lemur: P.rate_lemur, gorilla: P.rate_gorilla, silver: P.rate_silver })[pkg.key];
    const calibrated = base + storyCharge + french$ + screenCharge;
    const price = roundToNine(calibrated);
    const book = SITE + '/calendar.html?pkg=' + encodeURIComponent(pkg.name) + '&price=' + price +
      '&wizard=' + encodeURIComponent(answers.join(' | ')) + '&shared=no&utm_source=ai' + extra;
    return {
      name: pkg.name,
      includes: pkg.includes,
      price,
      member_price: roundToNine(calibrated * (1 - memberOff)),
      book_url: book
    };
  });

  return send(res, 200, {
    business: 'Suds Monkey Window Cleaning',
    service_area: 'Oklahoma City metro: Oklahoma City, Edmond, Moore, Nichols Hills, Warr Acres, Bethany, Midwest City, Choctaw, The Village, Yukon, Mustang, Piedmont',
    pricing_source: source,
    packages,
    next_step: times.length
      ? 'Share the book_url for the package the customer picks. It opens the booking page with the package, price, times and details filled in; the customer agrees to the terms and taps Book.'
      : 'Share the book_url for the package the customer picks. To fill in times as well, get open slots from ' + SITE + '/api/availability and call again with times=SLOT,SLOT,SLOT plus first_name, last_name, email, phone and address.',
    notes,
    answers: answers.join(' | '),
    contact: { phone: PHONE, web: SITE }
  });
};
