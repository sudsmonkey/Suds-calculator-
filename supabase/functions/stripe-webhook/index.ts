// Supabase Edge Function: stripe-webhook
//
// Stripe calls this when an invoice is paid. It checks Stripe's signature,
// then stamps bookings.paid_at on the booking that invoice belongs to, so
// admin.html's card shows "Paid ✓".
//
// Stripe Dashboard → Developers → Webhooks → Add endpoint:
//   URL:    https://ykjkcegpwiqhpfcgkwro.supabase.co/functions/v1/rapid-function
//           (the live function is named stripe-webhook in the dashboard, but its
//           address is rapid-function; Stripe 404ed on /stripe-webhook, Dec 17-21)
//   Events: invoice.paid
// Then copy that endpoint's "Signing secret" (whsec_...) into the
// STRIPE_WEBHOOK_SECRET Edge Function secret.
//
// Deploy with "Verify JWT" OFF: Stripe doesn't send a Supabase token. The
// Stripe signature check below is what keeps strangers out.

const WEBHOOK_SECRET = Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const TOLERANCE_SECONDS = 300;

const enc = new TextEncoder();

function hex(buf: ArrayBuffer) {
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function sameString(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Stripe-Signature: t=1700000000,v1=abc...,v1=def...
async function validSignature(header: string, raw: string) {
  const parts = header.split(",").map((p) => p.trim());
  const t = parts.find((p) => p.startsWith("t="))?.slice(2) ?? "";
  const sigs = parts.filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!t || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > TOLERANCE_SECONDS) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const want = hex(await crypto.subtle.sign("HMAC", key, enc.encode(t + "." + raw)));
  return sigs.some((s) => sameString(s, want));
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  if (!WEBHOOK_SECRET) return new Response("STRIPE_WEBHOOK_SECRET isn't set", { status: 500 });

  const raw = await req.text();
  if (!(await validSignature(req.headers.get("stripe-signature") ?? "", raw))) {
    return new Response("Bad signature", { status: 400 });
  }

  let event: { type?: string; data?: { object?: Record<string, any> } };
  try { event = JSON.parse(raw); } catch { return new Response("Bad JSON", { status: 400 }); }

  if (event.type === "invoice.paid") {
    const inv = event.data?.object ?? {};
    const paidAt = inv.status_transitions?.paid_at
      ? new Date(inv.status_transitions.paid_at * 1000).toISOString()
      : new Date().toISOString();
    // A website booking, or a manual job Levi invoiced from admin
    // (blocked_work). Only the one holding this invoice id matches.
    for (const table of ["bookings", "blocked_work"]) {
      const res = await fetch(
        SUPABASE_URL + "/rest/v1/" + table + "?stripe_invoice_id=eq." + encodeURIComponent(String(inv.id ?? "")) + "&paid_at=is.null",
        {
          method: "PATCH",
          headers: {
            apikey: SERVICE_KEY,
            Authorization: "Bearer " + SERVICE_KEY,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ paid_at: paidAt }),
        },
      );
      // A non-2xx makes Stripe retry later, which is what we want if the
      // database hiccuped. (blocked_work without the invoice columns yet
      // answers 400: nothing there to mark.)
      if (!res.ok && !(table === "blocked_work" && res.status === 400)) {
        return new Response("Database error " + res.status, { status: 500 });
      }
    }
  }

  return new Response(JSON.stringify({ received: true }), { headers: { "Content-Type": "application/json" } });
});
