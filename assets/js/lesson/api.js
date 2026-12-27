/* ============================================================
   Live lesson — the three calls that need the server.

   Everything that decides something lives behind these calls:
     lesson_brief()    who am I in this lesson, and what is it     (role comes from here)
     agora-token       appId, uid and a signed token               (the certificate never leaves the function)
     lesson_state()    the board, the chat, the notes, the hands    (for a late joiner)

   The browser holds the publishable key and the signed-in person's access
   token, and nothing else. There is no App Certificate in this file, and no
   amount of editing it can produce one.
   ============================================================ */

const API = {
  url: "",
  key: "",
  jwt: "",
  ready: false,
  lastError: ""
};

function apiInit() {
  const cfg = typeof SUPABASE !== "undefined" && SUPABASE ? SUPABASE : {};
  API.url = String(cfg.url || "").replace(/\/+$/, "");
  API.key = String(cfg.anonKey || cfg.key || "");
  const session = storedSession();
  API.jwt = String((session && (session.token || session.access_token)) || "");
  API.ready = Boolean(API.url && API.key);
  return API;
}

function apiHeaders(extra) {
  const h = Object.assign(
    {
      apikey: API.key,
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    extra || {}
  );
  if (API.jwt) h.Authorization = "Bearer " + API.jwt;
  return h;
}

async function apiCall(path, options) {
  const o = options || {};
  if (!API.ready) {
    const err = new Error("This build has no Supabase URL or key, so a lesson cannot be opened.");
    err.code = "not_configured";
    throw err;
  }
  const res = await fetch(API.url + path, {
    method: o.method || "GET",
    headers: apiHeaders(o.headers),
    body: o.body === undefined ? undefined : JSON.stringify(o.body)
  });
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (e) {
    body = null;
  }
  if (!res.ok) {
    const err = new Error(
      (body && (body.message || body.error || body.msg)) || "The server answered " + res.status + "."
    );
    err.code = (body && (body.code || body.error_code)) || String(res.status);
    err.status = res.status;
    err.body = body;
    throw err;
  }
  return body;
}

/* ============================================================
   The demo call — no sign-in, no server

   The rest of the site runs on this device until someone signs in, and the
   lesson page was the one place that refused to: a person clicking a session
   link in the demo build hit a sign-in wall. In demo there is no account to
   sign in with, so the call opens locally instead.

   What that means, exactly, and the page says all of it:
     • your own camera and microphone, in the real call UI (lobby, board, notes,
       chat, hand, clock, settlement) — all of it running in this browser;
     • nobody else can be in the room, because a room is a channel on the
       server and a channel needs a token the server mints for a signed-in
       person. There is no pretending otherwise;
     • nothing is recorded, billed or sent anywhere. The clock and the fee are
       local, and the settlement is marked as a demo settlement.
   ============================================================ */

function demoState() {
  try {
    return JSON.parse(localStorage.getItem("pf-state-v1")) || {};
  } catch (e) {
    return {};
  }
}

function demoBooking(bookingId) {
  const st = demoState();
  const list = Array.isArray(st.bookings) ? st.bookings : [];
  return list.find((b) => String(b && b.id) === String(bookingId)) || null;
}

function demoRate() {
  const st = demoState();
  const rate = Number(st.tutorApp && st.tutorApp.rate);
  return Number.isFinite(rate) && rate > 0 ? Math.round(rate) : 450;
}

/* The same keys lesson_brief() returns, filled from the booking on this device,
   so every screen in the call works without knowing where the brief came from. */
function demoBrief(bookingId, role) {
  const b = demoBooking(bookingId) || {};
  const minutes = Math.max(15, Math.round(Number(b.minutes) || 60));
  const rate = demoRate();
  const fee = Math.max(10, Math.round((rate * minutes) / 60 / 10) * 10);
  const side = role === "tutor" ? "tutor" : "learner";
  /* a group lesson is the same room with more people in it: the tutor's
     invitations are kept on the booking, so the lobby can say how many seats
     were offered instead of pretending it is always two */
  const guests = Array.isArray(b.guests) ? b.guests.filter(Boolean) : [];
  const prof = demoState().profile || {} || {};
  /* empty when the device does not know the tutor's name: "Tutor: your tutor"
     is worse than saying nothing */
  const tutorName = b.tutorName || b.tutor || (side === "tutor" ? "You (demo tutor)" : "");
  const learnerName = b.learner || (side === "learner" ? "You (demo learner)" : "the learner");
  return {
    booking_id: Number(bookingId) || 0,
    role: side,
    state: b.status === "Running" ? "Running" : "Confirmed",
    subject: b.subject || "Demo lesson",
    slot_label: b.slot || "",
    mode_label: b.mode === "In person" ? "In person" : "Online",
    minutes: minutes,
    extra_minutes: Math.max(0, Math.round(Number(b.extraMinutes) || 0)),
    duration_label: minutes + " min",
    started_at: b.startedAt ? new Date(b.startedAt).toISOString() : null,
    ended_at: null,
    server_now: new Date().toISOString(),
    rate_kes: rate,
    fee_kes: fee,
    tutor_name: tutorName,
    learner_name: learnerName,
    my_id: "demo-" + side,
    /* the name field starts with the name this device already knows, and is
       empty (never "You (demo tutor)") when it knows nothing */
    my_name: String(prof.name || "").trim(),
    guests: guests.map((g) => ({ name: typeof g === "string" ? g : g.name || "Learner" })),
    group: guests.length > 0,
    people_total: 2 + guests.length,
    seats_total: 2 + guests.length,
    fee_label: "KSh " + fee.toLocaleString(),
    paid: Boolean(b.paidAt || b.status === "Paid"),
    settlement: null,
    /* the one flag the whole page reads */
    demo: true
  };
}

/* ---------- who am I in this lesson ---------- */
async function apiBrief(bookingId) {
  const rows = await apiCall("/rest/v1/rpc/lesson_brief", {
    method: "POST",
    body: { p_booking: Number(bookingId) }
  });
  const brief = Array.isArray(rows) ? rows[0] : rows;
  return brief && typeof brief === "object" ? brief : null;
}

/* ---------- the token ---------- */
async function apiToken(bookingId) {
  const body = await apiCall("/functions/v1/agora-token", {
    method: "POST",
    body: { booking_id: Number(bookingId) }
  });
  if (!body || !body.appId || !body.token) {
    const err = new Error("The token function did not return a token.");
    err.code = "token_shape";
    throw err;
  }
  return body;
}

/* ---------- the room as it stands, for anyone arriving late ---------- */
async function apiLessonState(bookingId) {
  const rows = await apiCall("/rest/v1/rpc/lesson_state", {
    method: "POST",
    body: { p_booking: Number(bookingId) }
  });
  const state = Array.isArray(rows) ? rows[0] : rows;
  return state && typeof state === "object" ? state : { chat: [], notes: "", strokes: [], hands: [], people: [] };
}

/* ---------- writes ---------- */
async function apiSendChat(bookingId, body) {
  return apiCall("/rest/v1/rpc/lesson_chat", {
    method: "POST",
    body: { p_booking: Number(bookingId), p_body: String(body || "").slice(0, 500) }
  });
}

async function apiSaveNotes(bookingId, body) {
  return apiCall("/rest/v1/rpc/lesson_notes_save", {
    method: "POST",
    body: { p_booking: Number(bookingId), p_body: String(body || "").slice(0, 4000) }
  });
}

async function apiSetHand(bookingId, raised) {
  return apiCall("/rest/v1/rpc/lesson_hand", {
    method: "POST",
    body: { p_booking: Number(bookingId), p_raised: Boolean(raised) }
  });
}

async function apiBoardSave(bookingId, strokes) {
  return apiCall("/rest/v1/rpc/lesson_board_save", {
    method: "POST",
    body: { p_booking: Number(bookingId), p_strokes: strokes }
  });
}

async function apiBoardClear(bookingId) {
  return apiCall("/rest/v1/rpc/lesson_board_clear", {
    method: "POST",
    body: { p_booking: Number(bookingId) }
  });
}

/* ---------- the clock and the settlement ----------
   All five of these are functions in the database, not table writes: the price
   is worked out from the booking's own timestamps, and no browser can name its
   own figure. Each one returns the settlement row as the database sees it. */

async function apiStart(bookingId) {
  const rows = await apiCall("/rest/v1/rpc/lesson_start", {
    method: "POST",
    body: { p_booking: Number(bookingId) }
  });
  const out = Array.isArray(rows) ? rows[0] : rows;
  return out && typeof out === "object" ? out : null;
}

async function apiExtend(bookingId, minutes) {
  const rows = await apiCall("/rest/v1/rpc/lesson_extend", {
    method: "POST",
    body: { p_booking: Number(bookingId), p_minutes: Math.max(5, Math.min(60, Number(minutes) || 15)) }
  });
  const out = Array.isArray(rows) ? rows[0] : rows;
  if (!out || typeof out !== "object") {
    const err = new Error("The lesson could not be extended.");
    err.code = "extend_shape";
    throw err;
  }
  return out;
}

async function apiFinish(bookingId, startedAt) {
  const rows = await apiCall("/rest/v1/rpc/lesson_finish", {
    method: "POST",
    body: {
      p_booking: Number(bookingId),
      p_started_at: startedAt ? new Date(Number(startedAt)).toISOString() : null
    }
  });
  const out = Array.isArray(rows) ? rows[0] : rows;
  if (!out || typeof out !== "object") {
    const err = new Error("The lesson could not be finished.");
    err.code = "finish_shape";
    throw err;
  }
  return out;
}

async function apiSettleOpen(bookingId) {
  const rows = await apiCall("/rest/v1/rpc/lesson_settle_open", {
    method: "POST",
    body: { p_booking: Number(bookingId) }
  });
  const out = Array.isArray(rows) ? rows[0] : rows;
  return out && typeof out === "object" ? out : null;
}

async function apiSign(bookingId, signature, name) {
  const rows = await apiCall("/rest/v1/rpc/lesson_sign", {
    method: "POST",
    body: {
      p_booking: Number(bookingId),
      p_signature: signature,
      p_name: String(name || "").slice(0, 60) || null
    }
  });
  const out = Array.isArray(rows) ? rows[0] : rows;
  if (!out || typeof out !== "object") {
    const err = new Error("The signature was not saved.");
    err.code = "sign_shape";
    throw err;
  }
  return out;
}

/* The lesson follows the same lifecycle as the rest of the app: joining starts
   it, a tutor ending it ends it. The database validates who may move it. */
async function apiMoveLesson(bookingId, status) {
  return apiCall("/rest/v1/bookings?id=eq." + encodeURIComponent(String(bookingId)), {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: { status: String(status) }
  });
}

/* A readable line for each failure, so a person is never shown a blank screen
   or a raw JSON body. The server's own sentence wins when it has one — it knows
   which door was closed. */
function apiErrorText(err) {
  const code = err && err.code;
  const msg = String((err && err.message) || "");
  if (code === "not_configured" && /supabase url/i.test(msg)) {
    return "This build has no Supabase project configured, so the lesson room cannot start. Set the URL and the publishable key.";
  }
  if (code === "not_configured") {
    /* the client names the situation, never the secret: the certificate lives
       in the edge function's environment and nowhere else */
    return "The room is not switched on yet: this Supabase project is missing the Agora App ID and App Certificate secrets. Add both under Project settings → Edge functions → Secrets, then open the lesson again.";
  }
  if (err && err.status === 401) {
    return "You are not signed in on this device. Sign in, then open the lesson link again.";
  }
  if (err && (err.status === 404 || String(code) === "NOT_FOUND")) {
    return "The video function has not been deployed on this project yet. Run: supabase functions deploy agora-token — then open the lesson link again.";
  }
  if (code === "not_member") {
    return "This lesson is not yours. Ask the person who sent the link to check the lesson, or sign in with the account that booked it.";
  }
  if (code === "no_lesson") return "This lesson link does not match a lesson. Ask for the link again.";
  if (code === "ended")
    return "This lesson has already ended, so the room is closed. The board and the notes are saved with it.";
  if (code === "not_open") return "This lesson is not open for a room right now. Check it on your sessions page.";
  if (msg) return msg;
  return "Something went wrong. Try again.";
}
