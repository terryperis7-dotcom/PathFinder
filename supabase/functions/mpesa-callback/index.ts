/* POST /functions/v1/mpesa-callback?t=<MPESA_CALLBACK_TOKEN>
 *
 * Safaricom calls this when the learner finishes (or cancels) the prompt. It is
 * a public URL by design — Daraja cannot present a Supabase JWT — so it is
 * guarded three ways instead:
 *
 *   1. the ?t= token in the URL, which only the function's own secret knows;
 *   2. the CheckoutRequestID must match a row this project created;
 *   3. the amount Safaricom reports must equal the amount we stored. A mismatch
 *      is recorded as a failure rather than accepted.
 *
 * It is idempotent: Safaricom retries callbacks, and a second success must not
 * become a second receipt. It always answers 200 with Daraja's expected envelope,
 * because a non-200 makes Safaricom retry for hours.
 */
import { json, preflight } from "../_shared/http.ts";
import { admin, serviceKey } from "../_shared/supa.ts";
import { env, maskMsisdn, normaliseMsisdn, readCallback, stateFor } from "../_shared/daraja.ts";

const ACCEPTED = { ResultCode: 0, ResultDesc: "Accepted" };

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const expected = env("MPESA_CALLBACK_TOKEN");
  if (expected) {
    /* Two shapes, one secret. Daraja refuses a callback address with a query
       string, so the STK function puts the token in the path; a project that
       only ever sent ?t=… keeps working. */
    const u = new URL(req.url);
    const tail = u.pathname.split("/").filter(Boolean).pop() || "";
    const got = u.searchParams.get("t") || (tail !== "mpesa-callback" ? decodeURIComponent(tail) : "");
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

  await db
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

  return json(ACCEPTED);
});
