// Open residential times for AI assistants: GET /api/availability
// Same rules as calendar.html's pick list: from LEAD_DAYS (2) to 25 days out,
// Sundays closed, Saturdays 8 AM only (slotsFor), a slot taken by any booking
// or blocked_slots row, and nothing that starts before the pros' 2-business-hour
// confirm deadline (confirmDeadline / slotTooSoon). Keep these in step with
// calendar.html. The customer still books on calendar.html, which checks again.

const SUPABASE = 'https://ykjkcegpwiqhpfcgkwro.supabase.co';
const KEY = 'sb_publishable_wVwjixnqqbFjjJqH7f9nhA_qHGpE4md';
const SITE = 'https://sudsmonkey.io';
const TZ = 'America/Chicago';
const SLOTS = ['8:00 AM', '1:00 PM'];
const LEAD_DAYS = 2, MAX_DAYS = 25;
const PLATFORM_OPEN = 8 * 60, PLATFORM_CLOSE = 19 * 60, CONFIRM_MINS = 120;
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Oklahoma wall clock: today's date, minutes since midnight, day of week.
function okNow() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: 'numeric', minute: 'numeric', weekday: 'short', hourCycle: 'h23'
  }).formatToParts(new Date());
  const get = t => (parts.find(p => p.type === t) || {}).value;
  return {
    y: Number(get('year')), m: Number(get('month')), d: Number(get('day')),
    mins: Number(get('hour')) * 60 + Number(get('minute')),
    dow: DOW.indexOf(get('weekday'))
  };
}
function slotsFor(dateStr) {
  const dow = new Date(dateStr + 'T12:00:00Z').getUTCDay();
  return dow === 0 ? [] : dow === 6 ? ['8:00 AM'] : SLOTS;
}
function slotMins(slot) {
  const [t, p] = slot.split(' ');
  const [h, m] = t.split(':').map(Number);
  return (p === 'PM' && h !== 12 ? h + 12 : p === 'AM' && h === 12 ? 0 : h) * 60 + m;
}
function confirmDeadline(now) {
  let day = 0, t = now.mins, left = CONFIRM_MINS;
  const dow = () => (now.dow + day) % 7;
  for (;;) {
    if (dow() === 0 || dow() === 6) { day++; t = PLATFORM_OPEN; continue; }
    if (t < PLATFORM_OPEN) t = PLATFORM_OPEN;
    if (t >= PLATFORM_CLOSE) { day++; t = PLATFORM_OPEN; continue; }
    if (t + left <= PLATFORM_CLOSE) return { day, mins: t + left };
    left -= PLATFORM_CLOSE - t; day++; t = PLATFORM_OPEN;
  }
}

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
  if (req.method !== 'GET') return send(res, 405, { error: 'Use GET.', docs: SITE + '/llms.txt' });

  const now = okNow();
  const base = Date.UTC(now.y, now.m - 1, now.d);
  const iso = off => new Date(base + off * 86400000).toISOString().slice(0, 10);
  const from = iso(LEAD_DAYS), to = iso(MAX_DAYS);

  const h = { apikey: KEY, Authorization: 'Bearer ' + KEY };
  let booked, blocked;
  try {
    const [b, bl] = await Promise.all([
      fetch(SUPABASE + '/rest/v1/bookings?select=date_iso,time&date_iso=gte.' + from + '&date_iso=lte.' + to, { headers: h }),
      fetch(SUPABASE + '/rest/v1/blocked_slots?select=date,time&date=gte.' + from + '&date=lte.' + to, { headers: h })
    ]);
    if (!b.ok || !bl.ok) throw new Error('lookup ' + b.status + '/' + bl.status);
    booked = await b.json(); blocked = await bl.json();
  } catch (e) {
    return send(res, 503, { error: 'Could not load open times right now. Try again shortly, or have the customer pick times on ' + SITE + '/calendar.html.' });
  }
  const taken = new Set();
  booked.forEach(r => taken.add(r.date_iso + '|' + r.time));
  blocked.forEach(r => taken.add(r.date + '|' + r.time));

  const dl = confirmDeadline(now);
  const open = [];
  for (let off = LEAD_DAYS; off <= MAX_DAYS; off++) {
    const dateStr = iso(off);
    const dt = new Date(dateStr + 'T12:00:00Z');
    slotsFor(dateStr).forEach(time => {
      if (taken.has(dateStr + '|' + time)) return;
      if (off < dl.day || (off === dl.day && slotMins(time) <= dl.mins)) return;
      open.push({
        slot: dateStr + '|' + time,
        date_iso: dateStr,
        time,
        label: DOW[dt.getUTCDay()] + ', ' + MON[dt.getUTCMonth()] + ' ' + dt.getUTCDate() + ' at ' + time.replace(':00', ''),
        arrival: time === '8:00 AM' ? 'Arrival between 8 and 9 AM' : 'Arrival between 1 and 2 PM'
      });
    });
  }

  return send(res, 200, {
    business: 'Suds Monkey Window Cleaning',
    timezone: TZ,
    open_slots: open,
    how_to_book: 'Ask the customer for a preferred time and two backups (three slots, or as many as are open). Pass them to ' + SITE +
      '/api/quote as times=SLOT,SLOT,SLOT using each slot value exactly, with the customer\'s first_name, last_name, email, phone and address. ' +
      'Each package\'s book_url then opens the booking page with everything filled in; the customer agrees to the terms and taps Book. ' +
      'A pro confirms one of the three times, usually within 2 business hours.',
    docs: SITE + '/llms.txt'
  });
};
