/* POST /functions/v1/agora-token   { booking_id }
 *
 * The only place a lesson token is minted.
 *
 *   1. who is calling?            the access token is checked against the auth
 *                                 server, so a forged JWT cannot pass
 *   2. is this lesson theirs?     the booking is read with the service key and
 *                                 the role is decided here — learner from
 *                                 bookings.learner_id, tutor from
 *                                 tutor_profiles.profile_id. Nothing is taken
 *                                 from the request body, including the role and
 *                                 the uid, so a learner cannot ask to be a tutor
 *   3. is the room open?          Requested lessons have no room yet, and an
 *                                 ended one stays closed
 *   4. sign a publisher token     with the App Certificate, which exists only as
 *                                 a function secret — never in the repo, never
 *                                 in a table, never in the browser
 *
 * The answer is { appId, uid, token } and nothing else. The App ID is not a
 * secret (it is visible to every client anyway); the certificate never leaves
 * this function.
 */
import { json, preflight } from "../_shared/http.ts";
import { admin, caller } from "../_shared/supa.ts";
import {
  agoraSecrets,
  agoraUid,
  channelFor,
  refusal,
  roomState,
  TICKET_TTL_SECONDS,
  ticketToBody
} from "../_shared/agora.ts";
import { RtcRole, RtcTokenBuilder } from "npm:agora-token@2.0.5";

Deno.serve(async (req) => {
  const pre = preflight(req);
  if (pre) return pre;
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const who = await caller(req);
  if (!who) {
    return json({ error: "Sign in first, then open the lesson link again.", code: "unauthenticated" }, 401);
  }

  let body: { booking_id?: unknown };
  try {
    body = await req.json();
  } catch {
    const r = refusal("no_booking");
    return json({ error: r.message, code: r.code }, r.status);
  }

  const bookingId = Number(String(body.booking_id ?? "").replace(/[^0-9]/g, ""));
  if (!bookingId) {
    const r = refusal("no_booking");
    return json({ error: r.message, code: r.code }, r.status);
  }

  /* ---- 1. the secrets ---- */
  const secrets = agoraSecrets((key) => Deno.env.get(key));
  if (!secrets.ok) {
    const r = refusal("not_configured");
    return json({ error: r.message, code: r.code, missing: secrets.missing }, r.status);
  }

  /* ---- 2. the lesson, and who the caller is in it ---- */
  const db = admin();
  const { data: booking, error: readError } = await db
    .from("bookings")
    .select("id, learner_id, tutor_id, subject, status")
    .eq("id", bookingId)
    .maybeSingle();

  if (readError) return json({ error: "The lesson could not be read. Try again." }, 500);
  if (!booking) {
    const r = refusal("no_lesson");
    return json({ error: r.message, code: r.code }, r.status);
  }

  let role: "tutor" | "learner" | null = booking.learner_id === who.id ? "learner" : null;
  if (!role) {
    const { data: tutor } = await db
      .from("tutor_profiles")
      .select("profile_id")
      .eq("id", booking.tutor_id)
      .maybeSingle();
    if (tutor && tutor.profile_id === who.id) role = "tutor";
  }

  if (!role) {
    /* deliberately the same answer whether the lesson exists or not, so a
       stranger cannot use this endpoint to probe for bookings */
    const r = refusal("not_member");
    return json({ error: r.message, code: r.code }, r.status);
  }

  /* ---- 3. is the room open? ---- */
  const state = roomState(booking.status);
  if (state === "ended") {
    const r = refusal("ended");
    return json({ error: r.message, code: r.code, state: booking.status }, r.status);
  }
  if (state === "waiting") {
    return json(
      {
        error: "This lesson is not confirmed yet, so the room has not opened. The tutor confirms the time first.",
        code: "not_confirmed",
        state: booking.status
      },
      409
    );
  }

  /* ---- 4. the token ---- */
  const uid = agoraUid(who.id);
  const channel = channelFor(bookingId);
  const issuedAt = Math.floor(Date.now() / 1000);
  const expireAt = issuedAt + TICKET_TTL_SECONDS;

  let token = "";
  try {
    token = RtcTokenBuilder.buildTokenWithUid(
      secrets.appId,
      secrets.certificate,
      channel,
      uid,
      RtcRole.PUBLISHER,
      expireAt,
      expireAt
    );
  } catch {
    return json({ error: "The room token could not be signed. Check the Agora secrets on the server." }, 500);
  }

  /* The role is not sent to the browser: the page reads it from lesson_brief(),
     which is the same decision this function just made. */
  const payload = ticketToBody({ appId: secrets.appId, uid, token });
  return json(payload, 200);
});
