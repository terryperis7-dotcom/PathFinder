/* GENERATED FILE — do not edit.
 *
 * `pay` with everything it needs already inside it, so it can be deployed
 * with the CLI *or* pasted into the Supabase dashboard editor without losing
 * `../_shared/`. Regenerate with:  npm run build:functions
 *
 * The readable source is supabase/functions/pay/index.ts plus
 * supabase/functions/_shared/*.ts — change those, not this.
 */


import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

/* ======== from _shared/http.ts ======== */
/* CORS + JSON, in one place, so five functions cannot disagree about them. */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function preflight(req: Request): Response | null {
  return req.method === "OPTIONS" ? new Response("ok", { headers: CORS }) : null;
}

/** Plain, non-secret text (Daraja's callback expects a JSON envelope, not this). */
function text(body: string, status = 200): Response {
  return new Response(body, { status, headers: { ...CORS, "Content-Type": "text/plain", "Cache-Control": "no-store" } });
}

/* ======== from _shared/supa.ts ======== */
/* Boots a Supabase client inside an edge function.
 *
 * Two clients exist and they are not interchangeable:
 *
 *   admin     service_role key — bypasses RLS, can write `payments`. Never leaves
 *             the function.
 *   asUser    the caller's own JWT — RLS applies, so it can only read what that
 *             learner or tutor may read.
 */

function serviceKey(): string {
  /* Supabase injects this into every function; the older name is kept for
     projects created before the rename. */
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SERVICE_ROLE_KEY") || "";
}

function admin(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const key = serviceKey();
  if (!url || !key) throw new Error("The function is missing SUPABASE_URL or the service role key");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function userClient(jwt: string): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
  if (!url || !anon) throw new Error("The function is missing SUPABASE_URL or the anon key");
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + jwt } },
  });
}

function bearer(req: Request): string {
  const h = req.headers.get("Authorization") || "";
  return h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : "";
}

/** The caller, or null. Uses the auth server, so a forged JWT cannot pass. */
async function caller(req: Request): Promise<{ id: string; email?: string } | null> {
  const jwt = bearer(req);
  if (!jwt) return null;
  const { data, error } = await admin().auth.getUser(jwt);
  if (error || !data?.user) return null;
  return { id: data.user.id, email: data.user.email };
}

/* ======== from _shared/daraja.ts ======== */
/* Daraja (Safaricom M-Pesa) — the parts that can be tested without a phone.
 *
 * Everything here is pure or nearly pure on purpose: the timestamp, the password,
 * the phone normaliser and the response mapping are where a payment integration
 * usually breaks, and they are the parts a unit test can pin.
 *
 * Secrets come from the function environment (Supabase → Edge Functions →
 * Secrets), never from the browser and never from this repository:
 *
 *   MPESA_ENV              sandbox | production
 *   MPESA_CONSUMER_KEY     Daraja app key
 *   MPESA_CONSUMER_SECRET  Daraja app secret
 *   MPESA_SHORTCODE        paybill / till (sandbox: 174379)
 *   MPESA_PASSKEY          the STK passkey for that shortcode
 *   MPESA_CALLBACK_URL     https://<project>.supabase.co/functions/v1/pay  (optional)
 *   MPESA_CALLBACK_TOKEN   a random string added to the callback URL (?t=…)
 *   MPESA_TRANSACTION_TYPE PayBill (default) | TillNumber
 */

type Env = "sandbox" | "production";

interface StkRequest {
  msisdn: string;
  amount: number;
  accountReference: string;
  description: string;
  callbackUrl: string;
}

interface StkResponse {
  MerchantRequestID?: string;
  CheckoutRequestID?: string;
  ResponseCode?: string;
  ResponseDescription?: string;
  CustomerMessage?: string;
  errorMessage?: string;
  errorCode?: string;
}

interface StkQueryResponse {
  ResponseCode?: string;
  ResponseDescription?: string;
  ResultCode?: string;
  ResultDesc?: string;
  errorMessage?: string;
}

function env(name: string, fallback = ""): string {
  const v = Deno.env.get(name);
  return v === undefined || v === null || v === "" ? fallback : v;
}

function mode(): Env {
  return env("MPESA_ENV", "sandbox").toLowerCase() === "production" ? "production" : "sandbox";
}

function baseUrl(m: Env = mode()): string {
  return m === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke";
}

/** True when every secret the STK push needs is present. Never returns them.
 *
 * The last check is on the *address*, not on the secret that may have set it.
 * It used to be `env("MPESA_CALLBACK_URL")`, which made the documented setup —
 * "delete MPESA_CALLBACK_URL and the address is derived from SUPABASE_URL" —
 * report the deployment as unconfigured, so a learner who had done everything
 * right was told M-Pesa was switched off. A derived address is configured. */
function configured(): boolean {
  return Boolean(
    env("MPESA_CONSUMER_KEY") &&
      env("MPESA_CONSUMER_SECRET") &&
      env("MPESA_SHORTCODE") &&
      env("MPESA_PASSKEY") &&
      callbackAddress().ok,
  );
}

/** Which secret is missing — for the setup screen, and only the name. */
function missing(): string[] {
  const out = [
    ["MPESA_CONSUMER_KEY", env("MPESA_CONSUMER_KEY")],
    ["MPESA_CONSUMER_SECRET", env("MPESA_CONSUMER_SECRET")],
    ["MPESA_SHORTCODE", env("MPESA_SHORTCODE")],
    ["MPESA_PASSKEY", env("MPESA_PASSKEY")],
  ]
    .filter(([, v]) => !v)
    .map(([k]) => k as string);
  /* The callback address is often left unset — every Supabase project already
     knows its own URL, so it is derived. What is still a deployment fault is an
     address Safaricom cannot call (http, localhost, a port, a query string), and
     that is named here like a missing secret so the console can say so. */
  if (!callbackAddress().ok) out.push("MPESA_CALLBACK_URL");
  return out;
}

/* Nairobi is UTC+3 all year and observes no daylight saving, so a fixed offset is
   correct and avoids depending on a timezone database inside the edge runtime. */
function nairobiTimestamp(at: Date = new Date()): string {
  const d = new Date(at.getTime() + 3 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    d.getUTCFullYear().toString() +
    p(d.getUTCMonth() + 1) +
    p(d.getUTCDate()) +
    p(d.getUTCHours()) +
    p(d.getUTCMinutes()) +
    p(d.getUTCSeconds())
  );
}

/** base64(shortcode + passkey + timestamp) — Daraja's STK password. */
function stkPassword(shortcode: string, passkey: string, timestamp: string): string {
  return btoa(shortcode + passkey + timestamp);
}

/* ---------- the callback address ----------
 * Safaricom POSTs the result of a prompt to a URL this project gives it, and it
 * is fussy: https only, a public host, no port, no query string, and short. Its
 * own refusal is one line — "Bad Request - Invalid CallBackURL" — which says
 * nothing about which rule was broken or what the URL even was. So the rules are
 * checked here, in one place, and the reason is a sentence a person can act on.
 *
 * It also derives the URL when the secret is missing: every Supabase project
 * already has SUPABASE_URL, and the callback is always the mpesa-callback
 * function, so there is nothing for anybody to type unless they want to.
 *
 * The token goes in the PATH, not a query string: a project that never set
 * MPESA_CALLBACK_URL used to send an empty address, and a URL with ?t=… is one
 * more thing Daraja can decide it does not like. mpesa-callback accepts either.
 */
interface CallbackAddress {
  ok: boolean;
  url: string;
  why?: string;
}

/* The address Safaricom is told to call: the one function, `pay`.
   It says nothing about M-Pesa on purpose — Daraja answers an address it dislikes
   with the same eleven words for every cause, so the only part of the URL we
   control is kept as plain as it can be. */
const CALLBACK_PATH = "/functions/v1/pay";
const CALLBACK_MAX = 255; /* Daraja's own limit; the token is 32 chars */

/** true for a host Safaricom could never reach (localhost, a bare IP, no dot) */
function unreachable(host: string): boolean {
  const h = host.toLowerCase();
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost") || h === "[::1]" || h === "::1") return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) {
    /* a bare IPv4: private ranges and loopback are certainly unreachable, and a
       public one is not a thing a Supabase project is served from */
    const p = h.split(".").map((n) => Number(n));
    if (p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 192 && p[1] === 168)) return true;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    return true;
  }
  if (h === "0.0.0.0" || h.endsWith(".local") || h.endsWith(".test") || h.endsWith(".internal")) return true;
  return !/\./.test(h);
}

/**
 * The address to hand Safaricom. `base` and `token` are injectable so the rules
 * can be tested without the environment; in the functions they come from the
 * secrets, with SUPABASE_URL as the fallback.
 */
function callbackAddress(opts: {
  base?: string;
  token?: string;
  supabaseUrl?: string;
} = {}): CallbackAddress {
  const token = (opts.token ?? env("MPESA_CALLBACK_TOKEN")).trim();
  const given = (opts.base ?? env("MPESA_CALLBACK_URL")).trim();
  const project = (opts.supabaseUrl ?? env("SUPABASE_URL")).trim().replace(/\/+$/, "");
  const base = given || (project ? project + CALLBACK_PATH : "");

  if (!base) {
    return {
      ok: false,
      url: "",
      why:
        "This project has no callback address for M-Pesa and none could be derived — SUPABASE_URL is not set. Leave MPESA_CALLBACK_URL unset and it is built from SUPABASE_URL automatically.",
    };
  }

  let u: URL;
  try {
    u = new URL(base);
  } catch {
    return { ok: false, url: base, why: `MPESA_CALLBACK_URL is not a web address: ${base}` };
  }

  if (u.protocol !== "https:") {
    return {
      ok: false,
      url: base,
      why: `M-Pesa will only call an https address, and MPESA_CALLBACK_URL is "${base}". Clear that secret and the address is https://<your-project>.supabase.co/functions/v1/pay automatically.`,
    };
  }
  if (u.port && u.port !== "443") {
    return { ok: false, url: base, why: `M-Pesa will not call a port, and MPESA_CALLBACK_URL is "${base}" with :${u.port} in it. Clear that secret and the address is built from SUPABASE_URL automatically.` };
  }
  if (unreachable(u.hostname)) {
    return {
      ok: false,
      url: base,
      why: `M-Pesa cannot reach ${u.hostname} from outside your machine, and MPESA_CALLBACK_URL is "${base}". Clear that secret and the address is built from SUPABASE_URL automatically.`,
    };
  }
  if (u.search) {
    return {
      ok: false,
      url: base,
      why: `M-Pesa rejects a callback address with a query string, and MPESA_CALLBACK_URL is "${base}" — the "${u.search}" at the end is the problem. Clear that secret and the token goes in the path instead, which the app does for you.`,
    };
  }

  const url = token ? `${base.replace(/\/+$/, "")}/${encodeURIComponent(token)}` : base;
  if (url.length > CALLBACK_MAX) {
    return { ok: false, url, why: `That callback address is ${url.length} characters; M-Pesa accepts up to ${CALLBACK_MAX}.` };
  }
  return { ok: true, url };
}

/**
 * Kenyan mobile numbers, the way people actually type them:
 *   0712 345 678 · 712345678 · +254712345678 · 254-712-345-678 · 0110 000 000
 * Returns 2547XXXXXXXX / 2541XXXXXXXX (Safaricom), or null.
 */
function normaliseMsisdn(raw: string): string | null {
  const digits = String(raw || "").replace(/[^\d]/g, "");
  let n = "";
  if (/^0(7|1)\d{8}$/.test(digits)) n = "254" + digits.slice(1);
  else if (/^(7|1)\d{8}$/.test(digits)) n = "254" + digits;
  else if (/^254(7|1)\d{8}$/.test(digits)) n = digits;
  else if (/^00254(7|1)\d{8}$/.test(digits)) n = digits.slice(2);
  if (!n) return null;
  return n;
}

/** 2547•••678 — what the database keeps. */
function maskMsisdn(msisdn: string): string {
  const n = String(msisdn || "");
  if (n.length < 9) return "•••";
  return n.slice(0, 4) + "•••" + n.slice(-3);
}

/** Daraja's STK callback, flattened into the six fields we store. */
function readCallback(body: unknown): {
  checkoutRequestId: string;
  merchantRequestId: string;
  resultCode: number;
  resultDesc: string;
  receipt: string | null;
  amount: number | null;
  msisdn: string | null;
} {
  const b = (body || {}) as Record<string, unknown>;
  const cb = ((b.Body as Record<string, unknown>)?.stkCallback || b.stkCallback || {}) as Record<string, unknown>;
  const meta = (cb.CallbackMetadata as Record<string, unknown>)?.Item as Array<Record<string, unknown>> | undefined;
  const pick = (name: string): string | number | null => {
    if (!Array.isArray(meta)) return null;
    const hit = meta.find((i) => i && i.Name === name);
    return hit && hit.Value !== undefined ? (hit.Value as string | number) : null;
  };
  const amount = pick("Amount");
  const phone = pick("PhoneNumber");
  return {
    checkoutRequestId: String(cb.CheckoutRequestID || ""),
    merchantRequestId: String(cb.MerchantRequestID || ""),
    resultCode: Number(cb.ResultCode ?? -1),
    resultDesc: String(cb.ResultDesc || ""),
    receipt: pick("MpesaReceiptNumber") ? String(pick("MpesaReceiptNumber")) : null,
    amount: amount === null ? null : Number(amount),
    msisdn: phone === null ? null : String(phone),
  };
}

/** Daraja result codes worth naming in the UI. Anything else is "failed". */
function stateFor(resultCode: number): "success" | "cancelled" | "timeout" | "failed" {
  if (resultCode === 0) return "success";
  if (resultCode === 1032) return "cancelled"; // user pressed cancel on the prompt
  if (resultCode === 1037) return "timeout"; // no response on the handset
  if (resultCode === 1034) return "timeout"; // handset unreachable / SIM off
  return "failed";
}

/** The words a learner reads next to each state. No jargon, no blame. */
function humanState(state: string, desc?: string | null): string {
  switch (state) {
    case "success":
      return "Paid. The receipt is on the session card.";
    case "cancelled":
      return "You cancelled the M-Pesa prompt. Nothing was charged — you can try again.";
    case "timeout":
      return "The prompt was not answered in time. Nothing was charged.";
    case "failed":
      return (desc && String(desc).slice(0, 140)) || "Safaricom did not complete the payment. Nothing was charged.";
    case "sent":
      return "Prompt sent. Enter your M-Pesa PIN on the phone.";
    default:
      return "Waiting for Safaricom.";
  }
}

/* ---------- network ---------- */

let tokenCache: { token: string; expires: number } | null = null;

async function accessToken(fetchImpl: typeof fetch = fetch, now: () => number = Date.now): Promise<string> {
  if (tokenCache && tokenCache.expires > now() + 30_000) return tokenCache.token;
  const key = env("MPESA_CONSUMER_KEY");
  const secret = env("MPESA_CONSUMER_SECRET");
  if (!key || !secret) throw new Error("M-Pesa is not configured (consumer key/secret missing)");
  const r = await fetchImpl(`${baseUrl()}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: "Basic " + btoa(`${key}:${secret}`) },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    throw new Error(j.errorMessage || j.error_description || `Daraja auth failed (${r.status})`);
  }
  const ttl = Number(j.expires_in || 3599) * 1000;
  tokenCache = { token: j.access_token as string, expires: now() + ttl };
  return tokenCache.token;
}

/** Test hook: forget a cached token. */
function resetTokenCache(): void {
  tokenCache = null;
}

async function stkPush(req: StkRequest, fetchImpl: typeof fetch = fetch): Promise<StkResponse> {
  const shortcode = env("MPESA_SHORTCODE");
  const passkey = env("MPESA_PASSKEY");
  const timestamp = nairobiTimestamp();
  const token = await accessToken(fetchImpl);
  const bolt = env("MPESA_TRANSACTION_TYPE", "PayBill") === "TillNumber" ? "CustomerBuyGoodsOnline" : "CustomerPayBillOnline";
  const payload = {
    BusinessShortCode: shortcode,
    Password: stkPassword(shortcode, passkey, timestamp),
    Timestamp: timestamp,
    TransactionType: bolt,
    Amount: Math.round(req.amount),
    PartyA: req.msisdn,
    PartyB: shortcode,
    PhoneNumber: req.msisdn,
    CallBackURL: req.callbackUrl,
    AccountReference: req.accountReference.slice(0, 12),
    TransactionDesc: req.description.slice(0, 60),
  };
  const r = await fetchImpl(`${baseUrl()}/mpesa/stkpush/v1/processrequest`, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const j = (await r.json().catch(() => ({}))) as StkResponse;
  if (!r.ok || (j.ResponseCode && j.ResponseCode !== "0")) {
    const said = j.errorMessage || j.ResponseDescription || j.CustomerMessage || `STK push failed (${r.status})`;
    /* "Bad Request - Invalid CallBackURL" is Safaricom telling us nothing. Name
       the address we sent and the rule it broke, so the console can be fixed
       without reading the function's logs. */
    if (/callback/i.test(said)) {
      throw new Error(
        `${said} — this project sent ${req.callbackUrl || "(an empty address)"}. ` +
          "Fix MPESA_CALLBACK_URL, or delete it so the address is https://<your-project>.supabase.co/functions/v1/pay: " +
          "https only, a public host, no port, no query string.",
      );
    }
    throw new Error(said);
  }
  return j;
}

async function stkQuery(checkoutRequestId: string, fetchImpl: typeof fetch = fetch): Promise<StkQueryResponse> {
  const shortcode = env("MPESA_SHORTCODE");
  const passkey = env("MPESA_PASSKEY");
  const timestamp = nairobiTimestamp();
  const token = await accessToken(fetchImpl);
  const r = await fetchImpl(`${baseUrl()}/mpesa/stkpushquery/v1/query`, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: stkPassword(shortcode, passkey, timestamp),
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestId,
    }),
  });
  return (await r.json().catch(() => ({}))) as StkQueryResponse;
}

/* ======== from _shared/rules.ts ======== */
/* The rules of a payment, as pure functions so they can be tested without
 * Safaricom, a phone or a database. The server decides all of these; the browser
 * is only ever asked for a booking id and a phone number. */

interface BookingRow {
  id: number;
  learner_id: string;
  tutor_id: string | null;
  subject: string | null;
  status: string;
  /** agreed length, set by the tutor when confirming */
  minutes?: number | null;
  /** minutes added by an extension */
  extra_minutes?: number | null;
  /** the timer — both are null until a session actually runs */
  started_at?: string | null;
  ended_at?: string | null;
}

/** One slot at the tutor's published rate. The rate is a database column with a
 *  350–600 check constraint; this is the last line of defence on the amount. */
function amountForRate(rateKes: number | string | null | undefined): number {
  const n = Math.round(Number(rateKes));
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n < 10) return 0; // a "rate" of 1–9 KES is a data bug, not a price
  return Math.min(n, 100000);
}

/* ---------- the session timer ----------
 * The page runs a countdown, but neither the clock nor the price is trusted from
 * the browser: the timestamps live in the database and the amount is derived
 * here. A session that never ran is one whole slot. */

const PF_SESSION_MIN = 15;
const PF_SESSION_MAX = 240;

/** The agreed length, clamped. A missing or wild value means one hour. */
function agreedMinutes(minutes: number | string | null | undefined): number {
  const n = Math.round(Number(minutes));
  if (!Number.isFinite(n) || n <= 0) return 60;
  return Math.min(PF_SESSION_MAX, Math.max(PF_SESSION_MIN, n));
}

/** Minutes actually used, from the two timestamps. 0 when it never started. */
function usedMinutes(row: Pick<BookingRow, "started_at" | "ended_at"> | null | undefined): number {
  if (!row || !row.started_at || !row.ended_at) return 0;
  const a = Date.parse(String(row.started_at));
  const b = Date.parse(String(row.ended_at));
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0;
  return Math.round((b - a) / 60000);
}

/** Is the clock running right now? */
function running(row: Pick<BookingRow, "started_at" | "ended_at"> | null | undefined): boolean {
  return Boolean(row && row.started_at && !row.ended_at);
}

/** What the learner owes.
 *
 *  rate_kes is an hourly rate, so the price is rate × minutes used / 60, rounded
 *  to the nearest 10 KES with a 10 KES floor. A session that never ran is billed
 *  at its agreed length: that is the slot the tutor set aside.
 *
 *  The minutes billed are capped at (agreed + extensions + a 15 minute grace),
 *  so a tab left open overnight cannot turn into a bill nobody agreed to.
 */
const PF_SESSION_GRACE = 15;

function amountForSession(
  rateKes: number | string | null | undefined,
  agreed: number | string | null | undefined,
  extra: number | string | null | undefined,
  used: number | string | null | undefined,
  started: boolean,
  /* the figure both people signed off in the lesson room, if there is one */
  agreedAmount?: number | string | null,
): number {
  const rate = amountForRate(rateKes);
  if (!rate) return 0;
  const pinned = Math.round(Number(agreedAmount) || 0);
  if (pinned > 0) return Math.max(10, Math.min(100000, pinned));
  const a = agreedMinutes(agreed);
  const x = Math.max(0, Math.min(PF_SESSION_MAX, Math.round(Number(extra)) || 0));
  const u = Math.max(0, Math.round(Number(used)) || 0);
  /* never started: the slot the tutor set aside is owed.
     started and stopped inside a minute: one minute, not a whole hour. */
  const billed = started ? Math.min(Math.max(u, 1), a + x + PF_SESSION_GRACE) : a;
  const raw = (rate * billed) / 60;
  return Math.max(10, Math.min(100000, Math.round(raw / 10) * 10));
}

/** Daraja allows 12 characters; the booking id makes it unmistakable. */
function referenceFor(bookingId: number | string): string {
  return ("PF" + String(bookingId).replace(/[^\d]/g, "")).slice(0, 12);
}

/** What the tutor sees on their M-Pesa statement. */
function descriptionFor(subject: string | null | undefined): string {
  const s = String(subject || "session").replace(/[^\w\s&/-]/g, "").trim().slice(0, 40);
  return ("PathFinder " + s).slice(0, 60);
}

/* ---------- the lifecycle ----------
 * One vocabulary for the whole system. The browser mirrors these names in
 * assets/js/session.js; nothing anywhere else compares a raw status string.
 *
 *   Requested → Confirmed → Running → Ended → Paid → Completed
 *                    ↘ Declined        ↘ Cancelled (before Running)
 */
const PHASES = ["Requested", "Confirmed", "Running", "Ended", "Paid", "Completed"] as const;
type Phase = (typeof PHASES)[number];
const CLOSED = ["Declined", "Cancelled"] as const;

/** Transitions a human is allowed to make, and who may make them. */
const TRANSITIONS: Record<string, { to: string; by: "learner" | "tutor" | "both" | "system" }[]> = {
  Requested: [
    { to: "Confirmed", by: "tutor" },
    { to: "Declined", by: "tutor" },
    { to: "Cancelled", by: "learner" }
  ],
  Confirmed: [
    { to: "Running", by: "both" },
    /* the tutor can record a session as finished without running the clock:
       it is then billed at the agreed length */
    { to: "Ended", by: "both" },
    { to: "Cancelled", by: "both" }
  ],
  Running: [
    { to: "Ended", by: "both" },
    { to: "Cancelled", by: "both" }
  ],
  Ended: [
    { to: "Paid", by: "system" },
    { to: "Completed", by: "tutor" }
  ],
  Paid: [{ to: "Completed", by: "tutor" }],
  Completed: [],
  Declined: [],
  Cancelled: []
};

function phaseOf(status: string | null | undefined): string {
  const s = String(status || "Requested");
  return (PHASES as readonly string[]).includes(s) || (CLOSED as readonly string[]).includes(s) ? s : "Requested";
}
/** Has the tutor accepted it? True for every phase from Confirmed onwards. */
function isConfirmed(status: string | null | undefined): boolean {
  return ["Confirmed", "Running", "Ended", "Paid", "Completed"].includes(phaseOf(status));
}
function isFinished(status: string | null | undefined): boolean {
  return ["Ended", "Paid", "Completed"].includes(phaseOf(status));
}
function isPaid(status: string | null | undefined): boolean {
  return ["Paid", "Completed"].includes(phaseOf(status));
}
function isOpen(status: string | null | undefined): boolean {
  return ["Requested", "Confirmed", "Running"].includes(phaseOf(status));
}

/** May this actor move the session to `to`? `actor` is a role, not a mood. */
function canTransition(
  status: string | null | undefined,
  to: string,
  actor: "learner" | "tutor" | "admin" | "system"
): { ok: boolean; why?: string } {
  const from = phaseOf(status);
  const allowed = TRANSITIONS[from] || [];
  if (!allowed.length) return { ok: false, why: `A ${from.toLowerCase()} session cannot change.` };
  const hit = allowed.find((t) => t.to === to);
  if (!hit) return { ok: false, why: `A ${from.toLowerCase()} session cannot become ${to.toLowerCase()}.` };
  if (actor === "admin" || actor === "system") return { ok: true };
  if (hit.by !== "both" && hit.by !== actor)
    return { ok: false, why: `Only the ${hit.by} can ${to.toLowerCase()} this session.` };
  return { ok: true };
}

type PayCheck = { ok: boolean; why?: string };

/** Only the learner on that booking may pay — and now they pay first.
 *
 * The money used to be collected after the lesson, from the learner straight to
 * the tutor. PathFinder collects it instead: the learner pays the slot price
 * when the tutor confirms, the room refuses to open until it is paid, and the
 * tutor is paid out by the admin at the end of the week. So the gate is no
 * longer "has it ended" but "has the tutor accepted it and is it still owed".
 *
 * Paying after the lesson is still allowed: a lesson that somehow ran unpaid, or
 * that ran long and was signed off in the room, must still be settleable. */
function canPay(booking: BookingRow | null, userId: string, alreadyPaid: boolean): PayCheck {
  if (!booking) return { ok: false, why: "That session does not exist." };
  if (booking.learner_id !== userId) return { ok: false, why: "Only the learner on this session can pay for it." };
  if (alreadyPaid || isPaid(booking.status)) return { ok: false, why: "This session is already paid for." };
  const phase = phaseOf(booking.status);
  if (phase === "Requested")
    return {
      ok: false,
      why: "The tutor has not confirmed this session yet. You pay once they accept, and before the room opens."
    };
  if (phase === "Declined" || phase === "Cancelled" || phase === "Completed")
    return { ok: false, why: "This session is " + phase.toLowerCase() + ", so there is nothing to pay." };
  if (!booking.tutor_id) return { ok: false, why: "This session has no tutor record to pay." };
  return { ok: true };
}

/* There used to be an attempt limit here — three prompts in ten minutes — and it
   was removed on request: a learner whose prompt timed out, or who mistyped their
   number twice, was locked out of paying for their own lesson by their own good
   behaviour. What actually stops a double charge is the database: one `success`
   row per booking (`payments_paid_once`), and Safaricom's own prompt. */

/* The whole M-Pesa integration: ONE function, ONE address, ONE deploy.
 *
 *   https://<project>.supabase.co/functions/v1/pay
 *
 * Everything the money path needs is behind that single URL, because five
 * functions in five folders meant five deploys, five URLs, a callback named one
 * thing while the code said another, and — when a shared folder did not travel
 * with a deploy — a bare 502 with an empty log. One function cannot be
 * mismatched with itself.
 *
 * What arrives here, and what happens:
 *
 *   GET  /pay                          → is payment switched on? (no secrets in
 *                                        the answer, and the callback address in
 *                                        use, which is the thing that goes wrong)
 *   GET  /pay?checkout=ws_CO_…         → has this one gone through yet?
 *   POST /pay  {booking_id, phone}     → put an M-Pesa prompt on a phone
 *   POST /pay  {phone, test:true}      → the same, for KES 1 and no session
 *   POST /pay  {op:"status", …}        → the same question as the GET, by POST
 *   POST /pay  {Body:{stkCallback}}    → Safaricom calling back. Recognised by
 *                                        its own shape, never by the caller
 *
 * Because Safaricom cannot present a Supabase JWT, the platform must not demand
 * one (`verify_jwt = false` in supabase/config.toml). The function therefore
 * proves identity itself for every path a person uses, exactly as strictly as
 * before: `caller(req)` validates the browser's token against Supabase Auth, and
 * the callback path is guarded by the deposit it came with — a matching
 * CheckoutRequestID and a matching amount, or it is recorded as a failure.
 *
 * No amount is ever taken from the request. The price is computed from the
 * tutor's stored rate and the session's own timestamps.
 */




/* Daraja's expected envelope. Every callback answer is this, so Safaricom stops
   retrying; a non-200 would make it try for hours. */
const ACCEPTED = { ResultCode: 0, ResultDesc: "Accepted" };
const SELF = "pay";

/* ---------- "is payment switched on here?" ---------- */
function health() {
  const cb = callbackAddress();
  const shortcode = env("MPESA_SHORTCODE");
  return json({
    function: SELF,
    configured: configured(),
    mode: mode(),
    callback: { ok: cb.ok, url: cb.url, why: cb.why || null },
    shortcode_tail: shortcode ? shortcode.slice(-4) : "",
    missing: missing(),
    currency: "KES",
  });
}

/* ---------- has it gone through yet? ----------
   Reads only a payment the caller is entitled to see, and — if it is still
   pending and Safaricom has had time to answer — asks Daraja directly, so a
   callback that never arrived does not leave a payment stuck forever. */
async function status(who: { id: string }, checkoutRequestId: string) {
  const id = String(checkoutRequestId || "").slice(0, 80);
  if (!id) return json({ error: "Which payment?" }, 400);

  const db = admin();
  const { data: row } = await db
    .from("payments")
    .select(
      "id, learner_id, tutor_id, amount_kes, status, mpesa_receipt, result_desc, checkout_request_id, created_at",
    )
    .eq("checkout_request_id", id)
    .maybeSingle();
  if (!row) return json({ error: "No such payment" }, 404);

  /* the function reads with the service key, so it must not become a way to see
     somebody else's money */
  let mine = row.learner_id === who.id;
  if (!mine && row.tutor_id) {
    const { data: t } = await db.from("tutor_profiles").select("profile_id").eq(
      "id",
      row.tutor_id,
    ).maybeSingle();
    mine = Boolean(t && t.profile_id === who.id);
  }
  if (!mine) {
    const { data: p } = await db.from("profiles").select("role").eq(
      "id",
      who.id,
    ).maybeSingle();
    mine = p?.role === "admin";
  }
  if (!mine) return json({ error: "No such payment" }, 404);

  const ageSeconds = (Date.now() - new Date(row.created_at).getTime()) / 1000;
  if (
    (row.status === "pending" || row.status === "sent") && configured() &&
    serviceKey() && ageSeconds > 8
  ) {
    try {
      const q = await stkQuery(id);
      const code = Number(q.ResultCode ?? NaN);
      if (Number.isFinite(code)) {
        const state = stateFor(code);
        await db
          .from("payments")
          .update({
            status: state,
            result_code: code,
            result_desc: q.ResultDesc
              ? String(q.ResultDesc).slice(0, 240)
              : row.result_desc,
          })
          .eq("id", row.id)
          .neq("status", "success");
        row.status = state;
        row.result_desc = q.ResultDesc || row.result_desc;
      }
    } catch {
      /* Daraja not answering is not an error for the page; it keeps waiting */
    }
  }

  return json({
    status: row.status,
    receipt: row.mpesa_receipt,
    amount_kes: row.amount_kes,
    message: humanState(row.status, row.result_desc),
  });
}

/* ---------- putting a prompt on a phone ----------
   The browser sends two things: which session, and which number. Everything that
   decides money is read from the database here. A tampered request can only
   change which of the learner's own confirmed sessions is being paid for. */
async function start(
  who: { id: string },
  body: { booking_id?: unknown; phone?: unknown; test?: unknown },
) {
  if (!configured()) {
    return json({
      error: "M-Pesa is not configured on this deployment",
      code: "not_configured",
      missing: missing(),
    }, 501);
  }

  const msisdn = normaliseMsisdn(String(body.phone || ""));
  if (!msisdn) {
    return json({
      error: "Enter a Safaricom number, for example 0712 345 678",
      code: "bad_phone",
    }, 400);
  }

  /* ---- the KES 1 connection test: one shilling, no session ---- */
  if (body.test === true) {
    const db = admin();
    const masked = maskMsisdn(msisdn);
    const amount = 1;
    const { data: row, error: insErr } = await db
      .from("payments")
      .insert({
        booking_id: null,
        learner_id: who.id,
        tutor_id: null,
        amount_kes: amount,
        msisdn_masked: masked,
        status: "pending",
        note: "live test of the Daraja connection",
      })
      .select("id")
      .single();
    if (insErr || !row) {
      return json({
        error: "Could not record the test payment",
        code: "db_error",
      }, 500);
    }

    const cb = callbackAddress();
    if (!cb.ok) {
      await db.from("payments").update({
        status: "failed",
        result_desc: String(cb.why || "").slice(0, 240),
      }).eq("id", row.id);
      return json({ error: cb.why, code: "callback_url" }, 500);
    }
    try {
      const res = await stkPush({
        msisdn,
        amount,
        accountReference: "PFTEST",
        description: "PathFinder connection test",
        callbackUrl: cb.url,
      });
      const id = res.CheckoutRequestID || "";
      if (!id) throw new Error("Safaricom did not return a checkout id");
      await db
        .from("payments")
        .update({
          status: "sent",
          checkout_request_id: id,
          merchant_request_id: res.MerchantRequestID || null,
        })
        .eq("id", row.id);
      return json({
        ok: true,
        test: true,
        amount,
        masked,
        checkout_request_id: id,
        message: "KES 1 prompt sent",
      });
    } catch (e) {
      const why = String((e as Error).message || e);
      console.error("pay: the test prompt was refused", {
        payment_id: row.id,
        amount,
        error: why,
      });
      await db.from("payments").update({
        status: "failed",
        result_desc: why.slice(0, 240),
      }).eq("id", row.id);
      return json({ error: why, code: "daraja_error" }, 502);
    }
  }

  /* ---- a real session ---- */
  const bookingId = Number(body.booking_id);
  if (!Number.isInteger(bookingId) || bookingId < 1) {
    return json({ error: "Which session?", code: "bad_booking" }, 400);
  }

  const db = admin();
  const { data: booking, error: bErr } = await db
    .from("bookings")
    .select(
      "id, learner_id, tutor_id, subject, status, minutes, extra_minutes, started_at, ended_at, fee_kes",
    )
    .eq("id", bookingId)
    .maybeSingle<BookingRow>();
  if (bErr) {
    return json(
      { error: "Could not read that session", code: "db_error" },
      500,
    );
  }

  /* an already-successful payment wins over everything else it might be */
  const { data: paid } = await db
    .from("payments")
    .select("id, mpesa_receipt, status")
    .eq("booking_id", bookingId)
    .eq("status", "success")
    .maybeSingle();

  const check = canPay(booking ?? null, who.id, Boolean(paid));
  if (!check.ok) {
    return json(
      { error: check.why, code: "not_payable", paid: paid || null },
      409,
    );
  }

  const { data: tutor, error: tErr } = await db
    .from("tutor_profiles")
    .select("id, rate_kes, suspended")
    .eq("id", booking!.tutor_id)
    .maybeSingle();
  if (tErr || !tutor) {
    return json({
      error: "This session has no tutor rate to charge",
      code: "no_rate",
    }, 409);
  }
  if (tutor.suspended) {
    return json({
      error: "This tutor is under review, so payment is paused",
      code: "suspended",
    }, 409);
  }

  /* The price follows the clock: rate × minutes used / agreed minutes. A session
     that never ran is one whole slot, and the browser cannot shorten the clock
     because both timestamps are database columns. */
  const agreed = agreedMinutes(booking!.minutes);
  const used = usedMinutes(booking);
  const amount = amountForSession(
    tutor.rate_kes,
    agreed,
    booking!.extra_minutes,
    used,
    Boolean(booking!.started_at),
    (booking as { fee_kes?: number | null }).fee_kes ?? null,
  );
  if (!amount) {
    return json(
      { error: "The tutor's rate is not usable", code: "bad_rate" },
      409,
    );
  }

  /* No attempt limit. The database's one-success-per-session index is what stops
     a double charge, and Safaricom's own prompt does the rest. */
  const masked = maskMsisdn(msisdn);
  const { data: row, error: insErr } = await db
    .from("payments")
    .insert({
      booking_id: bookingId,
      learner_id: who.id,
      tutor_id: booking!.tutor_id,
      amount_kes: amount,
      msisdn_masked: masked,
      status: "pending",
    })
    .select("id")
    .single();
  if (insErr || !row) {
    return json(
      { error: "Could not start the payment", code: "db_error" },
      500,
    );
  }

  /* checked before the row is used, so a broken address is a sentence on the page
     rather than a failed payment nobody can explain */
  const cb = callbackAddress();
  if (!cb.ok) {
    await db.from("payments").update({
      status: "failed",
      result_desc: String(cb.why || "").slice(0, 240),
    }).eq("id", row.id);
    return json({ error: cb.why, code: "callback_url" }, 500);
  }

  try {
    const res = await stkPush({
      msisdn,
      amount,
      accountReference: referenceFor(bookingId),
      description: descriptionFor(booking!.subject),
      callbackUrl: cb.url,
    });
    const checkoutId = res.CheckoutRequestID || "";
    if (!checkoutId) throw new Error("Safaricom did not return a checkout id");
    await db
      .from("payments")
      .update({
        status: "sent",
        merchant_request_id: res.MerchantRequestID || null,
        checkout_request_id: checkoutId,
        result_desc: res.CustomerMessage || "Prompt sent",
      })
      .eq("id", row.id);
    return json({
      checkout_request_id: checkoutId,
      amount_kes: amount,
      masked,
      message: res.CustomerMessage || "Check your phone for the M-Pesa prompt.",
      mode: mode(),
    });
  } catch (e) {
    const why = e instanceof Error
      ? e.message
      : "Safaricom refused the request";
    console.error("pay: Safaricom refused the prompt", {
      booking_id: bookingId,
      payment_id: row.id,
      amount,
      error: why,
    });
    await db.from("payments").update({
      status: "failed",
      result_desc: why.slice(0, 240),
    }).eq("id", row.id);
    return json({ error: why, code: "daraja_error" }, 502);
  }
}

/* ---------- Safaricom calling back ----------
   Public by necessity, guarded four ways: the optional token (`?t=` or the last
   path segment), the CheckoutRequestID must belong to a row this project wrote,
   the amount must equal the amount stored, and a receipt is required before
   anything is called a success. A repeat on an already-successful payment is
   ignored, in the read and in the write. */
async function callback(req: Request, payload: unknown, url: URL) {
  const expected = env("MPESA_CALLBACK_TOKEN");
  if (expected) {
    const tail = url.pathname.split("/").filter(Boolean).pop() || "";
    const got = url.searchParams.get("t") ||
      (tail !== SELF ? decodeURIComponent(tail) : "");
    if (got !== expected) return json({ error: "Bad callback token" }, 401);
  }
  if (!serviceKey()) return json({ error: "Function is not configured" }, 500);

  const cb = readCallback(payload);
  if (!cb.checkoutRequestId) return json(ACCEPTED);

  const db = admin();
  const { data: row } = await db
    .from("payments")
    .select("id, amount_kes, status, checkout_request_id")
    .eq("checkout_request_id", cb.checkoutRequestId)
    .maybeSingle();
  if (!row) return json(ACCEPTED);
  if (row.status === "success") return json(ACCEPTED);

  const state = stateFor(cb.resultCode);
  let status: string = state;
  let desc = cb.resultDesc || null;

  if (state === "success") {
    if (cb.amount === null || Number(cb.amount) !== Number(row.amount_kes)) {
      status = "failed";
      desc = `Amount mismatch: Safaricom reported ${
        cb.amount ?? "nothing"
      } against ${row.amount_kes}`;
    } else if (!cb.receipt) {
      status = "failed";
      desc = "Safaricom reported success without a receipt number";
    }
  }

  const { error } = await db
    .from("payments")
    .update({
      status,
      result_code: cb.resultCode,
      result_desc: desc ? desc.slice(0, 240) : null,
      mpesa_receipt: status === "success" ? cb.receipt : null,
      ...(cb.msisdn
        ? { msisdn_masked: maskMsisdn(normaliseMsisdn(cb.msisdn) || cb.msisdn) }
        : {}),
    })
    .eq("id", row.id)
    .neq("status", "success");

  if (error) {
    console.error("pay: could not write the callback result", {
      id: row.id,
      status,
      error,
    });
  }

  /* What happens next is not this file's business: `payments_settle()` prices the
     session, stamps `paid_at` and moves the booking where the lifecycle allows.
     Keeping that in SQL is what makes a payment and a booking incapable of
     disagreeing. */
  return json(ACCEPTED);
}

Deno.serve(async (req) => {
  try {
    const pre = preflight(req);
    if (pre) return pre;
    const url = new URL(req.url);

    if (req.method === "GET") {
      const checkout = url.searchParams.get("checkout");
      if (!checkout) return health();
      const who = await caller(req);
      if (!who) {
        return json({ error: "Sign in first", code: "unauthenticated" }, 401);
      }
      return await status(who, checkout);
    }

    if (req.method !== "POST") return json({ error: "GET or POST only" }, 405);

    let body: Record<string, unknown> | null = null;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      body = null;
    }

    /* Safaricom's own shape. Recognised by the body, never by the caller: it has
       no account here, and it never will. */
    const envelope = body as { Body?: { stkCallback?: unknown } } | null;
    if (envelope && envelope.Body && envelope.Body.stkCallback) {
      return await callback(req, body, url);
    }

    const who = await caller(req);
    if (!who) {
      return json({ error: "Sign in first", code: "unauthenticated" }, 401);
    }

    const op = String((body && body.op) || "stk");
    if (op === "health") return health();
    if (op === "status") {
      return await status(
        who,
        String((body && body.checkout_request_id) || ""),
      );
    }
    return await start(who, body || {});
  } catch (e) {
    /* An uncaught throw inside an edge function is a bare 502 to the browser — no
       code, no sentence, nothing on the screen but "the request failed (502)".
       The door answers in the same shape every other path does. */
    console.error("pay crashed", e);
    return json({
      error:
        "The payment function stopped before it could answer, so nothing was charged. " +
        "Its logs in Supabase (Edge Functions → pay) name the cause.",
      code: "crashed",
    }, 500);
  }
});
