/* POST /functions/v1/mpesa-stk   { booking_id, phone }
 *
 * Asks Safaricom to put an M-Pesa prompt on the learner's phone.
 *
 * The browser sends two things: which session, and which number. Everything that
 * decides money — who may pay, how much, whether it was already paid — is read
 * from the database here. A tampered request can only change which of the
 * learner's own confirmed sessions is being paid for.
 */
import { json, preflight } from "../_shared/http.ts";
import { admin, caller } from "../_shared/supa.ts";
import {
  callbackAddress,
  configured,
  maskMsisdn,
  missing,
  mode,
  normaliseMsisdn,
  stkPush,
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

/* Push, and if Safaricom refuses the callback address, try the address this
   project derives from SUPABASE_URL before giving up.
 *
 * "Bad Request - Invalid CallBackURL" is what a stale MPESA_CALLBACK_URL secret
 * earns, and it is a wall: the learner cannot fix it, and the person who can is
 * not holding the phone. The derived address always exists — every project has
 * SUPABASE_URL — and it is the one this app's callback function is served at, so
 * a leftover secret should cost one wasted round trip, not a failed lesson.
 */
async function pushWithFallback(
  args: {
    msisdn: string;
    amount: number;
    accountReference: string;
    description: string;
  },
  first: string,
): Promise<{ res: Awaited<ReturnType<typeof stkPush>>; url: string }> {
  const derived = callbackAddress({ base: "" });
  const addresses = [first];
  if (derived.ok && derived.url && derived.url !== first) {
    addresses.push(derived.url);
  }

  let lastErr: unknown = null;
  for (const url of addresses) {
    try {
      const res = await stkPush({ ...args, callbackUrl: url });
      return { res, url };
    } catch (e) {
      lastErr = e;
      /* only a refusal about the address is worth a second attempt */
      if (!/callback/i.test(String((e as Error).message || e))) break;
    }
  }
  throw lastErr;
}

async function handle(req: Request): Promise<Response> {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  if (!configured()) {
    /* 501, not 500: the build is fine, the deployment is not finished. The page
       says exactly this instead of pretending to charge anybody. */
    return json({
      error: "M-Pesa is not configured on this deployment",
      code: "not_configured",
      missing: missing(),
    }, 501);
  }

  const who = await caller(req);
  if (!who) {
    return json({ error: "Sign in first", code: "unauthenticated" }, 401);
  }

  let body: { booking_id?: unknown; phone?: unknown; test?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Expected a JSON body", code: "bad_body" }, 400);
  }

  const msisdn = normaliseMsisdn(String(body.phone || ""));
  if (!msisdn) {
    return json({
      error: "Enter a Safaricom number, for example 0712 345 678",
      code: "bad_phone",
    }, 400);
  }

  /* ------------------------------------------------------------------
     A live test of the Daraja connection, with no session attached.

     Whoever deploys this needs to see a prompt arrive on a real phone before
     trusting the rest, and that person may not have a booking — or may be the
     admin. So: one authenticated account, one shilling, nothing else. It is
     recorded as a payment row with no booking, it can never mark a session as
     paid (the settlement path only looks at rows with a booking), and the
     amount is fixed here rather than taken from the request, so this cannot be
     turned into a way to charge somebody any figure they like.
     ---------------------------------------------------------------- */
  if (body.test === true) {
    const db0 = admin();
    const masked0 = maskMsisdn(msisdn);
    const amount0 = 1;
    const { data: row0, error: insErr0 } = await db0
      .from("payments")
      .insert({
        booking_id: null,
        learner_id: who.id,
        tutor_id: null,
        amount_kes: amount0,
        msisdn_masked: masked0,
        status: "pending",
        note: "live test of the Daraja connection",
      })
      .select("id")
      .single();
    if (insErr0 || !row0) {
      return json({
        error: "Could not record the test payment",
        code: "db_error",
      }, 500);
    }
    /* The address Safaricom is told to call. It is derived from the project when
       no secret says otherwise, and checked here rather than learned from
       Safaricom's one-line refusal. */
    const cb0 = callbackAddress();
    if (!cb0.ok) {
      await db0.from("payments").update({
        status: "failed",
        message: (cb0.why || "").slice(0, 300),
      }).eq("id", row0.id);
      return json({ error: cb0.why, code: "callback_url" }, 500);
    }
    try {
      const res0 = (
        await pushWithFallback(
          {
            msisdn,
            amount: amount0,
            accountReference: "PFTEST",
            description: "PathFinder connection test",
          },
          cb0.url,
        )
      ).res;
      const id0 = res0.CheckoutRequestID || "";
      if (!id0) throw new Error("Safaricom did not return a checkout id");
      await db0
        .from("payments")
        .update({
          status: "sent",
          checkout_request_id: id0,
          merchant_request_id: res0.MerchantRequestID || null,
        })
        .eq("id", row0.id);
      return json({
        ok: true,
        test: true,
        amount: amount0,
        masked: masked0,
        checkout_request_id: id0,
        message: "KES 1 prompt sent",
      });
    } catch (e) {
      await db0.from("payments").update({
        status: "failed",
        message: String((e as Error).message || e).slice(0, 300),
      }).eq("id", row0.id);
      return json({
        error: String((e as Error).message || e),
        code: "stk_failed",
      }, 502);
    }
  }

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
  /* A lesson settled and signed in the room already has its figure pinned on
     the booking. That is what gets charged, even if this browser thinks the
     clock ran longer. */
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

  /* No attempt limit. Three prompts in ten minutes was a guard against a stuck
     tap, and it became a wall: a learner whose prompt timed out, or who typed
     the wrong number twice, was locked out of paying for their own lesson. The
     database's one-success-per-session index is what stops a double charge, and
     Safaricom's own prompt does the rest. */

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

  /* Checked before a row is written, so a broken address is a sentence on the
     page rather than a failed payment nobody can explain. */
  const cb = callbackAddress();
  if (!cb.ok) return json({ error: cb.why, code: "callback_url" }, 500);

  try {
    const res = (
      await pushWithFallback(
        {
          msisdn,
          amount,
          accountReference: referenceFor(bookingId),
          description: descriptionFor(booking!.subject),
        },
        cb.url,
      )
    ).res;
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
    /* the row keeps the sentence for the console; the log keeps the shape of the
       failure for whoever is debugging the deployment, which is a different
       reader with different questions */
    console.error("mpesa-stk: Safaricom refused the prompt", {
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

/* Everything above is the work; this is the door. An uncaught throw inside an
   edge function is a bare 502 to the browser — no code, no sentence, nothing on
   the screen but "the request failed (502)" — which is exactly how a deploy
   problem turns into a learner retyping their phone number. Now the door answers
   in the same shape every other path does, and says money did not move. */
Deno.serve(async (req) => {
  try {
    return await handle(req);
  } catch (e) {
    console.error("mpesa-stk crashed", e);
    return json(
      {
        error:
          "The M-Pesa function stopped before it could answer, so nothing was charged. " +
          "If this repeats, its logs in Supabase (Edge functions → mpesa-stk) name the cause.",
        code: "crashed",
      },
      500,
    );
  }
});
