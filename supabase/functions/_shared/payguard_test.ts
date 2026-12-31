/* The security rules around money, tested as rules.
 *
 *   npm run test:functions          (deno test --allow-env supabase/functions/_shared/)
 */
import {
  callbackToken,
  queryVerdict,
  THROTTLE,
  TEST_THROTTLE,
  throttle,
  testPromptAllowed,
} from "./payguard.ts";

function assert(ok: unknown, why: string) {
  if (!ok) throw new Error(why);
}
function eq<T>(got: T, want: T, why: string) {
  if (got !== want) throw new Error(`${why}: got ${String(got)}, want ${String(want)}`);
}

/* ---------- S5 · the callback token ---------- */

Deno.test("S5: no token configured means no callback is trusted", () => {
  const v = callbackToken("", "anything");
  eq(v.ok, false, "an unset token refuses the callback");
  eq(v.code, "no_callback_token", "and names the cause");
  assert(/MPESA_CALLBACK_TOKEN/.test(v.why || ""), "the sentence names the secret to set");
  assert(/Secrets/.test(v.why || ""), "and where to set it");
});

Deno.test("S5: an unset token is not a reason to accept an empty one either", () => {
  eq(callbackToken("", "").ok, false, "empty against empty is still refused");
});

Deno.test("S5: a wrong token is refused", () => {
  const v = callbackToken("s3cret", "guess");
  eq(v.ok, false, "wrong token refused");
  eq(v.code, "bad_callback_token", "and named");
});

Deno.test("S5: a missing token on the request is refused even when one is configured", () => {
  eq(callbackToken("s3cret", "").ok, false, "absent token refused");
});

Deno.test("S5: the right token is accepted, and nothing else", () => {
  eq(callbackToken("s3cret", "s3cret").ok, true, "matching token accepted");
  eq(callbackToken("s3cret", "s3cret ").ok, false, "a trailing space is not the token");
});

/* ---------- S5 · what a query answer means ---------- */

Deno.test("S5: a query that has not answered yet is pending, never success", () => {
  eq(queryVerdict({}, 500).status, "pending", "no ResultCode");
  eq(queryVerdict({ ResultCode: "" }, 500).status, "pending", "empty ResultCode");
  eq(queryVerdict({ ResultCode: "not-a-number" }, 500).status, "pending", "junk ResultCode");
});

Deno.test("S5: ResultCode 0 with the right amount is a success", () => {
  const v = queryVerdict({ ResultCode: "0", ResultDesc: "The service request is processed successfully." }, 500);
  eq(v.status, "success", "code 0");
});

Deno.test("S5: a query that reports a different amount is a failure, not a success", () => {
  const v = queryVerdict(
    { ResultCode: 0, CallbackMetadata: { Item: [{ Name: "Amount", Value: 1 }] } },
    500,
  );
  eq(v.status, "failed", "amount mismatch");
  assert(/1 against 500/.test(v.why), "the sentence carries both figures");
});

Deno.test("S5: a receipt in the query is carried through", () => {
  const v = queryVerdict(
    { ResultCode: 0, CallbackMetadata: { Item: [{ Name: "Amount", Value: 500 }, { Name: "MpesaReceiptNumber", Value: "QK7ABCDEFG" }] } },
    500,
  );
  eq(v.receipt, "QK7ABCDEFG", "the receipt survives");
});

Deno.test("S5: each way a person can fail has its own sentence", () => {
  assert(/cancelled/.test(queryVerdict({ ResultCode: 1032 }, 500).why), "cancelled by the user");
  assert(/timed out|PIN/.test(queryVerdict({ ResultCode: 1037 }, 500).why), "timeout");
  assert(/PIN/.test(queryVerdict({ ResultCode: 2001 }, 500).why), "wrong PIN");
  assert(/enough money/.test(queryVerdict({ ResultCode: 1 }, 500).why), "no money");
  eq(queryVerdict({ ResultCode: 9999 }, 500).status, "failed", "an unknown code is a failure");
});

/* ---------- S6 · who may ask for a prompt ---------- */

Deno.test("S6: the connection test is admin only", () => {
  eq(testPromptAllowed("admin").ok, true, "an admin may test");
  const learner = testPromptAllowed("student");
  eq(learner.ok, false, "a learner may not");
  eq(learner.code, "admin_only", "and it says why");
  assert(/administrator/i.test(learner.why || ""), "in words");
  eq(testPromptAllowed("tutor").ok, false, "nor may a tutor");
  eq(testPromptAllowed(null).ok, false, "and not an anonymous caller");
});

Deno.test("S6: three prompts per ten minutes per person", () => {
  eq(THROTTLE.limit, 3, "three");
  eq(THROTTLE.windowMinutes, 10, "ten minutes");
  eq(throttle(0).ok, true, "the first is allowed");
  eq(throttle(2).ok, true, "the third is allowed");
  eq(throttle(3).ok, false, "the fourth is not");
});

Deno.test("S6: the refusal is a sentence, not a 429", () => {
  const v = throttle(3, THROTTLE, "number");
  assert(/3 prompts to this number in 10 minutes/.test(v.why || ""), `got: ${v.why}`);
  assert(/wait/i.test(v.why || ""), "it says what to do");
  eq(v.retryAfterSeconds, 600, "and how long");
});

Deno.test("S6: the test prompt is rarer than a lesson prompt", () => {
  eq(TEST_THROTTLE.windowMinutes, 60, "an hour");
  eq(throttle(3, TEST_THROTTLE).ok, false, "three in an hour is the ceiling");
  eq(throttle(2, TEST_THROTTLE).ok, true, "two is not");
});

Deno.test("S6: the account and the number are limited separately", () => {
  eq(throttle(3, THROTTLE, "account").ok, false, "the account can run out");
  eq(throttle(0, THROTTLE, "number").ok, true, "while a fresh number is still fine");
});
