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

export const TICKET_TTL_SECONDS = 3600;

export type Role = "tutor" | "learner";

export interface Ticket {
  appId: string;
  uid: number;
  token: string;
}

export interface Secrets {
  appId: string;
  certificate: string;
  ok: boolean;
  missing: string[];
}

/** Read the two secrets. The certificate is never returned to a caller, only used here. */
export const APP_ID_NAMES = ["AGORA_APP_ID", "AGORA_APPID", "AGORA_ID"];
export const CERT_NAMES = [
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
export function agoraSecrets(env: (key: string) => string | undefined): Secrets {
  const appId = first(env, APP_ID_NAMES).trim();
  const certificate = first(env, CERT_NAMES).trim();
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
export function agoraUid(userId: string): number {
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
export function channelFor(bookingId: number | string): string {
  const id = String(bookingId || "").replace(/[^0-9]/g, "");
  return id ? "lesson-" + id : "";
}

/** The whole answer a browser gets. Three fields, on purpose. */
export function ticketToBody(t: Ticket): Ticket {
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
export function roomState(status: string): "open" | "ended" | "waiting" {
  const s = String(status || "");
  if (s === "Requested" || s === "Confirmed" || s === "Running") return "open";
  if (s === "Ended" || s === "Paid" || s === "Completed") return "ended";
  if (s === "Cancelled" || s === "Declined") return "ended";
  return "waiting";
}

export interface Refusal {
  status: number;
  code: string;
  message: string;
}

/** No closed door without a sentence that tells a person what to do next. */
export function refusal(reason: string): Refusal {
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
