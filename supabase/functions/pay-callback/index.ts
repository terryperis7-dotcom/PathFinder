/* POST /functions/v1/pay-callback?t=<MPESA_CALLBACK_TOKEN>
 *
 * The same job as mpesa-callback, under a name Safaricom has no reason to
 * dislike. It exists because Daraja's own refusal is one line — "Bad Request -
 * Invalid CallBackURL" — and a word in the path is one of the things somebody
 * naturally suspects, so the address was given a name with nothing but "pay" in
 * it. Both functions stay deployed: this one is what the app now points at, and
 * the old one keeps serving any project whose secret still names it.
 *
 * It is a public URL by design — Daraja cannot present a Supabase JWT — so it is
 * guarded four ways instead:
 *
 *   1. `verify_jwt = false` in supabase/config.toml, so Safaricom's POST is not
 *      rejected at the door by the platform;
 *   2. the token: `?t=…` (what Safaricom is given) or the token in the path
 *      (what the app sends, because a query string is on Daraja's list of things
 *      it will not accept). Only checked when MPESA_CALLBACK_TOKEN is set;
 *   3. the CheckoutRequestID must match a payment row this project created;
 *   4. the amount Safaricom reports must equal the amount we stored. A mismatch
 *      is recorded as a failure rather than accepted.
 *
 * It is idempotent: Safaricom retries callbacks, and a second success must not
 * become a second receipt. It always answers 200 with Daraja's expected envelope,
 * because a non-200 makes Safaricom retry for hours.
 *
 * What happens *after* a success is not this file's business: the row is updated
 * and the `payments_settle()` trigger prices the session, stamps `paid_at` and
 * moves the booking where the lifecycle allows. Keeping that in SQL is what makes
 * a payment and a booking incapable of disagreeing.
 */
import { json, preflight } from "../_shared/http.ts";
import { admin, serviceKey } from "../_shared/supa.ts";
import { env, maskMsisdn, normaliseMsisdn, readCallback, stateFor } from "../_shared/daraja.ts";

const ACCEPTED = { ResultCode: 0, ResultDesc: "Accepted" };
/* the last segment of the path is the token, when the token is not in ?t= */
const SELF = "pay-callback";

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const expected = env("MPESA_CALLBACK_TOKEN");
  if (expected) {
    const u = new URL(req.url);
    const tail = u.pathname.split("/").filter(Boolean).pop() || "";
    const got = u.searchParams.get("t") || (tail !== SELF ? decodeURIComponent(tail) : "");
    if (got !== expected) {
      /* 401 tells a prober the token matters; the body says nothing else */
      return json({ error: "Bad callback token" }, 401);
    }
  }
  if (!serviceKey()) return json({ error: "Function is not configured" }, 500);

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return json(ACCEPTED); // not ours, but do not invite retries
  }

  const cb = readCallback(payload);
  if (!cb.checkoutRequestId) return json(ACCEPTED);

  const db = admin();
  const { data: row } = await db
    .from("payments")
    .select("id, amount_kes, status, checkout_request_id")
    .eq("checkout_request_id", cb.checkoutRequestId)
    .maybeSingle();

  /* unknown id, or already settled: acknowledge, change nothing */
  if (!row) return json(ACCEPTED);
  if (row.status === "success") return json(ACCEPTED);

  const state = stateFor(cb.resultCode);
  let status: string = state;
  let desc = cb.resultDesc || null;

  if (state === "success") {
    if (cb.amount === null || Number(cb.amount) !== Number(row.amount_kes)) {
      status = "failed";
      desc = `Amount mismatch: Safaricom reported ${cb.amount ?? "nothing"} against ${row.amount_kes}`;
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
      ...(cb.msisdn ? { msisdn_masked: maskMsisdn(normaliseMsisdn(cb.msisdn) || cb.msisdn) } : {}),
    })
    .eq("id", row.id)
    .neq("status", "success"); // the idempotency guard, in SQL as well as above

  /* Safaricom already has its 200 by now in its own mind; if the write failed,
     the logs are the only place it can be seen, so it goes there in words */
  if (error) console.error("pay-callback: could not write the result", { id: row.id, status, error });

  return json(ACCEPTED);
});
