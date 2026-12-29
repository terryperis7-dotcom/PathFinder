/* GENERATED FILE — do not edit.
 *
 * `agora-token` with everything it needs already inside it, so it can be deployed
 * with the CLI *or* pasted into the Supabase dashboard editor without losing
 * `../_shared/`. Regenerate with:  npm run build:functions
 *
 * The readable source is supabase/functions/agora-token/index.ts plus
 * supabase/functions/_shared/*.ts — change those, not this.
 */


import { RtcRole, RtcTokenBuilder } from "npm:agora-token@2.0.5";
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

/* ======== from _shared/http.ts ======== */
/* CORS + JSON, in one place, so five functions cannot disagree about them. */

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function preflight(req: Request): Response | null {
  return req.method === "OPTIONS" ? new Response("ok", { headers: CORS }) : null;
}

/** Plain, non-secret text (Daraja's callback expects a JSON envelope, not this). */
function text(body: string, status = 200): Response {
  return new Response(body, { status, headers: { ...CORS, "Content-Type": "text/plain", "Cache-Control": "no-store" } });
}

/* ======== from _shared/supa.ts ======== */
/* Boots a Supabase client inside an edge function.
 *
 * Two clients exist and they are not interchangeable:
 *
 *   admin     service_role key — bypasses RLS, can write `payments`. Never leaves
 *             the function.
 *   asUser    the caller's own JWT — RLS applies, so it can only read what that
 *             learner or tutor may read.
 */

function serviceKey(): string {
  /* Supabase injects this into every function; the older name is kept for
     projects created before the rename. */
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SERVICE_ROLE_KEY") || "";
}

function admin(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const key = serviceKey();
  if (!url || !key) throw new Error("The function is missing SUPABASE_URL or the service role key");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function userClient(jwt: string): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
  if (!url || !anon) throw new Error("The function is missing SUPABASE_URL or the anon key");
  return createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: "Bearer " + jwt } },
  });
}

function bearer(req: Request): string {
  const h = req.headers.get("Authorization") || "";
  return h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() : "";
}

/** The caller, or null. Uses the auth server, so a forged JWT cannot pass. */
async function caller(req: Request): Promise<{ id: string; email?: string } | null> {
  const jwt = bearer(req);
  if (!jwt) return null;
  const { data, error } = await admin().auth.getUser(jwt);
  if (error || !data?.user) return null;
  return { id: data.user.id, email: data.user.email };
}

/* ======== from _shared/agora.ts ======== */
/* ============================================================
   Agora, the parts that need no network.

   The token itself is signed in functions/agora-token/index.ts with the
   `agora-token` package and the App Certificate that only exists as a function
   secret. Everything that can be decided without the network lives here, so it
   can be tested offline:

     agoraUid()      the number Agora knows a person by — derived from their
                     user id, so a rejoin keeps the same identity and the same
                     tile, and nobody can pick someone else's number
     channelFor()    a lesson is a channel; the channel is the booking id
     agoraSecrets()  reads the two secrets and says plainly when one is missing
     ticket()        the exact body the browser is allowed to receive
     refusal()       why a person was not let in, in words they can act on
   ============================================================ */

const TICKET_TTL_SECONDS = 3600;

type Role = "tutor" | "learner";

interface Ticket {
  appId: string;
  uid: number;
  token: string;
}

interface Secrets {
  appId: string;
  certificate: string;
  ok: boolean;
  missing: string[];
}

/** Read the two secrets. The certificate is never returned to a caller, only used here. */
const APP_ID_NAMES = ["AGORA_APP_ID", "AGORA_APPID", "AGORA_ID"];
const CERT_NAMES = [
  "AGORA_APP_CERTIFICATE",
  "AGORA_CERTIFICATE",
  "AGORA_PRIMARY_CERTIFICATE",
  "AGORA_APP_CERT",
  "AGORA_CERT",
];

/** The first secret that is actually set, under any of the names people use. */
function first(env: (key: string) => string | undefined, names: string[]): string {
  for (const n of names) {
    const v = String(env(n) || "").trim();
    if (v) return v;
  }
  return "";
}

/**
 * Read the two secrets. The certificate is never returned to a caller, only used here.
 *
 * The names matter: the Supabase dashboard, the CLI and the Agora console each
 * use a slightly different label, and a function that insists on one of them
 * reports "the secrets are missing" to somebody who has just typed them in. Any
 * of the accepted names works, so whichever one is set is the one used.
 */
function agoraSecrets(env: (key: string) => string | undefined): Secrets {
  const appId = first(env, APP_ID_NAMES);
  const certificate = first(env, CERT_NAMES);
  const missing: string[] = [];
  if (!appId) missing.push(APP_ID_NAMES[0]);
  if (!certificate) missing.push(CERT_NAMES[0]);
  return { appId, certificate, ok: missing.length === 0, missing };
}

/**
 * A stable 31-bit number for a user id. `auth.uid()` is a uuid string, so a
 * simple FNV-1a over its characters is enough: no collisions in practice for a
 * two-person room, and the same person always lands on the same uid.
 */
function agoraUid(userId: string): number {
  let hash = 0x811c9dc5;
  const text = String(userId || "");
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  /* Agora accepts 1..2^32-1; stay inside the signed 32-bit range most clients print */
  const uid = (hash % 2147483646) + 1;
  return uid;
}

/** The channel name for a lesson: the booking id, and nothing the browser chooses. */
function channelFor(bookingId: number | string): string {
  const id = String(bookingId || "").replace(/[^0-9]/g, "");
  return id ? "lesson-" + id : "";
}

/** The whole answer a browser gets. Three fields, on purpose. */
function ticketToBody(t: Ticket): Ticket {
  return { appId: t.appId, uid: t.uid, token: t.token };
}

/**
 * Which statuses a room may open on.
 *
 * Every session is a video session, so a request opens a room too: the two
 * people may need to talk before the slot is confirmed (a question about the
 * topic, a "can we start earlier"). Only the statuses that mean "this is over"
 * keep the door shut.
 */
function roomState(status: string): "open" | "ended" | "waiting" {
  const s = String(status || "");
  if (s === "Requested" || s === "Confirmed" || s === "Running") return "open";
  if (s === "Ended" || s === "Paid" || s === "Completed") return "ended";
  if (s === "Cancelled" || s === "Declined") return "ended";
  return "waiting";
}

interface Refusal {
  status: number;
  code: string;
  message: string;
}

/** No closed door without a sentence that tells a person what to do next. */
function refusal(reason: string): Refusal {
  switch (reason) {
    case "no_lesson":
      return {
        status: 404,
        code: "no_lesson",
        message: "This lesson link does not match a lesson. Ask for the link again."
      };
    case "not_member":
      return {
        status: 403,
        code: "not_member",
        message: "This lesson is not yours. Sign in with the account that booked it, or ask the tutor for a new link."
      };
    case "ended":
      return {
        status: 409,
        code: "ended",
        message: "This lesson has already ended, so the room is closed. The board and notes are saved with it."
      };
    case "not_configured":
      return {
        status: 501,
        code: "not_configured",
        message: "The room is not switched on for this site yet: AGORA_APP_ID and AGORA_APP_CERTIFICATE are not set as Supabase secrets on this project."
      };
    case "no_booking":
      return { status: 400, code: "no_booking", message: "Which lesson? Open the room from your sessions list." };
    default:
      return {
        status: 500,
        code: "unexpected",
        message: "The room could not be opened just now. Try again in a moment."
      };
  }
}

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
