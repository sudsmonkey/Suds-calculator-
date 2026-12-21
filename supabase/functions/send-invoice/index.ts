// Supabase Edge Function: send-invoice
//
// Creates, finalizes and sends a Stripe invoice for one booking. Stripe then
// emails the customer a payment link. The Stripe secret key lives only here,
// as an Edge Function secret, and never reaches the browser.
//
// Body: { booking_id, key?, resend? }  or  { work_id, key, resend? }
//        or { backfill: true, key }
//
//   * backfill: admin key only. Fills invoice_number / invoice_pdf (from
//     Stripe) on up to 50 invoiced rows that don't have them yet. crm.html
//     calls it when it sees invoices without a number.
//
//   * work_id: a manual job Levi does himself (admin's blocked_work list).
//     Admin key only. Amount from blocked_work.amount, invoice saved there.
//
//   * From admin.html: `key` is the network admin key. Any booking can be
//     invoiced, and `resend: true` re-sends an invoice already out.
//   * From the database (supabase/stripe.sql's trigger, when a pro taps
//     Mark complete): no key. Then the booking must have job_finished_at set
//     and no invoice yet, so a stranger calling this can only cause the
//     invoice that was about to go out anyway.
//
// The amount comes from bookings.total. Everything is read and saved with
// the service role key, so the browser never writes invoice columns itself.
// A booking is "claimed" (stripe_invoice_id = 'pending') before Stripe is
// called, so a double tap or a retry can't send two invoices.
//
// Deploy with "Verify JWT" OFF (the publishable key isn't a JWT).
// Secrets: STRIPE_SECRET_KEY. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are
// provided by Supabase.

const STRIPE_SECRET_KEY = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const STRIPE_API = Deno.env.get("STRIPE_API_BASE") ?? "https://api.stripe.com/v1";
// The terms say payment is due upon completion, so the invoice is due the
// day it's sent. (Stripe needs a due date in the future, hence an hour out.)
const DUE_IN_SECONDS = 60 * 60;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

const normKey = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

// ── Supabase REST (service role) ─────────────────────────────
async function db(path: string, init: RequestInit = {}) {
  const res = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: "Bearer " + SERVICE_KEY,
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error((body && body.message) || "Database error " + res.status);
  return body;
}
// The table (bookings, or blocked_work for a manual job) is passed in on
// every call. It used to be one shared variable, which two requests at the
// same moment could switch under each other.
const patchRow = (table: string, id: string, filter: string, fields: Record<string, unknown>) =>
  db(table + "?id=eq." + encodeURIComponent(id) + filter, { method: "PATCH", body: JSON.stringify(fields) });
// Invoice number and PDF link, saved on their own so a database that hasn't
// run supabase/invoice-number.sql yet still invoices normally.
const saveExtras = (id: string, inv: { number?: string; invoice_pdf?: string } | null, table: string) =>
  inv && (inv.number || inv.invoice_pdf)
    ? db(table + "?id=eq." + encodeURIComponent(id), {
        method: "PATCH", body: JSON.stringify({ invoice_number: inv.number ?? null, invoice_pdf: inv.invoice_pdf ?? null }),
      }).catch(() => null)
    : Promise.resolve(null);

// The invoice line. With an invoice line item Levi typed (manual jobs), that
// is the line, like "Lemur" is on a website booking. Otherwise: package,
// date and add-ons. Never the pro's notes.
function lineText(pkg: string, when: string, addOns: string, desc: string) {
  const own = String(desc || "").trim().replace(/\s+/g, " ").slice(0, 300);
  if (own) return own;
  return pkg + (when ? " — " + when : "") +
    (addOns && addOns !== "None" ? " (add-ons: " + addOns + ")" : "");
}
const prettyDate = (iso: string) => {
  const d = new Date(iso + "T12:00:00Z");
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
};

// ── Stripe REST ──────────────────────────────────────────────
async function stripe(method: string, path: string, params?: Record<string, string>) {
  const headers: Record<string, string> = { Authorization: "Bearer " + STRIPE_SECRET_KEY };
  if (params) headers["Content-Type"] = "application/x-www-form-urlencoded";
  const res = await fetch(STRIPE_API + path, {
    method,
    headers,
    body: params ? new URLSearchParams(params) : undefined,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error?.message || "Stripe error " + res.status);
  return body;
}

function amountCents(total: unknown) {
  const n = parseFloat(String(total ?? "").replace(/[^0-9.]/g, ""));
  return isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!STRIPE_SECRET_KEY) return json({ error: "Stripe isn't set up yet (add the STRIPE_SECRET_KEY secret)." }, 500);

  let input: { booking_id?: string; work_id?: string; key?: string; resend?: boolean; backfill?: boolean };
  try { input = await req.json(); } catch { return json({ error: "Bad request" }, 400); }

  if (input.backfill) {
    const s = await db("network_settings?id=eq.1&select=admin_key");
    const real = normKey(s?.[0]?.admin_key);
    if (!real || real.length < 12 || normKey(input.key) !== real) return json({ error: "invalid admin key" }, 401);
    let filled = 0;
    for (const table of ["bookings", "blocked_work"]) {
      const rows = await db(table + "?select=id,stripe_invoice_id&stripe_invoice_id=not.is.null" +
        "&stripe_invoice_id=neq.pending&invoice_number=is.null&limit=50").catch(() => null);
      for (const r of rows ?? []) {
        const inv = await stripe("GET", "/invoices/" + encodeURIComponent(r.stripe_invoice_id)).catch(() => null);
        if (await saveExtras(String(r.id), inv, table)) filled++;
      }
    }
    return json({ ok: true, filled });
  }

  const isWork = !!input.work_id;
  const TABLE = isWork ? "blocked_work" : "bookings";
  const patchBooking = (rid: string, filter: string, fields: Record<string, unknown>) => patchRow(TABLE, rid, filter, fields);
  const id = String((isWork ? input.work_id : input.booking_id) ?? "");
  if (!id) return json({ error: "booking_id is required" }, 400);
  if (isWork && !input.key) return json({ error: "invalid admin key" }, 401);

  // Admin key check, compared like the SQL side (_sm_norm_code).
  let isAdmin = false;
  if (input.key) {
    const s = await db("network_settings?id=eq.1&select=admin_key");
    const real = normKey(s?.[0]?.admin_key);
    if (!real || real.length < 12 || normKey(input.key) !== real) return json({ error: "invalid admin key" }, 401);
    isAdmin = true;
  }

  const rows = await db(TABLE + "?id=eq." + encodeURIComponent(id) + "&select=*");
  const raw = rows?.[0];
  if (!raw) return json({ error: "Booking not found" }, 404);
  // A manual job, put in the same shape as a booking.
  const b = isWork ? {
    ...raw,
    first_name: raw.name, last_name: "", total: String(raw.amount ?? ""),
    date: raw.date ? prettyDate(String(raw.date)) : "",
    package: raw.job_type === "commercial" ? "Commercial window cleaning" : "Residential window cleaning",
    add_ons: "", job_finished_at: null,
  } : raw;

  // Resend: Stripe emails the same invoice again.
  if (input.resend) {
    if (!isAdmin) return json({ error: "invalid admin key" }, 401);
    if (!b.stripe_invoice_id || b.stripe_invoice_id === "pending") return json({ error: "No invoice to resend yet." }, 400);
    if (b.paid_at) return json({ error: "This invoice is already paid." }, 400);
    try {
      const inv = await stripe("POST", "/invoices/" + encodeURIComponent(b.stripe_invoice_id) + "/send");
      await patchBooking(id, "", { invoice_sent_at: new Date().toISOString(), invoice_error: null });
      await saveExtras(id, inv, TABLE);
      return json({ ok: true, resent: true, invoice_url: inv.hosted_invoice_url, invoice_id: inv.id });
    } catch (e) {
      return json({ error: (e as Error).message }, 502);
    }
  }

  if (!isAdmin && !b.job_finished_at) return json({ error: "Job isn't finished yet." }, 400);
  // Only admin gets the invoice link back: the hosted page shows the
  // customer's name, email and amount. The database trigger (no key) doesn't
  // read the reply.
  if (b.stripe_invoice_id) {
    return json(isAdmin ? { ok: true, already: true, invoice_url: b.invoice_url, invoice_id: b.stripe_invoice_id }
                        : { ok: true, already: true });
  }
  const cents = amountCents(b.total);
  if (!cents) return json({ ok: false, skipped: "No amount on this booking to invoice." }, isAdmin ? 400 : 200);
  if (!b.email) return json({ ok: false, skipped: "No email on this booking." }, isAdmin ? 400 : 200);

  // Claim it. Only one caller gets the row back.
  const claimed = await patchBooking(id, "&stripe_invoice_id=is.null", { stripe_invoice_id: "pending", invoice_error: null });
  if (!claimed?.length) return json({ ok: true, already: true });

  let draft: { id: string } | null = null;
  let finalized = false;
  try {
    const name = [b.first_name, b.last_name].filter(Boolean).join(" ");
    const when = b.date || b.date_iso || "";
    const pkg = b.package || "Window cleaning";

    // 1. Customer: reuse one with this email, or create one.
    const found = await stripe("GET", "/customers?limit=1&email=" + encodeURIComponent(b.email));
    const customer = found?.data?.[0]?.id ??
      (await stripe("POST", "/customers", { email: b.email, name, phone: b.phone || "", [isWork ? "metadata[work_id]" : "metadata[booking_id]"]: id })).id;

    // 2. Draft invoice. The line item is attached to it by id (step 3), so
    //    Stripe's "exclude pending items" default can't leave it at $0.
    draft = await stripe("POST", "/invoices", {
      customer,
      collection_method: "send_invoice",
      due_date: String(Math.floor(Date.now() / 1000) + DUE_IN_SECONDS),
      auto_advance: "false",
      description: "Due upon completion of service. Thanks for choosing Suds Monkey! Questions? Call or text (405) 882-2277.",
      [isWork ? "metadata[work_id]" : "metadata[booking_id]"]: id,
    });

    // 3. The line: package, date and add-ons. A pro's one-off add-ons
    //    (job_extras, supabase/pro-invoice.sql) are already in the total; each
    //    gets its own line and the package line is the rest.
    const addOns = String(b.add_ons || "").trim();
    let extras: { description: string; amount: number }[] = [];
    if (!isWork) {
      try {
        extras = (await db("job_extras?booking_id=eq." + encodeURIComponent(id) + "&select=description,amount&order=created_at"))
          .map((x: { description: string; amount: unknown }) => ({ description: String(x.description), amount: Math.round(Number(x.amount) * 100) }))
          .filter((x: { amount: number }) => x.amount > 0);
      } catch { extras = []; }   // table not there yet: one line, as before
    }
    const extraCents = extras.reduce((n, x) => n + x.amount, 0);
    if (extraCents >= cents) extras = [];   // the price was lowered after: keep it one line
    const mainCents = extras.length ? cents - extraCents : cents;
    await stripe("POST", "/invoiceitems", {
      customer,
      invoice: draft.id,
      amount: String(mainCents),
      currency: "usd",
      description: lineText(pkg, when, addOns, b.invoice_desc),
      [isWork ? "metadata[work_id]" : "metadata[booking_id]"]: id,
    });
    for (const x of extras) {
      await stripe("POST", "/invoiceitems", {
        customer,
        invoice: draft.id,
        amount: String(x.amount),
        currency: "usd",
        description: "Add-on: " + x.description.slice(0, 200),
        "metadata[booking_id]": id,
      });
    }

    // 4. Finalize, 5. send.
    await stripe("POST", "/invoices/" + draft.id + "/finalize", {});
    finalized = true;
    const sent = await stripe("POST", "/invoices/" + draft.id + "/send");

    await patchBooking(id, "", {
      stripe_invoice_id: sent.id,
      invoice_url: sent.hosted_invoice_url,
      invoice_sent_at: new Date().toISOString(),
      invoice_error: null,
    });
    await saveExtras(id, sent, TABLE);
    return json(isAdmin ? { ok: true, invoice_url: sent.hosted_invoice_url, invoice_id: sent.id } : { ok: true });
  } catch (e) {
    const msg = (e as Error).message;
    // A draft that never got finalized is thrown away so it can't be sent by
    // mistake from the Stripe dashboard. A finalized one is kept: it's real.
    if (draft && !finalized) await stripe("DELETE", "/invoices/" + draft.id).catch(() => {});
    if (draft && finalized) {
      // Finalized but the send failed: keep the invoice on the booking so
      // admin's Resend can send it, rather than making a second one.
      const inv = await stripe("GET", "/invoices/" + draft.id).catch(() => null);
      await patchBooking(id, "", {
        stripe_invoice_id: draft.id, invoice_url: inv?.hosted_invoice_url ?? null, invoice_error: msg,
      }).catch(() => {});
      await saveExtras(id, inv, TABLE);
      return json({ error: msg + " (the invoice was made; tap Resend to send it)" }, 502);
    }
    // Free the claim so it can be tried again from admin.
    await patchBooking(id, "&stripe_invoice_id=eq.pending", { stripe_invoice_id: null, invoice_error: msg }).catch(() => {});
    return json({ error: msg }, 502);
  }
});
