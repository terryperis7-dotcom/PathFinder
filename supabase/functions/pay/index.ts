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
import { json, preflight } from "../_shared/http.ts";
import { admin, caller, serviceKey } from "../_shared/supa.ts";
import {
  callbackAddress,
  configured,
  env,
  humanState,
  maskMsisdn,
  missing,
  mode,
  normaliseMsisdn,
  readCallback,
  stateFor,
  stkPush,
  stkQuery,
} from "../_shared/daraja.ts";
import {
  agreedMinutes,
  amountForSession,
  type BookingRow,
  canPay,
  descriptionFor,
  referenceFor,
  usedMinutes,
} from "../_shared/rules.ts";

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
