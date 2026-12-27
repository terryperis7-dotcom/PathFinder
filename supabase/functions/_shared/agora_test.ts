/* The parts of the Agora function that can be checked without a network. */

import { agoraSecrets, agoraUid, channelFor, refusal, roomState, TICKET_TTL_SECONDS, ticketToBody } from "./agora.ts";

function assertEquals<T>(actual: T, expected: T, message?: string) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error((message ? message + ": " : "") + "expected " + b + ", got " + a);
}

function assert(ok: unknown, message: string) {
  if (!ok) throw new Error(message);
}

Deno.test("secrets: both missing is said plainly", () => {
  const s = agoraSecrets(() => undefined);
  assertEquals(s.ok, false);
  assertEquals(s.missing, ["AGORA_APP_ID", "AGORA_APP_CERTIFICATE"]);
});

Deno.test("secrets: only the certificate missing names only that one", () => {
  const s = agoraSecrets((k) => (k === "AGORA_APP_ID" ? "abcdef0123" : undefined));
  assertEquals(s.ok, false);
  assertEquals(s.missing, ["AGORA_APP_CERTIFICATE"]);
});

Deno.test("secrets: whitespace is not a secret", () => {
  /* Only the two canonical names are answered. This test used to answer "abc"
     for every other name, and once the function accepted the certificate under
     several spellings (AGORA_CERT, AGORA_PRIMARY_CERTIFICATE, …) it correctly
     found that "abc" — so the test was measuring the aliases, not the spaces.
     The question here is one thing: is a value made of spaces treated as set? */
  const s = agoraSecrets((k) =>
    k === "AGORA_APP_ID" ? "abcdef0123" : k === "AGORA_APP_CERTIFICATE" ? "   " : undefined
  );
  assertEquals(s.ok, false);
  assertEquals(s.missing, ["AGORA_APP_CERTIFICATE"]);
  assertEquals(s.certificate, "");
});

Deno.test("secrets: spaces around a real value are not part of it", () => {
  /* a value pasted from a note or a chat carries a newline; it must still work */
  const s = agoraSecrets((k) =>
    k === "AGORA_APP_ID" ? "  abcdef0123\n" : k === "AGORA_APP_CERTIFICATE" ? "\t cert-value  " : undefined
  );
  assertEquals(s.ok, true);
  assertEquals(s.appId, "abcdef0123");
  assertEquals(s.certificate, "cert-value");
});

Deno.test("secrets: a blank name does not hide the same secret under another", () => {
  /* the flip side, and the behaviour that broke the test above: a name that
     holds only spaces must not stop the search, or somebody who pasted the
     certificate under AGORA_CERT would be told it is missing */
  const s = agoraSecrets((k) =>
    k === "AGORA_APP_ID" ? "abcdef0123" : k === "AGORA_APP_CERTIFICATE" ? "   " : k === "AGORA_CERT" ? "cert-value" : undefined
  );
  assertEquals(s.ok, true);
  assertEquals(s.certificate, "cert-value");
});

Deno.test("secrets: a certificate saved under another name still counts", () => {
  /* the dashboard, the CLI and the Agora console each label it differently, and
     a function that insists on one label tells somebody who has just typed the
     secret in that it is missing */
  const s = agoraSecrets((k) =>
    k === "AGORA_APPID" ? "abcdef0123" : k === "AGORA_PRIMARY_CERTIFICATE" ? "cert-value" : undefined
  );
  assertEquals(s.ok, true);
  assertEquals(s.appId, "abcdef0123");
  assertEquals(s.certificate, "cert-value");
});

Deno.test("secrets: the canonical names still win when both are set", () => {
  const s = agoraSecrets((k) =>
    k === "AGORA_APP_ID"
      ? "canonical-id"
      : k === "AGORA_APPID"
        ? "other-id"
        : k === "AGORA_APP_CERTIFICATE"
          ? "canonical-cert"
          : k === "AGORA_CERT"
            ? "other-cert"
            : undefined
  );
  assertEquals(s.appId, "canonical-id");
  assertEquals(s.certificate, "canonical-cert");
});

Deno.test("uid: stable for the same person, different between people", () => {
  const a = "4d1c0a52-6a1f-4a9b-9c1e-3f0a2b7d8e11";
  const b = "9a7b3f10-2c4d-4e88-8a11-77c0de5a1b22";
  assertEquals(agoraUid(a), agoraUid(a));
  assert(agoraUid(a) !== agoraUid(b), "two people must not share a uid");
  assert(agoraUid(a) > 0 && agoraUid(a) <= 2147483646, "uid must be a positive 31-bit number");
});

Deno.test("uid: empty input still yields a usable number", () => {
  const uid = agoraUid("");
  assert(Number.isInteger(uid) && uid >= 1, "uid must be an integer");
});

Deno.test("channel: the lesson is the channel", () => {
  assertEquals(channelFor(1042), "lesson-1042");
  assertEquals(channelFor("1042"), "lesson-1042");
  assertEquals(channelFor("b=1042"), "lesson-1042");
  assertEquals(channelFor(""), "");
});

Deno.test("ticket: the browser receives three fields and nothing else", () => {
  const body = ticketToBody({ appId: "app123", uid: 77, token: "007abc" });
  assertEquals(Object.keys(body).sort(), ["appId", "token", "uid"]);
  assertEquals(body.appId, "app123");
  assert(!("certificate" in body), "the certificate must never be in the body");
  assert(!("channel" in body), "the browser derives the channel from the lesson id");
});

Deno.test("ticket: the TTL is an hour", () => {
  assertEquals(TICKET_TTL_SECONDS, 3600);
});

Deno.test("room state: every session is a video session, so a request opens too", () => {
  assertEquals(roomState("Requested"), "open");
  assertEquals(roomState("Confirmed"), "open");
  assertEquals(roomState("Running"), "open");
  assertEquals(roomState("Ended"), "ended");
  assertEquals(roomState("Paid"), "ended");
  assertEquals(roomState("Completed"), "ended");
  assertEquals(roomState("Cancelled"), "ended");
  assertEquals(roomState("Declined"), "ended");
  assertEquals(roomState("something else"), "waiting");
});

Deno.test("refusal: every closed door has a sentence", () => {
  const reasons = ["no_lesson", "not_member", "ended", "not_configured", "no_booking", "something else"];
  reasons.forEach((r) => {
    const out = refusal(r);
    assert(out.message.length > 20, r + " needs a real sentence, not a code");
    assert(out.status >= 400, r + " must carry an http status");
    assert(/^[a-z_]+$/.test(out.code), r + " must carry a machine code");
  });
});

Deno.test("refusal: a stranger is told the lesson is not theirs, not that it exists", () => {
  const out = refusal("not_member");
  assertEquals(out.status, 403);
  assert(/not yours/i.test(out.message), "the message must be recognisable");
});

Deno.test("refusal: the missing-secret case names the fix", () => {
  assert(/secret/i.test(refusal("not_configured").message), "say what is missing");
});
