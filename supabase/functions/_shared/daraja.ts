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
 *   MPESA_CALLBACK_URL     https://<project>.supabase.co/functions/v1/mpesa-callback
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

/** True when every secret the STK push needs is present. Never returns them. */
export function configured(): boolean {
  return Boolean(
    env("MPESA_CONSUMER_KEY") &&
      env("MPESA_CONSUMER_SECRET") &&
      env("MPESA_SHORTCODE") &&
      env("MPESA_PASSKEY") &&
      env("MPESA_CALLBACK_URL"),
  );
}

/** Which secret is missing — for the setup screen, and only the name. */
export function missing(): string[] {
  return [
    ["MPESA_CONSUMER_KEY", env("MPESA_CONSUMER_KEY")],
    ["MPESA_CONSUMER_SECRET", env("MPESA_CONSUMER_SECRET")],
    ["MPESA_SHORTCODE", env("MPESA_SHORTCODE")],
    ["MPESA_PASSKEY", env("MPESA_PASSKEY")],
    ["MPESA_CALLBACK_URL", env("MPESA_CALLBACK_URL")],
  ]
    .filter(([, v]) => !v)
    .map(([k]) => k as string);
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
    throw new Error(j.errorMessage || j.ResponseDescription || j.CustomerMessage || `STK push failed (${r.status})`);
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
