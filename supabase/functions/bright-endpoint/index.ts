// Sends the customer confirmation + company notification for a booking or
// commercial consult. Both flows write to the same `bookings` table (see
// CLAUDE.md), so one function covers both -- residential vs commercial is
// told apart by `package` ("Site Visit" / "Phone Consultation" == commercial).
//
// Called directly by calendar.html/consult.html right after their booking
// INSERT succeeds, not via a Database Webhook -- keeps the whole flow in one
// place and avoids needing dashboard-side webhook config.
//
// Before sending, re-fetches the row from `bookings` with the service role
// key and requires an exact match on email/date_iso/time/package. The anon
// key this function's JWT check accepts is public (committed in the repo by
// design), so without this guard anyone could hit this endpoint directly and
// spam arbitrary "confirmation" emails through the business's Resend
// account. Requiring a real matching row means abuse costs an attacker a
// real row in the booking flow, not just a POST.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const FROM_EMAIL = "Suds Monkey Window Cleaning <bookings@sudsmonkey.io>";
const COMPANY_EMAIL = "levi@okcsuds.com";
const PHONE_DISPLAY = "(405) 882-2277";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const COMMERCIAL_PACKAGES = new Set(["Site Visit", "Phone Consultation"]);
function isCommercial(pkg: string) {
  return COMMERCIAL_PACKAGES.has(pkg);
}

function escapeHtml(s: unknown) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function row(label: string, value: unknown) {
  if (value === null || value === undefined || value === "") return "";
  return `<tr><td style="padding:4px 12px 4px 0;color:#7C7268;font-size:13px;white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:4px 0;color:#3d3530;font-size:13px;font-weight:600;">${escapeHtml(value)}</td></tr>`;
}

// The quote wizard's answers ("Sq ft: 2400 | Stories: 2 | ..."), one row each.
function answerRows(b: Record<string, unknown>) {
  return String(b.wizard_answers ?? "").split(" | ").map((x) => x.trim()).filter(Boolean).map((x) => {
    const i = x.indexOf(": ");
    return i > 0 ? row(x.slice(0, i), x.slice(i + 2)) : row("Answer", x);
  }).join("");
}

function wrapEmail(heading: string, bodyHtml: string) {
  return `<div style="font-family:-apple-system,'Segoe UI',Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;">
    <h1 style="font-size:20px;color:#A6382E;margin:0 0 16px;">${escapeHtml(heading)}</h1>
    ${bodyHtml}
    <p style="font-size:12px;color:#7C7268;margin-top:24px;">Suds Monkey Window Cleaning &middot; ${PHONE_DISPLAY}</p>
  </div>`;
}

type PickOption = { date_iso?: string; time?: string; date?: string; price?: number };

// "Tue, Nov 24" from "2026-11-24", without timezone drift.
function shortDay(iso: unknown) {
  const [y, m, d] = String(iso ?? "").slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return String(iso ?? "");
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}
function longWeekday(iso: unknown) {
  const [y, m, d] = String(iso ?? "").slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return "";
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
}

function pickRows(b: Record<string, unknown>) {
  const opts = (Array.isArray(b.pick_options) ? b.pick_options : []) as PickOption[];
  const labels = ["Preferred", "Backup 1", "Backup 2"];
  return opts
    // One price for every day, so the times are listed without it; the email
    // shows the price once.
    .map((o, i) => row(labels[i] ?? `Option ${i + 1}`, `${shortDay(o.date_iso)} at ${o.time ?? ""}`))
    .join("");
}

// Customer-facing copy stays neutral about who does the job (in-house or a
// network pro): "your Suds Monkey pro", never "our crew" or "contractor".
// See "Network language" in the Vendor Portal Notes doc.
// The "you're set" email names the pro by first name only ("Caleb will be
// your service pro"), never their company.

// "within 2 hours" when the deadline really is 2 hours away; otherwise the
// time (the clock pauses nights and weekends): "by 9:30 AM Monday".
function deadlineText(iso: unknown) {
  const d = new Date(String(iso ?? ""));
  if (isNaN(d.getTime())) return "within 2 hours";
  if (d.getTime() - Date.now() <= 2 * 3600000 + 60000) return "within 2 hours";
  const tz = "America/Chicago";
  const clock = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });
  const day = (x: Date) => x.toLocaleDateString("en-CA", { timeZone: tz });
  const tomorrow = new Date(Date.now() + 86400000);
  if (day(d) === day(new Date())) return `by ${clock} today`;
  if (day(d) === day(tomorrow)) return `by ${clock} tomorrow`;
  return `by ${clock} ${d.toLocaleDateString("en-US", { weekday: "long", timeZone: tz })}`;
}

// Rough time on site: an hour per $100 of the ticket. Round the total up to
// the next $50 (half hour), then add a half-hour cushion.
function estimateText(total: unknown) {
  const n = Number(String(total ?? "").replace(/[^0-9.]/g, ""));
  if (!n) return "";
  const hours = Math.ceil(n / 50) * 0.5 + 0.5;
  const whole = Math.floor(hours);
  const label = (whole ? String(whole) : "") + (hours % 1 ? "\u00bd" : "");
  return `About ${label} ${hours > 1 ? "hours" : "hour"}`;
}

// ── Booking journey copy (FAQ doc + locked terms, Dec 2026) ────────────
// The walkthrough lives in the terms only: never mention it in emails.
const H3 = "font-size:15px;font-weight:700;color:#A6382E;margin:18px 0 4px;";
const H4 = "font-size:13px;font-weight:700;color:#3d3530;margin:12px 0 3px;";
const P = "font-size:13px;color:#3d3530;line-height:1.55;margin:0;";
const LINK = "color:#F56E64;";
// "Good to know": short terms summary with links to the full terms and FAQ.
function goodToKnowHtml() {
  return `<div style="${H3}">Good to know</div>
  <p style="font-size:12px;color:#7C7268;line-height:1.5;margin:0;">Payment due upon completion of service. Cancellations or no-shows within 24 hours may be subject to a fee. <a href="${SITE_URL}/terms.html" style="${LINK}">Full terms</a> &middot; <a href="${SITE_URL}/faq.html" style="${LINK}">FAQ</a></p>`;
}
// "8:00 AM" -> "between 8 and 9"
function arrivalWindow(time: unknown) {
  const m = String(time ?? "").match(/^(\d{1,2}):\d{2}\s*(AM|PM)$/i);
  if (!m) return "";
  const h = Number(m[1]);
  return `between ${h} and ${h % 12 + 1}`;
}
// Full "how the day goes" guide, for once a pro has the job.
function dayGuideHtml(b: Record<string, unknown>) {
  const arrive = arrivalWindow(b.time);
  return `<div style="${H3}">How the day goes</div>
  <p style="${P}">Your pro arrives ${escapeHtml(arrive || "within an hour of your time")}. We'll knock, say hello, and get to work. We usually start outside, and we'll let you know before we come in. Inside, we work room by room from your front entrance. About 20 minutes before we finish, we'll give you a heads-up.</p>
  <div style="${H4}">How you can help</div>
  <ul style="${P}padding-left:18px;"><li><b>Helpful:</b> unlock the gate, and open interior doors to rooms with windows.</li><li><b>Super helpful:</b> move plants and other items off your windowsills.</li><li><b>Mega bonus helpful:</b> raise your blinds, and move patio furniture away from the windows.</li></ul>
  <div style="${H4}">Can't be home when your pro arrives?</div>
  <p style="${P}">Let us know ahead of time, give us permission to go inside, and tell us how to get in: front, back or side door. Otherwise, someone needs to be home when we arrive. After that, you're free to come and go.</p>`;
}

// New residential bookings from calendar.html's pick-three flow aren't
// confirmed until a pro accepts (supabase/vendor-portal.sql).
function pendingCustomerEmail(b: Record<string, unknown>) {
  const by = deadlineText(b._deadline);
  const table = `<table style="border-collapse:collapse;width:100%;">
    ${pickRows(b)}
    ${row("Package", b.package)}
    ${row("Price", b.total)}
    ${row("Time on site", estimateText(b.total))}
    ${row("Address", b.address)}
    ${row("Notes", b.notes)}
  </table>`;
  return {
    subject: "Got it! We're confirming your Suds Monkey time",
    html: wrapEmail(
      "Got it! We're confirming your time",
      `<p style="font-size:14px;color:#3d3530;">Thanks for booking! You'll hear back ${escapeHtml(by)} with your confirmed time. Here's what you picked:</p>${table}${goodToKnowHtml()}<p style="font-size:14px;color:#3d3530;margin-top:18px;">Questions? Call or text us at ${PHONE_DISPLAY}.</p>`,
    ),
  };
}

function acceptedCustomerEmail(b: Record<string, unknown>, pro: { name?: string; company_name?: string }) {
  const when = `${longWeekday(b.date_iso)} ${String(b.time ?? "").replace(":00", "")}`.trim();
  const headline = "Good news! We've confirmed your time";
  const first = String(pro.name ?? "").trim().split(/\s+/)[0];
  const arrive = arrivalWindow(b.time) || "within an hour of your time";
  const who = first
    ? `${escapeHtml(first)} will be your service pro and will be arriving ${escapeHtml(arrive)}.`
    : `Your Suds Monkey pro will be arriving ${escapeHtml(arrive)}.`;
  const table = `<table style="border-collapse:collapse;width:100%;">
    ${row("Date", shortDay(b.date_iso))}
    ${row("Time", b.time)}
    ${first ? row("Your pro", first) : ""}
    ${row("Package", b.package)}
    ${row("Total", b.total)}
    ${row("Time on site", estimateText(b.total))}
    ${row("Address", b.address)}
  </table>`;
  return {
    subject: `Good news! Your Suds Monkey time is confirmed for ${when}`,
    html: wrapEmail(
      headline,
      `<p style="font-size:14px;color:#3d3530;">We were able to confirm your time for ${escapeHtml(when)}. ${who}</p><p style="font-size:14px;color:#3d3530;">Here's the summary:</p>${table}${dayGuideHtml(b)}${goodToKnowHtml()}<p style="font-size:14px;color:#3d3530;margin-top:18px;">Questions before then? Call or text us at ${PHONE_DISPLAY}.</p>`,
    ),
  };
}

function customerEmail(b: Record<string, unknown>) {
  if (b.status === "pending") return pendingCustomerEmail(b);
  const commercial = isCommercial(b.package as string);
  const heading = commercial ? "Your consultation is confirmed" : "You're booked!";
  const intro = commercial
    ? "Thanks for reaching out -- your consultation is on the calendar. Here's the summary:"
    : "Thanks for booking with us -- here's the summary:";
  const table = `<table style="border-collapse:collapse;width:100%;">
    ${row("Date", b.date)}
    ${row("Time", b.time)}
    ${row(commercial ? "Consultation type" : "Package", b.package)}
    ${!commercial ? row("Total", b.total) : ""}
    ${!commercial ? row("Time on site", estimateText(b.total)) : ""}
    ${row("Address", b.address)}
    ${row("Notes", b.notes)}
  </table>`;
  return {
    subject: commercial ? "Your Suds Monkey consultation is confirmed" : "You're booked with Suds Monkey!",
    html: wrapEmail(heading, `<p style="font-size:14px;color:#3d3530;">${escapeHtml(intro)}</p>${table}${commercial ? "" : dayGuideHtml(b) + goodToKnowHtml()}<p style="font-size:14px;color:#3d3530;margin-top:18px;">Questions before then? Call or text us at ${PHONE_DISPLAY}.</p>`),
  };
}

function companyEmail(b: Record<string, unknown>) {
  const commercial = isCommercial(b.package as string);
  const table = `<table style="border-collapse:collapse;width:100%;">
    ${row("Name", `${b.first_name ?? ""} ${b.last_name ?? ""}`.trim())}
    ${row("Phone", b.phone)}
    ${row("Email", b.email)}
    ${row("Date", b.date)}
    ${row("Time", b.time)}
    ${row(commercial ? "Type" : "Package", b.package)}
    ${!commercial ? row("Total", b.total) : ""}
    ${row("Address", b.address)}
    ${row("Notes", b.notes)}
    ${b.status === "pending" ? pickRows(b) : ""}
    ${answerRows(b)}
  </table>`;
  return {
    subject: `New ${commercial ? "consult request" : b.status === "pending" ? "booking (offered to pros)" : "booking"}: ${b.first_name ?? ""} ${b.last_name ?? ""}`.trim(),
    html: wrapEmail(`New ${commercial ? "consult request" : "booking"}`, table),
  };
}

// Resend allows about 2 emails a second, and one booking sends three at once
// (customer, Levi, the pro's offer), so a "slow down" (429) is retried after
// a short wait instead of dropping the email. A daily-quota 429 isn't
// retried: waiting a second won't help.
const RESEND_TRIES = 4;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// ── Web push (job alerts on pros' phones) ─────────────────────────────────
// Plain Web Crypto, no library: VAPID (RFC 8292) signs who we are, and the
// message is encrypted for that one phone (RFC 8291, aes128gcm). Keys are
// the function secrets VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY; the public key
// is also in portal.html (VAPID_PUBLIC_KEY there). Without them, no push is
// sent and the emails go out as before. Push addresses come from the
// pro_push_subs table (supabase/push.sql).
// Pasted secrets can pick up spaces, quote marks or "=" padding, which Apple
// refuses ("BadVapidPublicKey", Dec 16), so they are tidied before use.
const vapidClean = (v: string | undefined) =>
  (v ?? "").replace(/[\s"']/g, "").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const VAPID_PUBLIC_KEY = vapidClean(Deno.env.get("VAPID_PUBLIC_KEY"));
const VAPID_PRIVATE_KEY = vapidClean(Deno.env.get("VAPID_PRIVATE_KEY"));
const PUSH_HOST_OK = /^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)\//;

function b64uDecode(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(b, (ch) => ch.charCodeAt(0));
}
function b64uEncode(a: Uint8Array): string {
  let s = "";
  for (const x of a) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
}
const enc = new TextEncoder();
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}

async function vapidHeader(endpoint: string): Promise<string> {
  const pub = b64uDecode(VAPID_PUBLIC_KEY);
  const key = await crypto.subtle.importKey("jwk", {
    kty: "EC", crv: "P-256", d: VAPID_PRIVATE_KEY,
    x: b64uEncode(pub.slice(1, 33)), y: b64uEncode(pub.slice(33, 65)),
  }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64uEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64uEncode(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: "mailto:" + COMPANY_EMAIL,
  })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(head + "." + body)));
  return `vapid t=${head}.${body}.${b64uEncode(sig)}, k=${VAPID_PUBLIC_KEY}`;
}

async function encryptPush(payload: string, p256dh: string, auth: string): Promise<Uint8Array> {
  const uaPub = b64uDecode(p256dh);
  const authSecret = b64uDecode(auth);
  const mine = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", mine.publicKey));
  const theirs = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, mine.privateKey, 256));
  const one = new Uint8Array([1]);
  const ikm = await hmac(await hmac(authSecret, shared), concatBytes(enc.encode("WebPush: info\0"), uaPub, asPub, one));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concatBytes(enc.encode("Content-Encoding: aes128gcm\0"), one))).slice(0, 16);
  const nonce = (await hmac(prk, concatBytes(enc.encode("Content-Encoding: nonce\0"), one))).slice(0, 12);
  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes,
    concatBytes(enc.encode(payload), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]);   // record size 4096
  return concatBytes(salt, rs, new Uint8Array([asPub.length]), asPub, sealed);
}

// Sends one alert to every phone the pro turned alerts on for. Never throws:
// a push problem must not stop the email. Dead push addresses are removed.
// deno-lint-ignore no-explicit-any
async function pushToPro(sb: any, contractorId: unknown, msg: { title: string; body: string; tag: string }) {
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !contractorId) return 0;
  try {
    const { data: subs } = await sb.from("pro_push_subs").select("*").eq("contractor_id", contractorId);
    let sent = 0;
    for (const s of subs ?? []) {
      if (!PUSH_HOST_OK.test(String(s.endpoint))) continue;
      try {
        const res = await fetch(s.endpoint, {
          method: "POST",
          headers: {
            Authorization: await vapidHeader(s.endpoint),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            TTL: "7200",
            Urgency: "high",
            Topic: msg.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32),
          },
          body: await encryptPush(JSON.stringify({ ...msg, url: "portal.html" }), s.p256dh, s.auth),
        });
        if (res.status === 404 || res.status === 410) await sb.from("pro_push_subs").delete().eq("id", s.id);
        else if (res.ok) sent++;
        else console.error("push failed", res.status, await res.text().catch(() => ""));
      } catch (e) {
        console.error("push error", e);
      }
    }
    return sent;
  } catch (e) {
    console.error("push lookup error", e);
    return 0;
  }
}

async function sendEmail(to: string, subject: string, html: string) {
  for (let attempt = 1; attempt <= RESEND_TRIES; attempt++) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: FROM_EMAIL, reply_to: COMPANY_EMAIL, to, subject, html }),
    });
    if (res.ok) return true;
    const text = await res.text();
    const quota = /quota/i.test(text);
    if (res.status !== 429 || quota || attempt === RESEND_TRIES) {
      console.error("Resend send failed", res.status, text);
      return false;
    }
    const after = Number(res.headers.get("retry-after"));
    const wait = (isFinite(after) && after > 0 ? after * 1000 : 700 * attempt) + Math.floor(Math.random() * 400);
    console.warn("Resend rate limited, retrying in", wait, "ms");
    await sleep(wait);
  }
  return false;
}


// ── Network alerts (sent by the database through pg_net; see section 12 of
// supabase/vendor-portal.sql). Each one re-checks the row and flips a
// "sent" flag first, so a direct POST can't repeat or fake them.
const SITE_URL = "https://sudsmonkey.io";

function clockText(iso: unknown) {
  const d = new Date(String(iso ?? ""));
  if (isNaN(d.getTime())) return "";
  return d.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });
}
function cityOf(address: unknown) {
  // "2100 NW 23rd St, Oklahoma City, OK 73107" -> "Oklahoma City"
  const parts = String(address ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  return parts.length >= 3 ? parts[parts.length - 2] : parts[parts.length - 1] ?? "";
}
function button(href: string, label: string) {
  return `<p style="margin:18px 0;"><a href="${href}" style="background:#F56E64;color:#fff;text-decoration:none;font-weight:800;padding:12px 20px;border-radius:50px;display:inline-block;">${escapeHtml(label)}</a></p>`;
}

// To a pro: it's your turn on a job.
// What the pro earns on this offer: a set pay (bookings.pro_payout, manual
// jobs) wins; otherwise their rate on the price, plus 90% of any rush fee.
function offerPay(b: Record<string, unknown>, o: Record<string, unknown>, pro: Record<string, unknown>) {
  if (b.pro_payout != null && b.pro_payout !== "") return Math.round(Number(b.pro_payout) * 100) / 100;
  const allowed = (o.allowed_options as number[] | null) ?? [0, 1, 2];
  const opts = (Array.isArray(b.pick_options) ? b.pick_options : []) as PickOption[];
  const first = opts.find((_, i) => allowed.includes(i)) ?? opts[0];
  if (!first) return null;
  const rush = Number((first as Record<string, unknown>).rush ?? 0);
  return Math.round(((Number(first.price ?? 0) - rush) * Number(pro.payout_rate ?? 0) + rush * 0.9) * 100) / 100;
}

function offerProEmail(b: Record<string, unknown>, o: Record<string, unknown>, pro: Record<string, unknown>) {
  const allowed = (o.allowed_options as number[] | null) ?? [0, 1, 2];
  const opts = (Array.isArray(b.pick_options) ? b.pick_options : []) as PickOption[];
  const labels = ["Preferred", "Alt 1", "Alt 2"];
  const timeRows = opts.map((x, i) => allowed.includes(i)
    ? row(labels[i], `${shortDay(x.date_iso)} ${String(x.time ?? "").replace(":00", "")}`) : "").join("");
  // Same price at every time, so the payout shows once.
  const first = opts.find((_, i) => allowed.includes(i)) ?? opts[0];
  const pay = offerPay(b, o, pro);
  const table = `<table style="border-collapse:collapse;width:100%;">
    ${row("Package", b.package)}
    ${row("Area", cityOf(b.address))}
    ${pay != null ? row("You earn", `$${pay}`) : ""}
    ${row("Time on site", estimateText(b.total))}
    ${timeRows}
    ${row("Answer by", clockText(o.expires_at))}
  </table>`;
  const link = `${SITE_URL}/portal.html?code=${encodeURIComponent(String(pro.access_code ?? ""))}`;
  return {
    subject: `New Suds Monkey job: answer by ${clockText(o.expires_at)}`,
    html: wrapEmail("New job offer", `${table}${button(link, "Open the pro portal")}<p style="font-size:12px;color:#7C7268;">If you don't answer in time, the job goes to the next pro.</p>`),
  };
}

// To a pro: their held alternate or counter time came through.
function wonProEmail(b: Record<string, unknown>, pro: Record<string, unknown>) {
  const when = `${longWeekday(b.date_iso)} ${String(b.time ?? "").replace(":00", "")}`.trim();
  const link = `${SITE_URL}/portal.html?code=${encodeURIComponent(String(pro.access_code ?? ""))}`;
  return {
    subject: `You got the job: ${when}`,
    html: wrapEmail(`You got the job: ${when}`, `<table style="border-collapse:collapse;width:100%;">
      ${row("Date", shortDay(b.date_iso))}${row("Time", b.time)}${row("Package", b.package)}${row("Address", b.address)}${answerRows(b)}
    </table>${button(link, "See it in the pro portal")}`),
  };
}

// To the customer: none of their times worked; pick one of these.
function counterCustomerEmail(b: Record<string, unknown>) {
  const opts = (Array.isArray(b.counter_options) ? b.counter_options : []) as PickOption[];
  const link = `${SITE_URL}/respond.html?t=${encodeURIComponent(String(b.customer_token ?? ""))}`;
  const table = `<table style="border-collapse:collapse;width:100%;">
    ${opts.map((x, i) => row(`Option ${i + 1}`, `${shortDay(x.date_iso)} at ${x.time ?? ""}`)).join("")}
    ${opts.length && opts[0].price != null ? row("Price", `$${opts[0].price} (same as before)`) : ""}
  </table>`;
  return {
    subject: "Your Suds Monkey times: please pick one",
    html: wrapEmail(
      "Your times are taken, but we can do these",
      `<p style="font-size:14px;color:#3d3530;">Hi ${escapeHtml(b.first_name ?? "")}, your Suds Monkey pro can't make the times you picked, but can come at one of these:</p>${table}${button(link, "Pick a time")}<p style="font-size:13px;color:#7C7268;">Please pick by ${escapeHtml(clockText(b.counter_expires_at))}. Neither works? Call or text us at ${PHONE_DISPLAY}.</p>`,
    ),
  };
}

// ── Storm / historic inquiries (supabase/leads.sql) ────────────────────
const LEAD_REACH_OUT = "soon";   // no fixed promise on purpose
function leadDetailRows(l: Record<string, unknown>) {
  const d = (l.details ?? {}) as Record<string, unknown>;
  const n1 = Number(d.storm_floor1 ?? 0), n2 = Number(d.storm_floor2 ?? 0);
  return [
    n1 ? row("1st floor storm windows", n1) : "",
    n2 ? row("2nd floor storm windows", n2) : "",
    l.estimate ? row("Storm Package estimate", `$${Number(l.estimate).toLocaleString("en-US")}`) : "",
    d.sqft ? row("Home size", `${Number(d.sqft).toLocaleString("en-US")} sq ft`) : "",
    d.stories ? row("Stories", d.stories) : "",
    d.historic ? row("Historic neighborhood", "Yes") : "",
  ].join("");
}
function leadPrefText(pref: unknown) {
  return pref === "call" ? "give you a call" : pref === "text" ? "send you a text" : "email you";
}
// To the customer: we got your storm window request.
function leadCustomerEmail(l: Record<string, unknown>) {
  const table = `<table style="border-collapse:collapse;width:100%;">
    ${leadDetailRows(l)}${row("Address", l.address)}${row("Your notes", l.notes)}
  </table>`;
  return {
    subject: "We got your storm window request",
    html: wrapEmail("Thanks, we got your request",
      `<p style="font-size:14px;color:#3d3530;">Hi ${escapeHtml(l.first_name ?? "")}, thanks for reaching out about your storm windows. We'll ${leadPrefText(l.contact_pref)} ${LEAD_REACH_OUT} to confirm the details and find a time.</p>
      ${table}
      <p style="font-size:13px;color:#7C7268;">Your estimate is based on your answers. We'll confirm your final price with you before any work is scheduled. Questions sooner? Call or text us at ${PHONE_DISPLAY}.</p>`),
  };
}
// To Levi: a new lead to follow up on.
function leadCompanyEmail(l: Record<string, unknown>) {
  const name = `${l.first_name ?? ""} ${l.last_name ?? ""}`.trim();
  const tel = String(l.phone ?? "").replace(/[^0-9+]/g, "");
  const pref = l.contact_pref === "call" ? "Call" : l.contact_pref === "text" ? "Text" : "Email";
  const table = `<table style="border-collapse:collapse;width:100%;">
    ${row("Name", name)}${row("Wants a", pref)}${row("Phone", l.phone)}${row("Email", l.email)}${row("Address", l.address)}
    ${leadDetailRows(l)}${row("Notes", l.notes)}
  </table>`;
  const links = [
    tel ? `<a href="tel:${tel}" style="color:#F56E64;font-weight:800;">Call</a>` : "",
    tel ? `<a href="sms:${tel}" style="color:#F56E64;font-weight:800;">Text</a>` : "",
    l.email ? `<a href="mailto:${escapeHtml(l.email)}" style="color:#F56E64;font-weight:800;">Email</a>` : "",
  ].filter(Boolean).join(" &middot; ");
  return {
    subject: `New storm inquiry: ${name} (wants a ${pref.toLowerCase()})`,
    html: wrapEmail("New storm inquiry",
      `${table}<p style="font-size:14px;margin:16px 0 0;">${links}</p>
      <p style="font-size:12px;color:#7C7268;">They were told we'd reach out ${LEAD_REACH_OUT}. Mark it Contacted in admin's Leads tab.</p>`),
  };
}
// "Save My Price" (supabase/saved-quotes.sql): the customer's link back to the
// calendar with their quote and details filled in. Only known keys pass.
function savedLink(l: Record<string, unknown>) {
  const d = (l.details ?? {}) as Record<string, unknown>;
  const src = new URLSearchParams(String(d.link ?? ""));
  const q = new URLSearchParams();
  for (const k of ["pkg", "price", "addons", "wizard", "shared"]) {
    const v = src.get(k);
    if (v) q.set(k, v);
  }
  if (l.first_name) q.set("fn", String(l.first_name));
  if (l.email) q.set("em", String(l.email));
  if (l.phone) q.set("ph", String(l.phone));
  return `${SITE_URL}/calendar.html?${q.toString()}`;
}
function savedRows(l: Record<string, unknown>) {
  const d = (l.details ?? {}) as Record<string, unknown>;
  return [
    d.package ? row("Package", d.package) : "",
    d.sqft ? row("Home size", `${Number(d.sqft).toLocaleString("en-US")} sq ft`) : "",
    d.addons ? row("Add-ons", d.addons) : "",
    l.estimate ? row("Your price", `$${Number(l.estimate).toLocaleString("en-US")}`) : "",
  ].join("");
}
// To the customer: here's your price, book when you're ready.
function savedCustomerEmail(l: Record<string, unknown>) {
  return {
    subject: "Your Suds Monkey price",
    html: wrapEmail("Here's your price",
      `<p style="font-size:14px;color:#3d3530;">Hi ${escapeHtml(l.first_name ?? "")}, here's the price you saved. It's good for 90 days.</p>
      <table style="border-collapse:collapse;width:100%;">${savedRows(l)}</table>
      ${button(savedLink(l), "Pick a time")}
      <p style="font-size:13px;color:#7C7268;">Tap the button when you're ready. Your info will already be filled in. Questions? Call or text us at ${PHONE_DISPLAY}.</p>`),
  };
}
// To Levi: someone saved a price.
function savedCompanyEmail(l: Record<string, unknown>) {
  const tel = String(l.phone ?? "").replace(/[^0-9+]/g, "");
  const table = `<table style="border-collapse:collapse;width:100%;">
    ${row("Name", l.first_name)}${row("Email", l.email)}${row("Phone", l.phone)}${savedRows(l)}
  </table>`;
  const links = [
    tel ? `<a href="sms:${tel}" style="color:#F56E64;font-weight:800;">Text</a>` : "",
    l.email ? `<a href="mailto:${escapeHtml(l.email)}" style="color:#F56E64;font-weight:800;">Email</a>` : "",
  ].filter(Boolean).join(" &middot; ");
  return {
    subject: `Saved price: ${l.first_name ?? ""}${l.estimate ? ` ($${Number(l.estimate).toLocaleString("en-US")})` : ""}`,
    html: wrapEmail("Someone saved a price",
      `${table}${links ? `<p style="font-size:14px;margin:16px 0 0;">${links}</p>` : ""}
      <p style="font-size:12px;color:#7C7268;">They got an email with a link to book. It's in admin's Leads tab too.</p>`),
  };
}

async function leadAlert(payload: Record<string, unknown>) {
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const done = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  // Claim first so each lead emails once, however often this is called.
  const { data: claimed } = await sb.from("leads").update({ notified: true })
    .eq("id", payload.lead_id as string).eq("notified", false).select("*");
  const l = claimed?.[0];
  if (!l) return done({ error: "nothing to send" }, 409);
  const saved = l.kind === "saved";
  const cust = saved ? savedCustomerEmail(l) : leadCustomerEmail(l);
  const co = saved ? savedCompanyEmail(l) : leadCompanyEmail(l);
  const [custOk, coOk] = await Promise.all([
    sendEmail(l.email, cust.subject, cust.html),
    sendEmail(COMPANY_EMAIL, co.subject, co.html),
  ]);
  return done({ ok: true, customerSent: custOk, companySent: coOk });
}

// ── "Please confirm your booking" (supabase/confirm-booking.sql) ───────
// pg_cron posts { type: "confirm_sweep" } every hour. Rules (Levi, Dec 16):
// residential bookings made 5+ days before the job get one email 2 business
// days before it (Monday job -> Thursday), from 9 AM Chicago; if they haven't
// tapped by the day before, one reminder that day. Each send stamps its column
// first, so extra sweeps (or a direct POST) never send twice.
const CONFIRM_MIN_LEAD_DAYS = 5;
const CONFIRM_BUSINESS_DAYS_BEFORE = 2;
const SALMON = "#E78477"; // email buttons (Levi, Dec 16); the site stays coral

function chicagoDay(d: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(d); // YYYY-MM-DD
}
function chicagoHour(d: Date) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).format(d));
}
function isoAddDays(iso: string, n: number) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function isoDaysBetween(a: string, b: string) {
  return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
}
// Step back n weekdays: Monday -> Thursday for n = 2.
function isoBusinessDaysBefore(iso: string, n: number) {
  let d = iso;
  while (n > 0) {
    d = isoAddDays(d, -1);
    const wd = new Date(d + "T12:00:00Z").getUTCDay();
    if (wd !== 0 && wd !== 6) n--;
  }
  return d;
}
function confirmArrival(time: unknown) {
  const w = arrivalWindow(time);
  const ampm = String(time ?? "").match(/(AM|PM)$/i)?.[1]?.toUpperCase() ?? "";
  return w ? `${w} ${ampm}`.trim() : String(time ?? "");
}
function confirmEmail(b: Record<string, unknown>, reminder: boolean) {
  const day = new Date(String(b.date_iso) + "T12:00:00Z")
    .toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const street = String(b.address ?? "").split(",")[0].trim();
  const link = `${SITE_URL}/confirm.html?t=${encodeURIComponent(String(b.confirm_token))}`;
  const INK = "#3d3530";
  const p = (t: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:${INK};">${t}</p>`;
  const r = (k: string, v: unknown) => v ? `<tr><td style="padding:5px 0;font-size:14px;color:${INK};">${k}</td><td align="right" style="padding:5px 0;font-size:14px;font-weight:600;color:${INK};font-family:Nunito,Arial,sans-serif;">${escapeHtml(v)}</td></tr>` : "";
  const intro = reminder
    ? "Your window cleaning is tomorrow, and we haven't heard back from you yet. Tap below so we know the day still works."
    : "Your window cleaning is coming up soon, and we want to make sure the day still works for you.";
  const body = `${p(`Hi ${escapeHtml(b.first_name ?? "there")},`)}${p(intro)}
    <div style="background:#E9F7F1;border:2px solid #9ED9C0;border-radius:16px;padding:16px 18px;margin:18px 0 6px;">
      <p style="margin:0 0 8px;font-size:12px;letter-spacing:1px;text-transform:uppercase;font-weight:800;color:#2f7d62;font-family:Nunito,Arial,sans-serif;">Your booking</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
        ${r("Date", day)}${r("Arriving", confirmArrival(b.time))}${r("Package", b.package)}${r("Address", street)}
      </table></div>
    <table role="presentation" cellspacing="0" cellpadding="0" style="margin:14px 0 22px;"><tr><td>
      <a href="${link}" style="background:${SALMON};color:#fff;border:2px solid ${SALMON};text-decoration:none;font-weight:800;font-size:15px;padding:12px 26px;border-radius:50px;display:inline-block;font-family:Nunito,Arial,sans-serif;">Yes, I'm still good</a>
    </td></tr></table>
    ${p(`Plans changed? Just call or text us at <span style="white-space:nowrap;">${PHONE_DISPLAY}</span> and we'll find a new time.`)}
    ${p(`Thanks,<br>Levi and the Suds Monkey crew<br>${PHONE_DISPLAY} &middot; sudsmonkey.io`)}`;
  const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#FDF9F5;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#FDF9F5;"><tr><td align="center" style="padding:20px 12px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border-radius:20px;overflow:hidden;font-family:'DM Sans',-apple-system,'Segoe UI',Roboto,Arial,sans-serif;">
<tr><td style="padding:26px 26px 8px;">${body}</td></tr>
<tr><td align="center" style="background:#FDF9F5;padding:16px 20px;font-size:12px;color:#7C7268;">Suds Monkey Window Cleaning &middot; ${PHONE_DISPLAY} &middot; <a href="${SITE_URL}" style="color:#A6382E;">sudsmonkey.io</a></td></tr>
</table></td></tr></table></body></html>`;
  return { subject: reminder ? "Reminder: still good for tomorrow?" : `Still good for ${day}?`, html };
}

async function confirmSweep() {
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const done = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  const now = new Date();
  const today = chicagoDay(now);
  const hour = chicagoHour(now);
  if (hour < 9 || hour >= 19) return done({ ok: true, skipped: "outside 9 AM - 7 PM" });
  const { data: rows, error } = await sb.from("bookings").select("*")
    .gt("date_iso", today).lte("date_iso", isoAddDays(today, 7)).is("confirmed_at", null);
  if (error) return done({ ok: false, error: error.message });
  const sent: string[] = [];
  for (const b of rows ?? []) {
    if (isCommercial(String(b.package ?? "")) || b.completed || b.tentative) continue;
    if (!(b.status == null || b.status === "accepted")) continue; // pending / no_pro aren't set yet
    if (!b.email || !b.confirm_token || !b.created_at) continue;
    const date = String(b.date_iso);
    if (isoDaysBetween(chicagoDay(new Date(b.created_at)), date) < CONFIRM_MIN_LEAD_DAYS) continue;

    let kind: "first" | "reminder" | null = null;
    if (!b.confirm_sent_at) {
      if (today >= isoBusinessDaysBefore(date, CONFIRM_BUSINESS_DAYS_BEFORE)) kind = "first";
    } else if (!b.confirm_reminded_at && today === isoAddDays(date, -1) &&
               chicagoDay(new Date(b.confirm_sent_at)) < today) {
      kind = "reminder";
    }
    if (!kind) continue;
    const col = kind === "first" ? "confirm_sent_at" : "confirm_reminded_at";
    const { data: claimed } = await sb.from("bookings").update({ [col]: now.toISOString() })
      .eq("id", b.id).is(col, null).is("confirmed_at", null).select("id");
    if (!claimed || claimed.length === 0) continue;
    const msg = confirmEmail(b, kind === "reminder");
    const ok = await sendEmail(b.email, msg.subject, msg.html);
    if (!ok) await sb.from("bookings").update({ [col]: null }).eq("id", b.id); // try again next hour
    else sent.push(`${kind}:${b.id}`);
  }
  return done({ ok: true, sent });
}

// confirm_booking() (SQL) posts this once, when the customer first taps.
async function confirmedAlert(payload: Record<string, unknown>) {
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { data: claimed } = await sb.from("bookings").update({ confirmed_notified: true })
    .eq("id", payload.booking_id as string).not("confirmed_at", "is", null).eq("confirmed_notified", false).select("*");
  const b = claimed?.[0];
  const res = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  if (!b) return res({ error: "nothing to send" }, 409);
  const name = `${b.first_name ?? ""} ${b.last_name ?? ""}`.trim() || "A customer";
  const when = `${longWeekday(b.date_iso)} ${String(b.time ?? "").replace(":00", "")}`.trim();
  const table = `<table style="border-collapse:collapse;width:100%;">
    ${row("Date", shortDay(b.date_iso))}${row("Time", b.time)}${row("Package", b.package)}
    ${row("Phone", b.phone)}${row("Address", b.address)}
  </table>`;
  await sendEmail(COMPANY_EMAIL, `Confirmed: ${name}, ${when}`,
    wrapEmail(`${name} confirmed`, `<p style="font-size:14px;color:#3d3530;">They tapped "Yes, I'm still good" for ${escapeHtml(when)}.</p>${table}`));
  return res({ ok: true });
}

// ── After-the-job emails (supabase/after-job-emails.sql) ───────────────
// Thank-you the morning after a completed job; quarterly check-in 90 days
// after it, unless that customer already has a later booking. Run from the
// same hourly sweep as the confirm emails. Rules: Levi, Dec 16.
const THANKS_MAX_DAYS_LATE = 3;   // never thank old jobs (e.g. when this first goes live)
const CHECKIN_AFTER_DAYS = 90;
const CHECKIN_WINDOW_DAYS = 7;
const MEMBER_MONTHS = 13;
const REVIEW_URL = "https://g.page/r/CfzTM0fSodQqEAE/review";

// A copy of calculator.html's prices and math (see PRICING.md; api/quote.js
// has the same copy). site_pricing overrides these when it loads.
const DEFAULT_PRICES: Record<string, number> = {
  rate_lemur: 0.08, rate_gorilla: 0.11, rate_silver: 0.13,
  story_1_5: 25, story_2: 25, story_3: 50, bonus_room_sqft: 175,
  french_some: 25, french_most_lemur: 75, french_most_gorilla: 100, french_most_silver: 100,
  screen_removal: 50, member_discount_pct: 20, referral_off: 10,
};
const PKGS = [
  { key: "lemur", name: "Light Lemur", icon: "lemur", what: "outside glass", btn: "Book outside only" },
  { key: "gorilla", name: "Gorilla Grande", icon: "gorilla", what: "inside and outside glass", btn: "Book inside and out" },
  { key: "silver", name: "Silverback Supreme", icon: "silverback", what: "inside and out, plus tracks and screens", btn: "Book the works" },
];
function roundToNine(n: number) {
  const r = Math.round(n);
  const ones = r % 10;
  let p = ones <= 5 ? r - ones - 1 : r + (9 - ones);
  if (Math.floor(p / 10) % 10 === 0) p -= 10;
  return p - 1; // prices end in 8 (Dec 20, 2026)
}
async function loadPrices(sb: any) {
  const P = { ...DEFAULT_PRICES };
  try {
    const { data } = await sb.from("site_pricing").select("prices").eq("id", 1).maybeSingle();
    for (const [k, v] of Object.entries(data?.prices ?? {})) {
      const n = Number(v);
      if (k in P && isFinite(n) && n >= 0) P[k] = n;
    }
  } catch (_) { /* keep the defaults */ }
  return P;
}
// Normal and member price of each package for this home, from the quote
// answers saved on the booking ("Sq ft: 2400 | Stories: 2 | ..."). Null if
// the answers aren't there (an admin-made booking, say).
function homePrices(b: Record<string, unknown>, P: Record<string, number>) {
  const w = String(b.wizard_answers ?? b.notes ?? "");
  const sq = Number(w.match(/Sq ft:\s*(\d+)/)?.[1]);
  if (!sq) return null;
  const st = Number(w.match(/Stories:\s*([\d.]+)/)?.[1] ?? 1);
  const skipBonus = st === 1.5 && /bonus room windows: no/i.test(w);
  const priceSqft = skipBonus ? Math.max(500, sq - P.bonus_room_sqft) : sq;
  const storyCharge = skipBonus ? 0 : (({ 1: 0, 1.5: P.story_1_5, 2: P.story_2, 3: P.story_3 } as Record<number, number>)[st] ?? 0);
  const french = /French pane: Majority/i.test(w) ? "most" : /French pane: Some/i.test(w) ? "some" : "none";
  const screenCharge = /Screens: Yes/i.test(w) && !/removable from outside/i.test(w) ? P.screen_removal : 0;
  const off = Math.min(100, P.member_discount_pct) / 100;
  const out: Record<string, { price: number; member: number }> = {};
  for (const k of ["lemur", "gorilla", "silver"]) {
    const fr = french === "most" ? P[`french_most_${k}`] : french === "some" ? P.french_some : 0;
    const c = priceSqft * P[`rate_${k}`] + storyCharge + fr + screenCharge;
    out[k] = { price: roundToNine(c), member: roundToNine(c * (1 - off)) };
  }
  return out;
}
function pkgKeyOf(name: unknown) {
  const s = String(name ?? "").toLowerCase();
  return s.includes("lemur") ? "lemur" : s.includes("gorilla") ? "gorilla" : s.includes("silverback") ? "silver" : null;
}
function money(v: unknown) {
  const n = Number(String(v ?? "").replace(/[^0-9.]/g, ""));
  return isFinite(n) && n > 0 ? Math.round(n) : null;
}

// The after-the-job look: no header, mint price cards, salmon buttons.
const INK = "#3d3530";
const mP = (t: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:${INK};">${t}</p>`;
const mH = (t: string) => `<p style="margin:22px 0 6px;font-size:17px;font-weight:800;color:#A6382E;font-family:Nunito,Arial,sans-serif;">${t}</p>`;
function mBtn(label: string, href: string, ghost = false) {
  const style = ghost
    ? `background:#fff;color:#A6382E;border:2px solid ${SALMON};`
    : `background:${SALMON};color:#fff;border:2px solid ${SALMON};`;
  return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:14px 0 22px;"><tr><td>
    <a href="${href}" style="${style}text-decoration:none;font-weight:800;font-size:15px;padding:12px 26px;border-radius:50px;display:inline-block;font-family:Nunito,Arial,sans-serif;">${label}</a></td></tr></table>`;
}
function mBox(title: string, rows: [string, string, boolean, boolean][], icon = "") {
  const trs = rows.map(([k, v, big, strike]) =>
    `<tr><td style="padding:5px 0;font-size:14px;color:${INK};">${k}</td><td align="right" style="padding:5px 0;font-size:${big ? 20 : 14}px;font-weight:${big ? 900 : 600};color:${strike ? "#7C7268" : big ? "#A6382E" : INK};${strike ? "text-decoration:line-through;" : ""}font-family:Nunito,Arial,sans-serif;">${v}</td></tr>`).join("");
  const img = icon
    ? `<td width="48" valign="middle" style="padding-right:10px;"><img src="${SITE_URL}/web/pkg-${icon}.webp" width="40" height="40" alt="" style="display:block;width:40px;height:40px;border-radius:50%;border:2px solid ${SALMON};object-fit:cover;"></td>`
    : "";
  return `<div style="background:#E9F7F1;border:2px solid #9ED9C0;border-radius:16px;padding:14px 18px 16px;margin:14px 0 6px;">
    <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 6px;"><tr>${img}<td valign="middle" style="font-size:12px;letter-spacing:1px;text-transform:uppercase;font-weight:800;color:#2f7d62;font-family:Nunito,Arial,sans-serif;">${title}</td></tr></table>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${trs}</table></div>`;
}
// Mailing address in the footer of the after-the-job emails (thank-you,
// route review, check-in): CAN-SPAM wants one in commercial email. Levi, Dec 17.
const MAIL_ADDRESS = "125 NW 29th St, Oklahoma City, OK 73103";
function mWrap(preheader: string, body: string, footerExtra = "") {
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#FDF9F5;">
<div style="display:none;max-height:0;overflow:hidden;">${preheader}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#FDF9F5;"><tr><td align="center" style="padding:20px 12px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border-radius:20px;overflow:hidden;font-family:'DM Sans',-apple-system,'Segoe UI',Roboto,Arial,sans-serif;">
<tr><td style="padding:26px 26px 8px;">${body}</td></tr>
<tr><td align="center" style="background:#FDF9F5;padding:16px 20px;font-size:12px;color:#7C7268;">Suds Monkey Window Cleaning &middot; ${PHONE_DISPLAY} &middot; <a href="${SITE_URL}" style="color:#A6382E;">sudsmonkey.io</a><br>${MAIL_ADDRESS}${footerExtra}</td></tr>
</table></td></tr></table></body></html>`;
}
const mSign = (first: string) => mP(`${first}<br>Levi and the Suds Monkey crew<br>${PHONE_DISPLAY} &middot; sudsmonkey.io`);

function thanksEmail(b: Record<string, unknown>, P: Record<string, number>) {
  const key = pkgKeyOf(b.package);
  const pkg = PKGS.find((x) => x.key === key);
  const home = homePrices(b, P);
  let normal = home && key ? home[key].price : money(b.total);
  let member = home && key ? home[key].member : normal ? roundToNine(normal * (1 - P.member_discount_pct / 100)) : null;
  const until = new Date(String(b.date_iso) + "T12:00:00Z");
  until.setUTCMonth(until.getUTCMonth() + MEMBER_MONTHS);
  const untilText = until.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  const memberHtml = pkg && normal && member
    ? mH("Your member price is locked in")
      + mP(`As a Suds Monkey member, your next ${pkg.name} drops in price when you book within ${MEMBER_MONTHS} months, by ${untilText}.`)
      + mBox(`Your next ${pkg.name}`, [
        ["Normal price", `$${normal}`, false, true],
        ["Member price", `$${member}`, true, false],
        ["With a referral credit", `$${member - P.referral_off}`, false, false],
      ])
    : "";
  const off = P.referral_off;
  const body = mP(`Hi ${escapeHtml(b.first_name ?? "there")},`)
    + mP("Thanks for choosing Suds Monkey. We hope you're enjoying the view. It was a real pleasure looking after your home, and we'd love to be the crew you call every time your windows need a shine.")
    + mH("How did we do?")
    + mP("The most helpful thing you can do for us? Even more than moving the patio furniture: leave a quick review. It's how your neighbors find a small local crew like ours.")
    + mBtn("Leave a review", REVIEW_URL)
    + mH("Spread the word, share the shine")
    + mP(`Know someone whose windows could use some love? Send them your link. They get $${off} off their first clean, and you get $${off} off your next one just for sharing.`)
    + mBtn("Share my link", `${SITE_URL}/?ref=1`, true)
    + memberHtml
    + mSign("Thanks again,");
  return {
    subject: `Thanks for choosing Suds Monkey, ${String(b.first_name ?? "").trim() || "friend"}!`,
    html: mWrap(`Your member price is locked in, plus $${off} for you and a friend.`, body),
  };
}

// ── Route customers' review ask (supabase/route-reviews.sql) ──────────
// Every ROUTE_REVIEW_EVERY months after joining the route, the first route
// invoice sent that month brings this email too, until Levi taps "Left a
// review" on admin's Route tab. Rules: Levi, Dec 17.
const ROUTE_REVIEW_EVERY = 3;
function routeReviewEmail(v: Record<string, unknown>) {
  const name = String(v.name ?? "").trim();
  const company = String(v.company ?? "").trim();
  // "Dr. Lee" stays whole; "Jamie Smith" becomes "Jamie".
  const first = !name || name === company ? "" : /^(dr|mr|mrs|ms)\.?$/i.test(name.split(/\s+/)[0]) ? name : name.split(/\s+/)[0];
  const place = company ? ` at ${escapeHtml(company)}` : "";
  const body = mP(`Hi ${escapeHtml(first || "there")},`)
    + mP(`Thanks for trusting Suds Monkey with your windows${place}. Looking after them every month is a privilege we don't take for granted.`)
    + mH("How are we doing?")
    + mP("If you're happy with the work, a quick Google review would mean a lot. It's how other local businesses find a small crew like ours.")
    + mBtn("Leave a review", REVIEW_URL)
    + mSign("Thanks again,");
  return {
    subject: company ? `How are we doing, ${company}?` : "How are we doing?",
    html: mWrap("A quick favor from your window crew.", body),
  };
}

// _sm_route_invoice_sent posts this when a route visit's first invoice goes out.
async function routeReview(payload: Record<string, unknown>) {
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const res = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  const { data: vs } = await sb.from("blocked_work").select("*").eq("id", payload.work_id as string).eq("kind", "route");
  const v = vs?.[0];
  if (!v || !v.email || !v.route_plan_id || !v.route_month) return res({ skipped: "not a route visit with an email" });
  const { data: ps } = await sb.from("blocked_work").select("*").eq("id", v.route_plan_id).eq("kind", "route_plan");
  const p = ps?.[0];
  if (!p || p.route_review_left || !p.route_month) return res({ skipped: "no plan, or review already left" });
  const ym = (iso: unknown) => { const [y, m] = String(iso).slice(0, 7).split("-").map(Number); return y * 12 + m; };
  const months = ym(v.route_month) - ym(p.route_month);
  if (months <= 0 || months % ROUTE_REVIEW_EVERY !== 0) return res({ skipped: "not a review month", months });
  // Claim the month on the plan, so it's asked once even if two invoices go out.
  const month = String(v.route_month).slice(0, 10);
  const { data: claimed } = await sb.from("blocked_work").update({ route_review_month: month })
    .eq("id", p.id).eq("route_review_left", false)
    .or(`route_review_month.is.null,route_review_month.lt.${month}`).select("id");
  if (!claimed?.length) return res({ skipped: "already asked this month" });
  const msg = routeReviewEmail({ ...v, company: v.company || p.company, name: v.name || p.name });
  const sent = await sendEmail(String(v.email), msg.subject, msg.html);
  if (!sent) await sb.from("blocked_work").update({ route_review_month: p.route_review_month ?? null }).eq("id", p.id);
  return res({ ok: !!sent, sent: !!sent });
}

function checkinEmail(b: Record<string, unknown>, P: Record<string, number>) {
  const home = homePrices(b, P);
  const who = [["fn", b.first_name], ["ln", b.last_name], ["em", b.email], ["ph", b.phone], ["ad", b.address]]
    .filter(([, v]) => v).map(([k, v]) => `&${k}=${encodeURIComponent(String(v))}`).join("");
  const book = (name: string, price: number) =>
    `${SITE_URL}/calendar.html?pkg=${encodeURIComponent(name)}&price=${price}` +
    (b.wizard_answers ? `&wizard=${encodeURIComponent(String(b.wizard_answers))}` : "") +
    `&shared=no&utm_source=checkin${who}`;
  let cards = "";
  if (home) {
    cards = mP("Pick whichever fits:") + PKGS.map((k) =>
      mBox(`${k.name} &middot; ${k.what}`, [["Normal price", `$${home[k.key].price}`, false, true], ["Member price", `$${home[k.key].member}`, true, false]], k.icon)
      + mBtn(k.btn, book(k.name, home[k.key].member))).join("");
  } else {
    // No saved quote answers: offer the package they had, at their member price.
    const k = PKGS.find((x) => x.key === pkgKeyOf(b.package));
    const normal = money(b.total);
    if (!k || !normal) return null;
    const member = roundToNine(normal * (1 - P.member_discount_pct / 100));
    cards = mBox(`${k.name} &middot; ${k.what}`, [["Normal price", `$${normal}`, false, true], ["Member price", `$${member}`, true, false]], k.icon)
      + mBtn(`Book my ${k.name}`, book(k.name, member));
  }
  const stop = `${SITE_URL}/unsubscribe.html?t=${encodeURIComponent(String(b.confirm_token ?? ""))}`;
  const body = mP(`Hi ${escapeHtml(b.first_name ?? "there")},`)
    + mP("Hope you've been enjoying the clear view since our last visit. It's been about three months, which is usually when the outside glass starts to show the weather again.")
    + mP("A lot of our customers keep things fresh with a quick outside clean every quarter, then a full inside-and-out once or twice a year.")
    + mH("Your member prices")
    + cards
    + mSign("Thanks,");
  return {
    subject: `Ready for a fresh shine, ${String(b.first_name ?? "").trim() || "friend"}?`,
    html: mWrap("Keep your windows sparkling all year at your member price.", body,
      `<br><a href="${stop}" style="color:#7C7268;">No more check-in emails</a>`),
  };
}

async function afterJobSweep() {
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const now = new Date();
  const today = chicagoDay(now);
  const hour = chicagoHour(now);
  if (hour < 9 || hour >= 19) return { skipped: "outside 9 AM - 7 PM" };
  const oldest = isoAddDays(today, -(CHECKIN_AFTER_DAYS + CHECKIN_WINDOW_DAYS));
  const { data: rows, error } = await sb.from("bookings").select("*")
    .eq("completed", true).gte("date_iso", oldest).lt("date_iso", today);
  if (error) return { error: error.message };
  const { data: outs } = await sb.from("email_optouts").select("email");
  const optedOut = new Set((outs ?? []).map((o: { email: string }) => o.email));
  const P = await loadPrices(sb);
  const sent: string[] = [];
  for (const b of rows ?? []) {
    if (isCommercial(String(b.package ?? "")) || !b.email) continue;
    const date = String(b.date_iso);
    const age = isoDaysBetween(date, today);

    if (!b.thanks_sent_at && age >= 1 && age <= THANKS_MAX_DAYS_LATE) {
      const { data: claimed } = await sb.from("bookings").update({ thanks_sent_at: now.toISOString() })
        .eq("id", b.id).is("thanks_sent_at", null).select("id");
      if (claimed?.length) {
        const msg = thanksEmail(b, P);
        if (await sendEmail(b.email, msg.subject, msg.html)) sent.push(`thanks:${b.id}`);
        else await sb.from("bookings").update({ thanks_sent_at: null }).eq("id", b.id);
      }
    }

    if (!b.checkin_sent_at && age >= CHECKIN_AFTER_DAYS && age < CHECKIN_AFTER_DAYS + CHECKIN_WINDOW_DAYS) {
      if (optedOut.has(String(b.email).trim().toLowerCase())) continue;
      // Already booked again (upcoming or a later job)? Then skip.
      const { data: later } = await sb.from("bookings").select("id")
        .ilike("email", String(b.email).trim()).gt("date_iso", date).limit(1);
      if (later?.length) continue;
      const msg = checkinEmail(b, P);
      if (!msg) continue;
      const { data: claimed } = await sb.from("bookings").update({ checkin_sent_at: now.toISOString() })
        .eq("id", b.id).is("checkin_sent_at", null).select("id");
      if (!claimed?.length) continue;
      if (await sendEmail(b.email, msg.subject, msg.html)) sent.push(`checkin:${b.id}`);
      else await sb.from("bookings").update({ checkin_sent_at: null }).eq("id", b.id);
    }
  }
  return { sent };
}

async function networkAlert(type: string, payload: Record<string, unknown>) {
  const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const done = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });

  if (type === "offer" || type === "won") {
    const { data: o } = await sb.from("job_offers").select("*").eq("id", payload.offer_id as string).maybeSingle();
    if (!o) return done({ error: "not found" }, 404);
    if (type === "offer" && (o.status !== "offered" || o.notified_at)) return done({ error: "nothing to send" }, 409);
    if (type === "won" && (o.status !== "accepted" || o.won_notified)) return done({ error: "nothing to send" }, 409);
    const claim = type === "offer"
      ? await sb.from("job_offers").update({ notified_at: new Date().toISOString() }).eq("id", o.id).is("notified_at", null).select("id")
      : await sb.from("job_offers").update({ won_notified: true }).eq("id", o.id).eq("won_notified", false).select("id");
    if (!claim.data || claim.data.length === 0) return done({ error: "already sent" }, 409);
    const [{ data: b }, { data: pro }] = await Promise.all([
      sb.from("bookings").select("*").eq("id", o.booking_id).maybeSingle(),
      sb.from("contractors").select("*").eq("id", o.contractor_id).maybeSingle(),
    ]);
    if (!b || !pro?.email) return done({ ok: true, sent: false });
    const msg = type === "offer" ? offerProEmail(b, o, pro) : wonProEmail(b, pro);
    // Job alert on the pro's phone, alongside the email (see pushToPro).
    const pay = type === "offer" ? offerPay(b, o, pro) : null;
    const alert = type === "offer"
      ? { title: "New job offer",
          body: [b.package, cityOf(b.address), pay != null ? `You earn $${pay}` : "", `Answer by ${clockText(o.expires_at)}`]
            .filter(Boolean).join(" · "),
          tag: `offer-${o.id}` }
      : { title: "You got the job",
          body: [b.package, `${longWeekday(b.date_iso)} ${String(b.time ?? "").replace(":00", "")}`.trim()].filter(Boolean).join(" · "),
          tag: `won-${o.id}` };
    const [sent, pushed] = await Promise.all([sendEmail(pro.email, msg.subject, msg.html), pushToPro(sb, pro.id, alert)]);
    return done({ ok: true, sent, pushed });
  }

  if (type === "counter" || type === "no_pro") {
    const flag = type === "counter" ? "counter_notified" : "no_pro_notified";
    const want = type === "counter" ? "countered" : "no_pro";
    const { data: claimed } = await sb.from("bookings").update({ [flag]: true })
      .eq("id", payload.booking_id as string).eq("status", want).eq(flag, false).select("*");
    const b = claimed?.[0];
    if (!b) return done({ error: "nothing to send" }, 409);
    if (type === "counter") {
      const msg = counterCustomerEmail(b);
      const ok = b.email ? await sendEmail(b.email, msg.subject, msg.html) : false;
      await sendEmail(COMPANY_EMAIL, `Counter times sent to ${b.first_name ?? ""} ${b.last_name ?? ""}`.trim(), msg.html);
      return done({ ok: true, customerSent: ok });
    }
    const table = `<table style="border-collapse:collapse;width:100%;">
      ${row("Name", `${b.first_name ?? ""} ${b.last_name ?? ""}`.trim())}${row("Phone", b.phone)}${row("Email", b.email)}
      ${row("Package", b.package)}${row("Address", b.address)}${pickRows(b)}
    </table>`;
    await sendEmail(COMPANY_EMAIL, `No pro for ${b.first_name ?? ""} ${b.last_name ?? ""}: follow up`.trim(),
      wrapEmail("No pro took this job", `<p style="font-size:14px;color:#3d3530;">Nobody could take the customer's times, or the customer didn't pick a counter time. Please call them.</p>${table}`));
    return done({ ok: true });
  }
  return done({ error: "unknown type" }, 400);
}

// New-booking emails to one address in 24 hours (the customer's and Levi's).
const BOOKING_EMAILS_PER_DAY = 3;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method not allowed" }), { status: 405, headers: CORS_HEADERS });
  }

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "invalid JSON" }), { status: 400, headers: CORS_HEADERS });
  }

  // portal.html calls this right after a pro accepts. Sends the customer
  // "Your Suds Monkey pro is set for <day> <time>" -- only for a booking a pro
  // really accepted, and only once (accepted_notified), so a direct POST
  // can't be used to spam.
  if (payload.type === "lead") return leadAlert(payload);
  if (payload.type === "confirm_sweep") {
    // The hourly sweep (pg_cron): please-confirm emails, then after-the-job ones.
    // Only the database's own cron job knows network_settings.sweep_secret
    // (supabase/security-fixes.sql), so nobody else can set it off.
    const sbs = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: ns } = await sbs.from("network_settings").select("sweep_secret").eq("id", 1).maybeSingle();
    const want = String((ns as { sweep_secret?: string } | null)?.sweep_secret ?? "");
    if (!want || String(payload.secret ?? "") !== want) {
      return new Response(JSON.stringify({ error: "not allowed" }), { status: 401, headers: CORS_HEADERS });
    }
    const confirm = await (await confirmSweep()).json();
    const after = await afterJobSweep().catch((e) => ({ error: String(e) }));
    return new Response(JSON.stringify({ ...confirm, after }), { headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }
  if (payload.type === "confirmed") return confirmedAlert(payload);
  if (payload.type === "route_review") return routeReview(payload);
  if (["offer", "won", "counter", "no_pro"].includes(String(payload.type))) {
    return networkAlert(String(payload.type), payload);
  }

  if (payload.type === "accepted") {
    const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: b, error: bErr } = await sb
      .from("bookings")
      .select("*")
      .eq("id", payload.booking_id as string)
      .eq("status", "accepted")
      .eq("accepted_notified", false)
      .maybeSingle();
    if (bErr || !b) {
      return new Response(JSON.stringify({ error: "nothing to send" }), { status: 404, headers: CORS_HEADERS });
    }
    const { data: offer } = await sb
      .from("job_offers")
      .select("contractors(name, company_name)")
      .eq("booking_id", b.id)
      .eq("status", "accepted")
      .maybeSingle();
    const pro = ((offer as { contractors?: { name?: string; company_name?: string } } | null)?.contractors) ?? {};
    // Claim the send first so two quick calls can't both email.
    const { data: claimed } = await sb
      .from("bookings")
      .update({ accepted_notified: true })
      .eq("id", b.id)
      .eq("accepted_notified", false)
      .select("id");
    if (!claimed || claimed.length === 0) {
      return new Response(JSON.stringify({ error: "already sent" }), { status: 409, headers: CORS_HEADERS });
    }
    const msg = acceptedCustomerEmail(b, pro);
    const ok = b.email ? await sendEmail(b.email, msg.subject, msg.html) : false;
    const proLabel = pro.company_name ? `${pro.name} (${pro.company_name})` : (pro.name ?? "a pro");
    await sendEmail(COMPANY_EMAIL, `${proLabel} accepted: ${b.first_name ?? ""} ${b.last_name ?? ""}, ${shortDay(b.date_iso)} ${b.time ?? ""}`.trim(),
      wrapEmail(`${proLabel} accepted`, `<p style="font-size:14px;color:#3d3530;">The customer was sent:</p>${msg.html}`));
    return new Response(JSON.stringify({ ok: true, customerSent: ok }), {
      status: 200,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const { email, date_iso, time, package: pkg } = payload as Record<string, string>;
  if (!email || !date_iso || !time || !pkg) {
    return new Response(JSON.stringify({ error: "missing email/date_iso/time/package" }), { status: 400, headers: CORS_HEADERS });
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  // Only a booking whose emails haven't gone out yet (booking_notified_at,
  // supabase/security-fixes.sql), so sending the same details again can't
  // re-send them.
  const { data: matches, error } = await supabase
    .from("bookings")
    .select("*")
    .eq("email", email)
    .eq("date_iso", date_iso)
    .eq("time", time)
    .eq("package", pkg)
    .is("booking_notified_at", null)
    .limit(1);

  if (error) {
    console.error("lookup failed", error);
    return new Response(JSON.stringify({ error: "lookup failed" }), { status: 500, headers: CORS_HEADERS });
  }
  if (!matches || matches.length === 0) {
    return new Response(JSON.stringify({ error: "no matching booking found" }), { status: 404, headers: CORS_HEADERS });
  }

  const booking = matches[0];
  // Claim the send first so two quick calls can't both email.
  const { data: claimedB } = await supabase
    .from("bookings")
    .update({ booking_notified_at: new Date().toISOString() })
    .eq("id", booking.id)
    .is("booking_notified_at", null)
    .select("id");
  if (!claimedB || claimedB.length === 0) {
    return new Response(JSON.stringify({ error: "already sent" }), { status: 409, headers: CORS_HEADERS });
  }
  // Cap: at most BOOKING_EMAILS_PER_DAY booking emails a day to one address,
  // so a flood of fake bookings with someone's email can't flood their inbox.
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count: recent } = await supabase
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("email", String(booking.email ?? ""))
    .gte("booking_notified_at", since);
  if ((recent ?? 0) > BOOKING_EMAILS_PER_DAY) {
    console.warn("booking email cap hit", booking.id);
    return new Response(JSON.stringify({ ok: false, skipped: "too many booking emails to this address today" }), {
      status: 429, headers: CORS_HEADERS,
    });
  }
  if (booking.status === "pending") {
    // The offer deadline counts only platform hours (8 AM-7 PM), so tell the
    // customer the actual time rather than "2 hours".
    const { data: offer } = await supabase
      .from("job_offers")
      .select("expires_at")
      .eq("booking_id", booking.id)
      .order("expires_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    booking._deadline = offer?.expires_at ?? null;
  }
  const cust = customerEmail(booking);
  const co = companyEmail(booking);

  const [custOk, coOk] = await Promise.all([
    sendEmail(booking.email, cust.subject, cust.html),
    sendEmail(COMPANY_EMAIL, co.subject, co.html),
  ]);

  return new Response(JSON.stringify({ ok: true, customerSent: custOk, companySent: coOk }), {
    status: 200,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
});
