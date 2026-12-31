/* The two questions a payment function must answer before it believes anybody.
 *
 * S5 — is this callback really Safaricom?
 *      It used to be "if a token is configured, check it". With no token set, the
 *      door was open to anyone who had watched one checkout: the payer is shown
 *      the CheckoutRequestID, and the amount is their own fee, so both of the
 *      old checks (a known checkout id, a matching amount) were things the payer
 *      already knew. The token is now required, and a success is confirmed with
 *      an STK query before a shilling is recorded.
 *
 * S6 — may this person ask for a prompt?
 *      `{test:true, phone}` was open to every signed-in account: a free way to
 *      put a KES 1 prompt on any Safaricom number, repeatedly. It is now admin
 *      only, and every push is limited per person and per number.
 *
 * Everything here is pure, so it can be tested without a phone, a network or a
 * database.
 */

/* ---------- the callback token ---------- */

export interface TokenVerdict {
  ok: boolean;
  /** why it was refused, in one sentence a person can act on */
  why?: string;
  code?: string;
}

/**
 * A callback is accepted only when a token is configured AND it matches.
 *
 * The old rule treated an unset token as "no check needed". That is the same as
 * no check at all: the value is configuration, and configuration is the thing
 * that goes missing after a redeploy.
 */
export function callbackToken(expected: string, got: string): TokenVerdict {
  if (!expected) {
    return {
      ok: false,
      code: "no_callback_token",
      why:
        "MPESA_CALLBACK_TOKEN is not set on this deployment, so a payment confirmation cannot be trusted. " +
        "Set it in Supabase → Edge Functions → Secrets and put the same value in the Daraja callback URL (?t=…).",
    };
  }
  if (!got || got !== expected) {
    return { ok: false, code: "bad_callback_token", why: "Bad callback token" };
  }
  return { ok: true };
}

/* ---------- what Safaricom's STK query says ---------- */

export interface QueryVerdict {
  /** success = money definitely moved; pending = not yet; failed = never will */
  status: "success" | "pending" | "failed";
  why: string;
  receipt?: string;
}

/**
 * Turn an stkPushQuery answer into the only three things that matter.
 *
 * Daraja's own codes: 0 success, 1032 cancelled by the user, 1037 timeout,
 * 1 insufficient funds, 2001 wrong PIN. Anything else that arrives with a
 * numeric code is a failure; anything without one is still in flight.
 */
export function queryVerdict(
  q: { ResultCode?: unknown; ResultDesc?: unknown; CallbackMetadata?: unknown },
  expectedAmount: number,
): QueryVerdict {
  const raw = q?.ResultCode;
  if (raw === undefined || raw === null || String(raw) === "") {
    return { status: "pending", why: "Safaricom has not answered the query yet" };
  }
  const code = Number(raw);
  if (!Number.isFinite(code)) {
    return { status: "pending", why: "Safaricom has not answered the query yet" };
  }
  const desc = q.ResultDesc ? String(q.ResultDesc) : "";
  if (code === 0) {
    /* A query that says 0 also carries the receipt in older API versions. If it
       does, it must agree; if it does not, the callback still has to arrive with
       one before the row is written as a success. */
    const meta = q.CallbackMetadata as
      | { Item?: Array<{ Name?: string; Value?: unknown }> }
      | undefined;
    const items = meta?.Item || [];
    const receipt = items.find((i) => i?.Name === "MpesaReceiptNumber")?.Value;
    const amount = items.find((i) => i?.Name === "Amount")?.Value;
    if (amount !== undefined && Number(amount) !== Number(expectedAmount)) {
      return {
        status: "failed",
        why: `Safaricom's query reports ${amount} against ${expectedAmount}`,
      };
    }
    return {
      status: "success",
      why: desc || "Confirmed by an STK query",
      receipt: receipt ? String(receipt) : undefined,
    };
  }
  const known: Record<number, string> = {
    1: "There was not enough money in the M-Pesa account",
    1032: "The prompt was cancelled on the phone",
    1037: "The prompt timed out — no PIN was entered",
    2001: "The M-Pesa PIN was wrong",
  };
  return { status: "failed", why: known[code] || desc || `Safaricom refused it (${code})` };
}

/* ---------- how often may one person ask ---------- */

export interface Throttle {
  /** pushes allowed inside the window */
  limit: number;
  /** the window, in minutes */
  windowMinutes: number;
}

/** Three prompts per ten minutes per person, per number, and per checkout. */
export const THROTTLE: Throttle = { limit: 3, windowMinutes: 10 };
/** The connection test is rarer still: it is not a lesson. */
export const TEST_THROTTLE: Throttle = { limit: 3, windowMinutes: 60 };

export interface ThrottleVerdict {
  ok: boolean;
  why?: string;
  code?: string;
  retryAfterSeconds?: number;
}

/**
 * `recent` is how many prompts this person (or this number) has had inside the
 * window. The sentence says what happened and what to do, because "429" on a
 * payment screen is not an answer.
 */
export function throttle(
  recent: number,
  t: Throttle = THROTTLE,
  what: "number" | "account" = "account",
): ThrottleVerdict {
  if (recent < t.limit) return { ok: true };
  return {
    ok: false,
    code: "rate_limited",
    retryAfterSeconds: t.windowMinutes * 60,
    why:
      `That is ${t.limit} prompts to this ${what} in ${t.windowMinutes} minutes. ` +
      `Check your phone: if one of them was paid, the receipt is on the session already. ` +
      `Otherwise wait a few minutes and try again — nothing was charged for the ones you did not approve.`,
  };
}

/* ---------- who may push a test prompt ---------- */

export function testPromptAllowed(role: string | null | undefined): ThrottleVerdict {
  if (role === "admin") return { ok: true };
  return {
    ok: false,
    code: "admin_only",
    why: "The KES 1 connection test is for administrators. Ask an admin to run it from the console.",
  };
}
