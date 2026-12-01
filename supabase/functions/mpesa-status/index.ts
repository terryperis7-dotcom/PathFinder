/* POST /functions/v1/mpesa-status   { checkout_request_id }
 *
 * The page's question: "has it gone through yet?" It reads the row the learner
 * is allowed to read, and — if the row is still pending and Safaricom has had
 * time to answer — asks Daraja directly, so a callback that never arrived does
 * not leave a payment stuck forever.
 */
import { json, preflight } from "../_shared/http.ts";
import { admin, caller, serviceKey } from "../_shared/supa.ts";
import { configured, humanState, stateFor, stkQuery } from "../_shared/daraja.ts";

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const who = await caller(req);
  if (!who) return json({ error: "Sign in first", code: "unauthenticated" }, 401);

  let body: { checkout_request_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Expected a JSON body" }, 400);
  }
  const id = String(body.checkout_request_id || "").slice(0, 80);
  if (!id) return json({ error: "Which payment?" }, 400);

  const db = admin();
  const { data: row } = await db
    .from("payments")
    .select("id, learner_id, tutor_id, amount_kes, status, mpesa_receipt, result_desc, checkout_request_id, created_at")
    .eq("checkout_request_id", id)
    .maybeSingle();

  /* RLS would refuse this row anyway, but the function checks, because it reads
     with the service key and must not become a way to see someone else's money */
  if (!row) return json({ error: "No such payment" }, 404);
  let mine = row.learner_id === who.id;
  if (!mine && row.tutor_id) {
    const { data: t } = await db.from("tutor_profiles").select("profile_id").eq("id", row.tutor_id).maybeSingle();
    mine = Boolean(t && t.profile_id === who.id);
  }
  if (!mine) {
    const { data: p } = await db.from("profiles").select("role").eq("id", who.id).maybeSingle();
    mine = p?.role === "admin";
  }
  if (!mine) return json({ error: "No such payment" }, 404);

  /* Settled already, or too fresh for Safaricom to know: report what we have. */
  const ageSeconds = (Date.now() - new Date(row.created_at).getTime()) / 1000;
  if ((row.status === "pending" || row.status === "sent") && configured() && serviceKey() && ageSeconds > 8) {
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
            result_desc: q.ResultDesc ? String(q.ResultDesc).slice(0, 240) : row.result_desc,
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
});
