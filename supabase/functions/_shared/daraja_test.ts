/* deno test --allow-env supabase/functions/_shared/
 *
 * Covers the parts of Daraja that break silently: the Nairobi timestamp, the STK
 * password, phone normalising, the callback reader, result-code mapping, and the
 * money rules in rules.ts. No network, no phone, no secrets.
 */
import { assertEquals, assert } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  humanState,
  maskMsisdn,
  nairobiTimestamp,
  normaliseMsisdn,
  readCallback,
  resetTokenCache,
  stateFor,
  stkPassword,
} from "./daraja.ts";
import { amountForRate, canPay, descriptionFor, referenceFor, tooManyAttempts } from "./rules.ts";

Deno.test("timestamp is Nairobi time, not UTC", () => {
  /* 2026-03-01 21:30:45 UTC is 2026-03-02 00:30:45 in Nairobi */
  assertEquals(nairobiTimestamp(new Date(Date.UTC(2026, 2, 1, 21, 30, 45))), "20260302003045");
  assertEquals(nairobiTimestamp(new Date(Date.UTC(2026, 0, 1, 0, 0, 0))), "20260101030000");
});

Deno.test("timestamp is always fourteen digits", () => {
  const ts = nairobiTimestamp(new Date(Date.UTC(2026, 10, 9, 4, 5, 6)));
  assertEquals(ts.length, 14);
  assert(/^\d{14}$/.test(ts));
});

Deno.test("STK password is base64 of shortcode + passkey + timestamp", () => {
  const ts = "20261119123045";
  const pw = stkPassword("174379", "bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919", ts);
  assertEquals(atob(pw), "174379bfb279f9aa9bdbcf158e97dd71a467cd2e0c893059b10f78e6b72ada1ed2c919" + ts);
});

Deno.test("phone numbers normalise the way Kenyans type them", () => {
  const want = "254712345678";
  for (const raw of [
    "0712 345 678",
    "0712345678",
    "712345678",
    "+254712345678",
    "254712345678",
    "(0712) 345-678",
    "00254712345678",
  ]) {
    assertEquals(normaliseMsisdn(raw), want, raw);
  }
  assertEquals(normaliseMsisdn("0110 000 000"), "254110000000");
});

Deno.test("a number that is not Safaricom is refused", () => {
  for (const raw of ["", "07", "0812345678", "07123456789", "abc", "1234567890123456", "0722 000 000 000"]) {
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
    Body: { stkCallback: { CheckoutRequestID: "ws_CO_1", ResultCode: 1032, ResultDesc: "Request cancelled by user" } },
  });
  assertEquals(cb.resultCode, 1032);
  assertEquals(cb.receipt, null);
  assertEquals(cb.amount, null);
  assertEquals(stateFor(cb.resultCode), "cancelled");
});

Deno.test("garbage in the callback does not throw", () => {
  for (const junk of [null, {}, { Body: null }, { Body: { stkCallback: null } }, "string", 42]) {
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
  assert(humanState("failed", "Insufficient funds").includes("Insufficient funds"));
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

Deno.test("only the learner can pay, and only a confirmed session", () => {
  const b = { id: 1, learner_id: "L", tutor_id: "T", subject: "Physics", status: "Confirmed" };
  assertEquals(canPay(b, "L", false).ok, true);
  assertEquals(canPay(b, "SOMEONE", false).ok, false);
  assertEquals(canPay(b, "L", true).ok, false);
  assert((canPay(b, "L", true).why || "").includes("already paid"));
  assert((canPay({ ...b, status: "Requested" }, "L", false).why || "").includes("not confirmed"));
  assert((canPay({ ...b, status: "Declined" }, "L", false).why || "").includes("declined"));
  assert((canPay({ ...b, status: "Confirmed", tutor_id: null }, "L", false).why || "").includes("no tutor"));
  assertEquals(canPay(null, "L", false).ok, false);
});

Deno.test("three prompts in ten minutes is the limit", () => {
  assertEquals(tooManyAttempts(0), false);
  assertEquals(tooManyAttempts(2), false);
  assertEquals(tooManyAttempts(3), true);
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
  Deno.env.set("MPESA_CALLBACK_URL", "https://example.supabase.co/functions/v1/mpesa-callback");
  reset2();
}

Deno.test("the STK push is shaped exactly as Daraja expects", async () => {
  stubEnv();
  const calls: { url: string; init: RequestInit }[] = [];
  const fake = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init || {} });
    if (String(url).includes("/oauth/v1/generate")) {
      return new Response(JSON.stringify({ access_token: "tok", expires_in: "3599" }), { status: 200 });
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
    { msisdn: "254712345678", amount: 500, accountReference: "PF7", description: "PathFinder Physics", callbackUrl: "https://example.supabase.co/functions/v1/mpesa-callback" },
    fake,
  );
  assertEquals(res.CheckoutRequestID, "ws_CO_19112026123456789");

  assertEquals(calls.length, 2);
  assert(calls[0].url.endsWith("/oauth/v1/generate?grant_type=client_credentials"));
  assertEquals((calls[0].init.headers as Record<string, string>).Authorization, "Basic " + btoa("key123:secret456"));

  const body = JSON.parse(String(calls[1].init.body));
  assertEquals(calls[1].url, "https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest");
  assertEquals(body.BusinessShortCode, "174379");
  assertEquals(body.TransactionType, "CustomerPayBillOnline");
  assertEquals(body.Amount, 500);
  assertEquals(body.PartyA, "254712345678");
  assertEquals(body.PhoneNumber, "254712345678");
  assertEquals(body.AccountReference, "PF7");
  assertEquals(atob(body.Password), "174379pass789" + body.Timestamp);
  assert(/^\d{14}$/.test(body.Timestamp));
  assertEquals((calls[1].init.headers as Record<string, string>).Authorization, "Bearer tok");
});

Deno.test("production points at api.safaricom.co.ke, not the sandbox", async () => {
  stubEnv();
  Deno.env.set("MPESA_ENV", "production");
  reset2();
  const urls: string[] = [];
  const fake = (async (url: string | URL | Request) => {
    urls.push(String(url));
    if (String(url).includes("/oauth")) return new Response(JSON.stringify({ access_token: "t", expires_in: "3599" }));
    return new Response(JSON.stringify({ CheckoutRequestID: "x", ResponseCode: "0" }));
  }) as typeof fetch;
  await stkPush({ msisdn: "254712345678", amount: 500, accountReference: "PF1", description: "d", callbackUrl: "https://e/cb" }, fake);
  assert(urls.every((u) => u.startsWith("https://api.safaricom.co.ke/")), urls.join(","));
});

Deno.test("a refused push throws the reason Safaricom gave", async () => {
  stubEnv();
  const fake = (async (url: string | URL | Request) => {
    if (String(url).includes("/oauth")) return new Response(JSON.stringify({ access_token: "t", expires_in: "3599" }));
    return new Response(JSON.stringify({ errorCode: "400.002.02", errorMessage: "Bad Request - Invalid Amount" }), { status: 400 });
  }) as typeof fetch;
  let msg = "";
  try {
    await stkPush({ msisdn: "254712345678", amount: 500, accountReference: "PF1", description: "d", callbackUrl: "https://e/cb" }, fake);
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
    await stkPush({ msisdn: "254712345678", amount: 500, accountReference: "PF1", description: "d", callbackUrl: "https://e/cb" }, fetch);
  } catch (e) {
    msg = (e as Error).message;
  }
  assert(msg.includes("not configured"), msg);
});

Deno.test("the status query sends the checkout id and nothing else personal", async () => {
  stubEnv();
  let body: Record<string, unknown> = {};
  const fake = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).includes("/oauth")) return new Response(JSON.stringify({ access_token: "t", expires_in: "3599" }));
    body = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ ResultCode: "1032", ResultDesc: "Request cancelled by user" }));
  }) as typeof fetch;
  const r = await stkQuery("ws_CO_1", fake);
  assertEquals(r.ResultCode, "1032");
  assertEquals(body.CheckoutRequestID, "ws_CO_1");
  assertEquals(body.BusinessShortCode, "174379");
  assertEquals(Object.keys(body).sort().join(","), "BusinessShortCode,CheckoutRequestID,Password,Timestamp");
});
