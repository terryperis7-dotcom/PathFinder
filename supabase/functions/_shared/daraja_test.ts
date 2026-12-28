/* deno test --allow-env supabase/functions/_shared/
 *
 * Covers the parts of Daraja that break silently: the Nairobi timestamp, the STK
 * password, phone normalising, the callback reader, result-code mapping, and the
 * money rules in rules.ts. No network, no phone, no secrets.
 */
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  callbackAddress,
  humanState,
  maskMsisdn,
  missing,
  nairobiTimestamp,
  normaliseMsisdn,
  readCallback,
  resetTokenCache,
  stateFor,
  stkPassword,
} from "./daraja.ts";
import {
  agreedMinutes,
  amountForRate,
  amountForSession,
  canPay,
  canTransition,
  descriptionFor,
  isConfirmed,
  isFinished,
  isOpen,
  isPaid,
  phaseOf,
  PHASES,
  referenceFor,
  running,
  usedMinutes,
} from "./rules.ts";

Deno.test("timestamp is Nairobi time, not UTC", () => {
  /* 2026-03-01 21:30:45 UTC is 2026-03-02 00:30:45 in Nairobi */
  assertEquals(
    nairobiTimestamp(new Date(Date.UTC(2026, 2, 1, 21, 30, 45))),
    "20260302003045",
  );
  assertEquals(
    nairobiTimestamp(new Date(Date.UTC(2026, 0, 1, 0, 0, 0))),
    "20260101030000",
  );
});

Deno.test("timestamp is always fourteen digits", () => {
  const ts = nairobiTimestamp(new Date(Date.UTC(2026, 10, 9, 4, 5, 6)));
  assertEquals(ts.length, 14);
  assert(/^\d{14}$/.test(ts));
});

Deno.test("STK password is base64 of shortcode + passkey + timestamp", () => {
  const ts = "20261119123045";
  const pw = stkPassword(
    "174379",
    "bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919",
    ts,
  );
  assertEquals(
    atob(pw),
    "174379bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919" +
      ts,
  );
});

Deno.test("phone numbers normalise the way Kenyans type them", () => {
  const want = "254712345678";
  for (
    const raw of [
      "0712 345 678",
      "0712345678",
      "712345678",
      "+254712345678",
      "254712345678",
      "(0712) 345-678",
      "00254712345678",
    ]
  ) {
    assertEquals(normaliseMsisdn(raw), want, raw);
  }
  assertEquals(normaliseMsisdn("0110 000 000"), "254110000000");
});

Deno.test("a number that is not Safaricom is refused", () => {
  for (
    const raw of [
      "",
      "07",
      "0812345678",
      "07123456789",
      "abc",
      "1234567890123456",
      "0722 000 000 000",
    ]
  ) {
    assertEquals(normaliseMsisdn(raw), null, raw);
  }
});

Deno.test("the stored mask keeps the ends and nothing else", () => {
  assertEquals(maskMsisdn("254712345678"), "2547•••678");
  assertEquals(maskMsisdn("254110000000"), "2541•••000");
});

Deno.test("a callback is flattened into the six fields we keep", () => {
  const body = {
    Body: {
      stkCallback: {
        MerchantRequestID: "29115-34620561-1",
        CheckoutRequestID: "ws_CO_19112026123456789",
        ResultCode: 0,
        ResultDesc: "The service request is processed successfully.",
        CallbackMetadata: {
          Item: [
            { Name: "Amount", Value: 500 },
            { Name: "MpesaReceiptNumber", Value: "NLJ7RT61SV" },
            { Name: "TransactionDate", Value: 20261119123456 },
            { Name: "PhoneNumber", Value: 254712345678 },
          ],
        },
      },
    },
  };
  const cb = readCallback(body);
  assertEquals(cb.checkoutRequestId, "ws_CO_19112026123456789");
  assertEquals(cb.resultCode, 0);
  assertEquals(cb.receipt, "NLJ7RT61SV");
  assertEquals(cb.amount, 500);
  assertEquals(cb.msisdn, "254712345678");
});

Deno.test("a cancelled callback carries no metadata and must not throw", () => {
  const cb = readCallback({
    Body: {
      stkCallback: {
        CheckoutRequestID: "ws_CO_1",
        ResultCode: 1032,
        ResultDesc: "Request cancelled by user",
      },
    },
  });
  assertEquals(cb.resultCode, 1032);
  assertEquals(cb.receipt, null);
  assertEquals(cb.amount, null);
  assertEquals(stateFor(cb.resultCode), "cancelled");
});

Deno.test("garbage in the callback does not throw", () => {
  for (
    const junk of [
      null,
      {},
      { Body: null },
      { Body: { stkCallback: null } },
      "string",
      42,
    ]
  ) {
    const cb = readCallback(junk);
    assertEquals(cb.checkoutRequestId, "");
    assertEquals(cb.resultCode, -1);
  }
});

Deno.test("result codes map to the four things a page shows", () => {
  assertEquals(stateFor(0), "success");
  assertEquals(stateFor(1032), "cancelled");
  assertEquals(stateFor(1037), "timeout");
  assertEquals(stateFor(1034), "timeout");
  assertEquals(stateFor(1), "failed");
  assertEquals(stateFor(2001), "failed");
});

Deno.test("the words say nothing was charged when nothing was", () => {
  assert(humanState("cancelled").includes("Nothing was charged"));
  assert(humanState("timeout").includes("Nothing was charged"));
  assert(humanState("failed").includes("Nothing was charged"));
  assert(humanState("success").includes("Paid"));
  assert(humanState("sent").includes("PIN"));
  assert(
    humanState("failed", "Insufficient funds").includes("Insufficient funds"),
  );
});

Deno.test("the amount comes from the published rate, never from a request", () => {
  assertEquals(amountForRate(500), 500);
  assertEquals(amountForRate("450"), 450);
  assertEquals(amountForRate(499.6), 500);
  assertEquals(amountForRate(0), 0);
  assertEquals(amountForRate(-5), 0);
  assertEquals(amountForRate(null), 0);
  assertEquals(amountForRate(9), 0); // a 9-shilling "rate" is a data bug
  assertEquals(amountForRate(1e9), 100000); // clamped
});

Deno.test("the reference fits Daraja's twelve characters", () => {
  assertEquals(referenceFor(1234), "PF1234");
  assert(referenceFor(123456789012345).length <= 12);
  assertEquals(referenceFor("77"), "PF77");
});

Deno.test("a description is safe text, not free input", () => {
  assertEquals(descriptionFor("Physics"), "PathFinder Physics");
  assert(!/[<>]/.test(descriptionFor("<script>alert(1)</script>")));
  assert(descriptionFor(null).startsWith("PathFinder"));
  assert(descriptionFor("x".repeat(200)).length <= 60);
});

Deno.test("only the learner can pay, and they pay before the room opens", () => {
  const b = {
    id: 1,
    learner_id: "L",
    tutor_id: "T",
    subject: "Physics",
    status: "Ended",
  };
  assertEquals(canPay(b, "L", false).ok, true);
  assertEquals(canPay(b, "SOMEONE", false).ok, false);
  assertEquals(canPay(b, "L", true).ok, false);
  assert((canPay(b, "L", true).why || "").includes("already paid"));
  /* the tutor has not accepted it yet: nothing to pay */
  assert(
    (canPay({ ...b, status: "Requested" }, "L", false).why || "").includes(
      "not confirmed",
    ),
  );
  /* the tutor has accepted it: this is the moment the learner pays */
  assertEquals(
    canPay(
      { ...b, status: "Confirmed", started_at: null, ended_at: null },
      "L",
      false,
    ).ok,
    true,
  );
  assert(
    (canPay({ ...b, status: "Declined" }, "L", false).why || "").includes(
      "nothing to pay",
    ),
  );
  assert(
    (canPay({ ...b, status: "Cancelled" }, "L", false).why || "").includes(
      "nothing to pay",
    ),
  );
  assert(
    (canPay({ ...b, status: "Ended", tutor_id: null }, "L", false).why || "")
      .includes("no tutor"),
  );
  /* an ended-and-paid session cannot be paid twice */
  assertEquals(canPay({ ...b, status: "Paid" }, "L", false).ok, false);
  assertEquals(canPay(null, "L", false).ok, false);
});

Deno.test("the callback address is derived, checked, and named when refused", () => {
  const proj = "https://abcdefghijkl.supabase.co";
  /* nothing configured: the project's own URL is enough */
  const derived = callbackAddress({ base: "", token: "", supabaseUrl: proj });
  assertEquals(derived.ok, true);
  /* `pay-callback`, not `mpesa-callback`: Daraja's refusal names nothing, so the
     address stops saying "mpesa" three times over. */
  assertEquals(derived.url, proj + "/functions/v1/pay-callback");

  /* the token rides in the path, because Daraja refuses a query string */
  const withToken = callbackAddress({
    base: proj + "/functions/v1/pay-callback",
    token: "abc123",
    supabaseUrl: proj,
  });
  assertEquals(withToken.ok, true);
  assertEquals(withToken.url, proj + "/functions/v1/pay-callback/abc123");
  assert(!withToken.url.includes("?"));

  /* a project still pointing at the old function keeps the address it set: the
     old function is still deployed, and a cut-over must not break a live payer. */
  const legacy = callbackAddress({
    base: proj + "/functions/v1/mpesa-callback",
    token: "",
    supabaseUrl: proj,
  });
  assertEquals(legacy.ok, true);
  assertEquals(legacy.url, proj + "/functions/v1/mpesa-callback");

  /* what Safaricom will not call, said in words */
  const noProject = callbackAddress({ base: "", token: "", supabaseUrl: "" });
  assertEquals(noProject.ok, false);
  assert((noProject.why || "").includes("MPESA_CALLBACK_URL"));

  const plain = callbackAddress({
    base: "http://abcdefgh.supabase.co/functions/v1/mpesa-callback",
  });
  assertEquals(plain.ok, false);
  assert((plain.why || "").includes("https"), plain.why);

  const local = callbackAddress({
    base: "https://localhost:54321/functions/v1/mpesa-callback",
  });
  assertEquals(local.ok, false);

  const ip = callbackAddress({
    base: "https://127.0.0.1/functions/v1/mpesa-callback",
  });
  assertEquals(ip.ok, false);
  assert((ip.why || "").includes("cannot reach"), ip.why);

  const port = callbackAddress({
    base: "https://abcdefgh.supabase.co:8443/functions/v1/mpesa-callback",
  });
  assertEquals(port.ok, false);

  const query = callbackAddress({
    base: "https://abcdefgh.supabase.co/functions/v1/mpesa-callback?t=x",
  });
  assertEquals(query.ok, false);
  assert((query.why || "").includes("query string"), query.why);

  const long = callbackAddress({
    base: "https://abcdefgh.supabase.co/functions/v1/mpesa-callback",
    token: "x".repeat(300),
  });
  assertEquals(long.ok, false);
});

Deno.test("an unset callback URL is not a missing secret, a broken one is", () => {
  /* the four secrets a person must type */
  const four = () => {
    Deno.env.set("MPESA_CONSUMER_KEY", "k");
    Deno.env.set("MPESA_CONSUMER_SECRET", "s");
    Deno.env.set("MPESA_SHORTCODE", "174379");
    Deno.env.set("MPESA_PASSKEY", "p");
  };
  four();
  Deno.env.delete("MPESA_CALLBACK_URL");
  Deno.env.set("SUPABASE_URL", "https://abcdefghijkl.supabase.co");
  assertEquals(missing(), []);

  /* an address Safaricom will refuse is a fault worth naming */
  Deno.env.set(
    "MPESA_CALLBACK_URL",
    "http://localhost:54321/functions/v1/mpesa-callback",
  );
  assertEquals(missing(), ["MPESA_CALLBACK_URL"]);
  Deno.env.delete("MPESA_CALLBACK_URL");
});

Deno.test("a callback refusal is explained, not repeated", async () => {
  stubEnv();
  /* Daraja answers "Bad Request - Invalid CallBackURL" and nothing else. The
     thrown sentence names the address we sent and the rule it broke. */
  const fetchImpl = (async (input: string | URL | Request) => {
    const u = String(input);
    if (u.includes("/oauth/v1/generate")) {
      return new Response(
        JSON.stringify({ access_token: "t", expires_in: 3599 }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({ errorMessage: "Bad Request - Invalid CallBackURL" }),
      { status: 400 },
    );
  }) as unknown as typeof fetch;
  let said = "";
  try {
    await stkPush(
      {
        msisdn: "254712345678",
        amount: 500,
        accountReference: "PF1",
        description: "PathFinder Maths",
        callbackUrl: "https://example.invalid/cb",
      },
      fetchImpl,
    );
  } catch (e) {
    said = String((e as Error).message);
  }
  assert(said.includes("https://example.invalid/cb"), said);
  assert(/https only/i.test(said), said);
  assert(/no query string/i.test(said), said);
});

Deno.test("the token cache is cleared between runs", () => {
  resetTokenCache();
});

/* ---------- the request we actually put on the wire ---------- */

import { resetTokenCache as reset2, stkPush, stkQuery } from "./daraja.ts";

function stubEnv() {
  Deno.env.set("MPESA_ENV", "sandbox");
  Deno.env.set("MPESA_CONSUMER_KEY", "key123");
  Deno.env.set("MPESA_CONSUMER_SECRET", "secret456");
  Deno.env.set("MPESA_SHORTCODE", "174379");
  Deno.env.set("MPESA_PASSKEY", "pass789");
  Deno.env.set(
    "MPESA_CALLBACK_URL",
    "https://example.supabase.co/functions/v1/mpesa-callback",
  );
  reset2();
}

Deno.test("the STK push is shaped exactly as Daraja expects", async () => {
  stubEnv();
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init || {} });
    if (String(url).includes("/oauth/v1/generate")) {
      return new Response(
        JSON.stringify({ access_token: "tok", expires_in: "3599" }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        MerchantRequestID: "29115-34620561-1",
        CheckoutRequestID: "ws_CO_19112026123456789",
        ResponseCode: "0",
        CustomerMessage: "Success. Request accepted for processing",
      }),
      { status: 200 },
    );
  }) as typeof fetch;

  const res = await stkPush(
    {
      msisdn: "254712345678",
      amount: 500,
      accountReference: "PF7",
      description: "PathFinder Physics",
      callbackUrl: "https://example.supabase.co/functions/v1/mpesa-callback",
    },
    fake,
  );
  assertEquals(res.CheckoutRequestID, "ws_CO_19112026123456789");

  assertEquals(calls.length, 2);
  assert(
    calls[0].url.endsWith("/oauth/v1/generate?grant_type=client_credentials"),
  );
  assertEquals(
    (calls[0].init.headers as Record<string, string>).Authorization,
    "Basic " + btoa("key123:secret456"),
  );

  const body = JSON.parse(String(calls[1].init.body));
  assertEquals(
    calls[1].url,
    "https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest",
  );
  assertEquals(body.BusinessShortCode, "174379");
  assertEquals(body.TransactionType, "CustomerPayBillOnline");
  assertEquals(body.Amount, 500);
  assertEquals(body.PartyA, "254712345678");
  assertEquals(body.PhoneNumber, "254712345678");
  assertEquals(body.AccountReference, "PF7");
  assertEquals(atob(body.Password), "174379pass789" + body.Timestamp);
  assert(/^\d{14}$/.test(body.Timestamp));
  assertEquals(
    (calls[1].init.headers as Record<string, string>).Authorization,
    "Bearer tok",
  );
});

Deno.test("production points at api.safaricom.co.ke, not the sandbox", async () => {
  stubEnv();
  Deno.env.set("MPESA_ENV", "production");
  reset2();
  const urls: string[] = [];
  const fake = (async (url: string | URL | Request) => {
    urls.push(String(url));
    if (String(url).includes("/oauth")) {
      return new Response(
        JSON.stringify({ access_token: "t", expires_in: "3599" }),
      );
    }
    return new Response(
      JSON.stringify({ CheckoutRequestID: "x", ResponseCode: "0" }),
    );
  }) as typeof fetch;
  await stkPush({
    msisdn: "254712345678",
    amount: 500,
    accountReference: "PF1",
    description: "d",
    callbackUrl: "https://e/cb",
  }, fake);
  assert(
    urls.every((u) => u.startsWith("https://api.safaricom.co.ke/")),
    urls.join(","),
  );
});

Deno.test("a refused push throws the reason Safaricom gave", async () => {
  stubEnv();
  const fake = (async (url: string | URL | Request) => {
    if (String(url).includes("/oauth")) {
      return new Response(
        JSON.stringify({ access_token: "t", expires_in: "3599" }),
      );
    }
    return new Response(
      JSON.stringify({
        errorCode: "400.002.02",
        errorMessage: "Bad Request - Invalid Amount",
      }),
      { status: 400 },
    );
  }) as typeof fetch;
  let msg = "";
  try {
    await stkPush({
      msisdn: "254712345678",
      amount: 500,
      accountReference: "PF1",
      description: "d",
      callbackUrl: "https://e/cb",
    }, fake);
  } catch (e) {
    msg = (e as Error).message;
  }
  assert(msg.includes("Invalid Amount"), msg);
});

Deno.test("a missing secret fails loudly before any request", async () => {
  stubEnv();
  Deno.env.delete("MPESA_CONSUMER_SECRET");
  reset2();
  let msg = "";
  try {
    await stkPush({
      msisdn: "254712345678",
      amount: 500,
      accountReference: "PF1",
      description: "d",
      callbackUrl: "https://e/cb",
    }, fetch);
  } catch (e) {
    msg = (e as Error).message;
  }
  assert(msg.includes("not configured"), msg);
});

Deno.test("the status query sends the checkout id and nothing else personal", async () => {
  stubEnv();
  let body: Record<string, unknown> = {};
  const fake = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).includes("/oauth")) {
      return new Response(
        JSON.stringify({ access_token: "t", expires_in: "3599" }),
      );
    }
    body = JSON.parse(String(init?.body));
    return new Response(
      JSON.stringify({
        ResultCode: "1032",
        ResultDesc: "Request cancelled by user",
      }),
    );
  }) as typeof fetch;
  const r = await stkQuery("ws_CO_1", fake);
  assertEquals(r.ResultCode, "1032");
  assertEquals(body.CheckoutRequestID, "ws_CO_1");
  assertEquals(body.BusinessShortCode, "174379");
  assertEquals(
    Object.keys(body).sort().join(","),
    "BusinessShortCode,CheckoutRequestID,Password,Timestamp",
  );
});

/* ---------- the session timer decides the price ----------
 * These are the same cases tests/session.test.js runs against pfSessFee() in the
 * browser. If the two ever disagree, the page would quote one number and
 * Safaricom would be asked for another. */
const T0 = Date.parse("2026-11-19T09:00:00Z");
const at = (mins: number) => new Date(T0 + mins * 60000).toISOString();

Deno.test("agreed minutes default to an hour and stay inside the slot range", () => {
  assertEquals(agreedMinutes(null), 60);
  assertEquals(agreedMinutes(0), 60);
  assertEquals(agreedMinutes(45), 45);
  assertEquals(agreedMinutes(5), 15);
  assertEquals(agreedMinutes(9000), 240);
});

Deno.test("minutes used are read from the timestamps, never from the browser", () => {
  assertEquals(usedMinutes({ started_at: null, ended_at: null }), 0);
  assertEquals(
    usedMinutes({ started_at: T0 as unknown as string, ended_at: null }),
    0,
  );
  assertEquals(usedMinutes({ started_at: at(0), ended_at: at(37) }), 37);
  assertEquals(usedMinutes({ started_at: at(30), ended_at: at(10) }), 0);
  assertEquals(running({ started_at: at(0), ended_at: null }), true);
  assertEquals(running({ started_at: at(0), ended_at: at(5) }), false);
});

Deno.test("the price is the hourly rate applied to the minutes used", () => {
  assertEquals(amountForSession(500, 60, 0, 60, true), 500);
  assertEquals(amountForSession(500, 60, 0, 30, true), 250);
  assertEquals(amountForSession(500, 90, 0, 90, true), 750);
  assertEquals(amountForSession(450, 60, 0, 45, true), 340);
});

Deno.test("a session that never ran is billed at its agreed length", () => {
  assertEquals(amountForSession(500, 60, 0, 0, false), 500);
  assertEquals(amountForSession(500, 30, 0, 0, false), 250);
});

Deno.test("starting and stopping inside a minute costs one minute", () => {
  assertEquals(amountForSession(500, 60, 0, 0, true), 10);
  assertEquals(amountForSession(500, 60, 0, 1, true), 10);
});

Deno.test("an extension raises the ceiling; a forgotten tab cannot", () => {
  /* 60 agreed + 15 grace = 75 minutes of billing, however long the tab stayed open */
  assertEquals(
    amountForSession(500, 60, 0, 600, true),
    amountForSession(500, 60, 0, 75, true),
  );
  assertEquals(amountForSession(500, 60, 15, 90, true), 750);
  assertEquals(
    amountForSession(500, 60, 15, 600, true),
    amountForSession(500, 60, 15, 90, true),
  );
});

Deno.test("a nonsense rate or length never produces a charge", () => {
  assertEquals(amountForSession(0, 60, 0, 60, true), 0);
  assertEquals(amountForSession(null, 60, 0, 60, true), 0);
  assertEquals(amountForSession(500, 60, 0, 1, true), 10);
});

Deno.test("the figure both people signed off wins over the clock", () => {
  /* a settlement pins the amount on the booking; a browser that thinks the
     lesson ran an hour longer cannot inflate it */
  assertEquals(amountForSession(500, 60, 0, 60, true, 250), 250);
  assertEquals(amountForSession(500, 60, 0, 600, true, 250), 250);
  assertEquals(amountForSession(500, 60, 0, 30, true, 500), 500);
  /* a missing or nonsense pin falls back to the clock */
  assertEquals(amountForSession(500, 60, 0, 30, true, null), 250);
  assertEquals(amountForSession(500, 60, 0, 30, true, 0), 250);
  /* and a pin is still bounded the way money is bounded everywhere else */
  assertEquals(amountForSession(500, 60, 0, 60, true, 999999), 100000);
  assertEquals(amountForSession(500, 60, 0, 60, true, 1), 10);
});

Deno.test("a session that was never paid for can still be settled after it", () => {
  /* the room will not open an unpaid lesson, but one that ran before this rule
     existed — or one that ran long and was signed off — must still be payable */
  const live = {
    id: 1,
    learner_id: "u1",
    tutor_id: "t1",
    subject: "Maths",
    status: "Running",
    minutes: 60,
    started_at: at(0),
    ended_at: null,
  };
  assertEquals(canPay(live, "u1", false).ok, true);
  assertEquals(
    canPay({ ...live, status: "Ended", ended_at: at(60) }, "u1", false).ok,
    true,
  );
  /* and the price is the slot before the clock runs, the clock after it */
  const rate = 600;
  assertEquals(amountForSession(rate, 60, 0, 0, false), 600);
  assertEquals(
    amountForSession(rate, 60, 0, 0, false),
    amountForSession(rate, 60, 0, 75, false),
  );
  assertEquals(amountForSession(rate, 60, 0, 30, true), 300);
});

/* ---------- the lifecycle ---------- */

Deno.test("the phases are one vocabulary, in one order", () => {
  assertEquals(
    PHASES.join(" "),
    "Requested Confirmed Running Ended Paid Completed",
  );
  assertEquals(phaseOf("nonsense"), "Requested");
  assertEquals(phaseOf(null), "Requested");
});

Deno.test("confirmed means the tutor accepted, and it stays true through the run", () => {
  for (const s of ["Confirmed", "Running", "Ended", "Paid", "Completed"]) {
    assertEquals(isConfirmed(s), true);
  }
  for (const s of ["Requested", "Declined", "Cancelled"]) {
    assertEquals(isConfirmed(s), false);
  }
  assertEquals(isFinished("Running"), false);
  assertEquals(isFinished("Ended"), true);
  assertEquals(isPaid("Ended"), false);
  assertEquals(isPaid("Paid"), true);
  assertEquals(isOpen("Running"), true);
  assertEquals(isOpen("Ended"), false);
});

Deno.test("each phase only moves where it is allowed to", () => {
  assertEquals(canTransition("Requested", "Confirmed", "tutor").ok, true);
  assertEquals(canTransition("Requested", "Confirmed", "learner").ok, false);
  assertEquals(canTransition("Requested", "Running", "tutor").ok, false);
  assertEquals(canTransition("Confirmed", "Running", "learner").ok, true);
  assertEquals(canTransition("Confirmed", "Declined", "tutor").ok, false);
  /* finished without a clock: allowed, and billed at the agreed length */
  assertEquals(canTransition("Confirmed", "Ended", "tutor").ok, true);
  assertEquals(canTransition("Running", "Ended", "tutor").ok, true);
  assertEquals(canTransition("Running", "Paid", "system").ok, false);
  assertEquals(canTransition("Ended", "Paid", "system").ok, true);
  assertEquals(canTransition("Ended", "Completed", "tutor").ok, true);
  assertEquals(canTransition("Paid", "Completed", "learner").ok, false);
  assertEquals(canTransition("Completed", "Paid", "admin").ok, false);
  assertEquals(canTransition("Cancelled", "Running", "admin").ok, false);
  assert(
    String(canTransition("Requested", "Paid", "tutor").why).includes(
      "cannot become",
    ),
  );
});
