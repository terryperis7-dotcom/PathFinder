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

export type Env = "sandbox" | "production";

export interface StkRequest {
  msisdn: string;
  amount: number;
  accountReference: string;
  description: string;
  callbackUrl: string;
}

export interface StkResponse {
  MerchantRequestID?: string;
  CheckoutRequestID?: string;
  ResponseCode?: string;
  ResponseDescription?: string;
  CustomerMessage?: string;
  errorMessage?: string;
  errorCode?: string;
}

export interface StkQueryResponse {
  ResponseCode?: string;
  ResponseDescription?: string;
  ResultCode?: string;
  ResultDesc?: string;
  errorMessage?: string;
}

export function env(name: string, fallback = ""): string {
  const v = Deno.env.get(name);
  return v === undefined || v === null || v === "" ? fallback : v;
}

export function mode(): Env {
  return env("MPESA_ENV", "sandbox").toLowerCase() === "production" ? "production" : "sandbox";
}

export function baseUrl(m: Env = mode()): string {
  return m === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke";
}

/** True when every secret the STK push needs is present. Never returns them.
 *
 * The last check is on the *address*, not on the secret that may have set it.
 * It used to be `env("MPESA_CALLBACK_URL")`, which made the documented setup —
 * "delete MPESA_CALLBACK_URL and the address is derived from SUPABASE_URL" —
 * report the deployment as unconfigured, so a learner who had done everything
 * right was told M-Pesa was switched off. A derived address is configured. */
export function configured(): boolean {
  return Boolean(
    env("MPESA_CONSUMER_KEY") &&
      env("MPESA_CONSUMER_SECRET") &&
      env("MPESA_SHORTCODE") &&
      env("MPESA_PASSKEY") &&
      callbackAddress().ok,
  );
}

/** Which secret is missing — for the setup screen, and only the name. */
export function missing(): string[] {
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
export function nairobiTimestamp(at: Date = new Date()): string {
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
export function stkPassword(shortcode: string, passkey: string, timestamp: string): string {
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
export interface CallbackAddress {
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
export function callbackAddress(opts: {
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
export function normaliseMsisdn(raw: string): string | null {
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
export function maskMsisdn(msisdn: string): string {
  const n = String(msisdn || "");
  if (n.length < 9) return "•••";
  return n.slice(0, 4) + "•••" + n.slice(-3);
}

/** Daraja's STK callback, flattened into the six fields we store. */
export function readCallback(body: unknown): {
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
export function stateFor(resultCode: number): "success" | "cancelled" | "timeout" | "failed" {
  if (resultCode === 0) return "success";
  if (resultCode === 1032) return "cancelled"; // user pressed cancel on the prompt
  if (resultCode === 1037) return "timeout"; // no response on the handset
  if (resultCode === 1034) return "timeout"; // handset unreachable / SIM off
  return "failed";
}

/** The words a learner reads next to each state. No jargon, no blame. */
export function humanState(state: string, desc?: string | null): string {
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

export async function accessToken(fetchImpl: typeof fetch = fetch, now: () => number = Date.now): Promise<string> {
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
export function resetTokenCache(): void {
  tokenCache = null;
}

export async function stkPush(req: StkRequest, fetchImpl: typeof fetch = fetch): Promise<StkResponse> {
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

export async function stkQuery(checkoutRequestId: string, fetchImpl: typeof fetch = fetch): Promise<StkQueryResponse> {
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
