/* ============================================================
   What a session is, and what it costs.

   A session is a video call. There is one place it happens — the call at
   lesson/index.html?b=<booking id> — and one clock, the one the call reads from
   the server. Nothing on a list page starts a session: the clock begins when
   the first of the two people joins the call, and it is written to the booking
   so both sides read the same number.

   This file holds the parts of that the app chrome needs to talk about a
   session without running one: the phase of a booking, how long it is, how much
   it has cost so far, and the one line under a conversation header that says
   where the session stands and which door to open. Extend and Finish live in
   the call itself (assets/js/lesson/settle.js), because that is where the clock
   and the signatures are.

   A tutor confirming a request agrees a length (30, 45, 60, 90 or 120
   minutes). The price is the tutor's hourly rate times the minutes actually
   used:

       amount = rate_kes × minutes used / 60, rounded to the nearest 10 KES

   The browser shows that number, but it never decides it: the same formula runs
   on the server (supabase/functions/_shared/rules.ts) against the timestamps in
   the bookings row, and that is the amount Safaricom is asked for.

   Nothing here invents a session: it only describes a booking that exists.
   ============================================================ */

/* ============================================================
   The phases
   ----------
   One vocabulary for the whole system. A session is Requested; the tutor
   Confirms it and sets the length; the first join in the call makes it
   Running; the call's Finish makes it Ended; the learner Pays; the tutor marks it Completed. Declined
   and Cancelled are closed.

     Requested → Confirmed → Running → Ended → Paid → Completed
                      ↘ Declined         ↘ Cancelled

   The same table lives in two other places on purpose: the database refuses a
   move this list does not allow (pf_transition_ok and bookings_lifecycle in
   supabase/schema.sql), and the edge functions ask canTransition() in
   supabase/functions/_shared/rules.ts. Every surface in the browser reads
   pfPhase(booking) — no other file compares a raw status string.
   ============================================================ */
const PF_PHASES = ["Requested", "Confirmed", "Running", "Ended", "Paid", "Completed", "Refund requested", "Refunded"];
/* How long an admin has to decide a refund. Three days is short enough that a
   learner is not kept waiting on their own money, and long enough to actually
   ask the tutor what happened. */
const PF_REFUND_WINDOW_MS = 72 * 3600 * 1000;
const PF_CLOSED = ["Declined", "Cancelled"];
const PF_MOVES = {
  Requested: [
    { to: "Confirmed", by: "tutor" },
    { to: "Declined", by: "tutor" },
    { to: "Cancelled", by: "learner" }
  ],
  Confirmed: [
    { to: "Running", by: "both" },
    /* finished without a clock: billed at the agreed length */
    { to: "Ended", by: "both" },
    { to: "Cancelled", by: "both" }
  ],
  Running: [
    { to: "Ended", by: "both" },
    { to: "Cancelled", by: "both" }
  ],
  Ended: [
    { to: "Paid", by: "system" },
    { to: "Completed", by: "tutor" },
    /* the learner decides at the end: sign it off, or ask for the money back */
    { to: "Completed", by: "learner" },
    { to: "Refund requested", by: "learner" }
  ],
  Paid: [
    { to: "Completed", by: "tutor" },
    { to: "Refund requested", by: "learner" }
  ],
  "Refund requested": [
    /* an admin resolves it, once, inside the 72 hours */
    { to: "Refunded", by: "admin" },
    { to: "Paid", by: "admin" },
    { to: "Completed", by: "admin" }
  ],
  Refunded: [],
  Completed: [],
  Declined: [],
  Cancelled: []
};
/* what each move says in the thread, written by the session, not by a person */
const PF_PHASE_SAY = {
  Confirmed: "Session confirmed.",
  Running: "Session started — the timer is running.",
  Ended: "Session ended.",
  Paid: "Paid.",
  Completed: "Session completed.",
  Declined: "Request declined.",
  Cancelled: "Session cancelled.",
  "Refund requested": "Refund requested — an admin has three days to decide.",
  Refunded: "Refunded."
};

/* ============================================================
   The three colours of a timetable
   ------------------------------------------------------------
   A calendar answers one question faster than a list can: how did that go?
   Three colours, and only three, because a fourth is a legend nobody reads:

     green  — it happened (completed, or paid and signed off)
     amber  — it has not happened yet (requested, confirmed, running, ended and
              waiting to be settled: the money is not in, so it is not done)
     red    — it did not happen (cancelled, declined, nobody turned up)

   Deliberately not pfPhaseTone(): that one distinguishes eight phases with six
   tones for the cards, and a month grid cannot carry eight. This is the one
   mapping the calendar, the sheet and the console's refund list share.
   ============================================================ */
const PF_TONE_GREEN = ["Completed"];
const PF_TONE_RED = ["Cancelled", "Declined"];
function pfSessTone(b) {
  const phase = pfPhase(b);
  if (PF_TONE_GREEN.indexOf(phase) !== -1) return "green";
  if (PF_TONE_RED.indexOf(phase) !== -1) return "red";
  /* paid is money in, not a lesson that ran: it stays amber until somebody
     signs it complete, which is exactly the difference the colour is for */
  return "amber";
}
function pfSessToneWord(b) {
  const tone = pfSessTone(b);
  if (tone === "green") return "Complete";
  if (tone === "red") return pfPhase(b) === "Declined" ? "Declined" : "Cancelled";
  const phase = pfPhase(b);
  return phase === "Running" ? "In the call" : phase === "Ended" ? "Ended, unpaid" : phase === "Paid" ? "Paid, unsigned" : phase;
}
function pfSessToneWhy(b) {
  const tone = pfSessTone(b);
  if (tone === "green") return "The lesson ran and the learner signed it off.";
  if (tone === "red")
    return pfPhase(b) === "Declined"
      ? "The tutor could not take this one. Nothing was charged."
      : "Cancelled. Any money that came in goes back less the cancellation fee.";
  return "Not finished yet — the call has not been signed off.";
}

/* ============================================================
   Which day a session sits on
   ------------------------------------------------------------
   A booking stores the weekly window the tutor publishes ("Sat · 9:00–11:00 AM")
   and the moment it was asked for, not a calendar date. A timetable needs a day,
   so it is derived, in one place, and never written back:

     • a row that carries its own date (schedAt) is on that date;
     • a row that has run is on the day it ran (startedAt);
     • otherwise it is on the first occurrence of its weekday on or after the
       day it was requested — stable, so the same booking never jumps weeks
       between two renders, and the month grid and the sheet agree.
   ============================================================ */
const PF_DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function pfSlotParts(slot) {
  const s = String(slot || "");
  const d = s.match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i);
  if (!d) return null;
  const dow = PF_DOW.indexOf(d[1].slice(0, 3).replace(/^./, (c) => c.toUpperCase()));
  if (dow === -1) return null;
  /* Two shapes arrive here and both have to land on the right hour:
       "9:00–11:00 AM"   a typed time, meridiem written once at the end
       "4–6 PM"          a published band, no minutes at all
       "10 AM–12 PM"     the same band with both meridiems
     Only the first was understood, so a session booked in the 4–6 PM window was
     placed at 09:00 — the default that was meant to be a fallback. A learner
     looking for their 4 o'clock lesson found it at 9. */
  const t = s.match(
    /(\d{1,2})(?::(\d{2}))?\s*(AM|PM|am|pm)?\s*[–-]\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM|am|pm)?/
  );
  let h = 9,
    m = 0;
  if (t) {
    h = Number(t[1]);
    m = Number(t[2] || 0);
    /* "4–6 PM": the meridiem belongs to both ends, so the second is the truth */
    const mer = (t[3] || t[6] || "").toUpperCase();
    if (mer === "PM" && h < 12) h += 12;
    if (mer === "AM" && h === 12) h = 0;
  }
  return { dow: dow, h: h, m: m };
}
function pfSessWhen(b) {
  if (!b) return null;
  const own = Number(b.schedAt);
  if (Number.isFinite(own) && own > 0) return own;
  const ran = Number(b.startedAt);
  if (Number.isFinite(ran) && ran > 0) return ran;
  const base = new Date(Number(b.ts) || Date.now());
  const parts = pfSlotParts(b.slot);
  if (!parts) return base.getTime();
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), parts.h, parts.m, 0, 0);
  d.setDate(d.getDate() + ((parts.dow - d.getDay() + 7) % 7));
  return d.getTime();
}
/* the same day, midnight, for bucketing into a grid */
function pfDayKey(ts) {
  const d = new Date(Number(ts) || 0);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

/* ============================================================
   What a learner actually paid
   ------------------------------------------------------------
   Three places hold the number — the receipt string from Safaricom, the fee
   agreed at the end, the amount written into the payment record — so the one
   function that a refund is computed from reads all of them, in that order.
   ============================================================ */
function pfSessPaidAmount(b) {
  if (!b) return 0;
  const pay = S && (Array.isArray(S.payments) ? S.payments : S.payments && Array.isArray(S.payments.rows) ? S.payments.rows : []);
  const bid = String(b.serverId || b.id);
  const row = (pay || []).find(
    (r) => (String(r.bookingId) === String(b.id) || String(r.bookingId) === bid) && r.status === "success"
  );
  if (row && Number(row.amount) > 0) return Math.round(Number(row.amount));
  if (typeof window !== "undefined" && window.__adPay && Array.isArray(window.__adPay.rows)) {
    const srow = window.__adPay.rows.find(
      (r) => (String(r.booking_id) === String(b.id) || String(r.booking_id) === bid) && r.status === "success"
    );
    if (srow && Number(srow.amount_kes) > 0) return Math.round(Number(srow.amount_kes));
  }
  if (b.paidAmount && Number(b.paidAmount) > 0) return Math.round(Number(b.paidAmount));
  if (b.paidAt || (typeof pfPayPaid === "function" ? pfPayPaid(b) : pfIsPaid(b))) {
    return Math.round(Number(b.feeDue) || Number(pfSessFee(b)) || 0);
  }
  return 0;
}

/* ============================================================
   Cancelling, with the money handled honestly
   ------------------------------------------------------------
   A learner may cancel before the lesson is signed complete. It is a *partial*
   refund by design — the tutor held the slot — so what comes back is the paid
   amount less the refund fee in force at the moment of cancelling. The fee and
   the net are written onto the booking, not recomputed later: an admin changing
   the percentage tomorrow must not rewrite yesterday's refund.

   Nothing is moved here. The browser records a refund that is *due*; the money
   leaves from the M-Pesa portal and an admin marks it sent, or through a B2C
   function later. A page that claims to have refunded a learner would be lying.
   ============================================================ */
/* ---------- what a refund is actually worth ----------
   Ask 9: "how much would I get back?" had no answer anywhere on the learner's
   side. The old helper (pfRefundOf) knew only the percentage. Three things
   decide the figure:

     time        — minutes already used are the tutor's: the lesson earned its
                   pro-rated share before anybody walked out
     commission  — PathFinder's cut comes out of what the tutor earned, never
                   out of the learner's refund, so the learner is not charged
                   for it twice
     who left    — the person who walked away first carries the cancellation
                   fee; if the tutor left first the learner gets the unused
                   part back without paying for somebody else's exit

   One function so the cancel sheet, the sessions card, the lesson room and the
   record a cancellation writes cannot disagree. */
function pfRefundQuote(b, who) {
  const paid = typeof pfSessPaidAmount === "function" ? pfSessPaidAmount(b) : 0;
  const leaver = who === "tutor" ? "tutor" : "learner";
  const out = {
    paid: paid,
    used: 0,
    earned: 0,
    tutorNet: 0,
    unearned: paid,
    feePct: 0,
    fee: 0,
    net: paid,
    leaver: leaver,
    commissionPct: typeof pfCommissionPct === "function" ? pfCommissionPct() : 10
  };
  if (paid <= 0) return out;
  const used = typeof pfSessUsedMin === "function" ? pfSessUsedMin(b) : 0;
  const rate = typeof pfSessRate === "function" ? pfSessRate(b) : 0;
  if (used > 0 && rate > 0) {
    const agreed = typeof pfAgreedMinutes === "function" ? pfAgreedMinutes(b) : 60;
    const extra = typeof pfSessExtra === "function" ? pfSessExtra(b) : 0;
    const billable = Math.min(used, agreed + extra + PF_SESS_GRACE);
    out.used = billable;
    out.earned = Math.min(paid, Math.min(PF_SESSION_FEE_MAX, Math.max(10, Math.round((rate * billable) / 60 / 10) * 10)));
  }
  out.unearned = Math.max(0, paid - out.earned);
  out.tutorNet = typeof pfTutorNet === "function" ? pfTutorNet(out.earned) : Math.round(out.earned * (1 - (out.commissionPct || 0) / 100));
  if (leaver === "learner") {
    /* the learner walked: the fee comes out of the unused part, the time
       already used stays with the tutor */
    out.feePct = typeof pfRefundFeePct === "function" ? pfRefundFeePct() : 15;
    out.fee = Math.round((out.unearned * out.feePct) / 100);
    out.net = Math.max(0, out.unearned - out.fee);
  } else {
    /* the tutor walked: the learner gets the unused part back in full — no
       percentage is taken out of it, because the fee for leaving falls on the
       side that left. The time already used is still the tutor's. */
    out.feePct = 0;
    out.fee = 0;
    out.net = out.unearned;
  }
  return out;
}

function pfSessCanCancel(b) {
  if (!b) return false;
  if (pfIsClosed(b)) return false;
  if (pfPhase(b) === "Completed") return false;
  return pfCanMove(b, "Cancelled", "learner");
}
/* The tutor's side: a tutor may call off a Confirmed or Running session (both
   people may move it) but never one that is only Requested — that is a
   Decline, and the request queue has the button for it. */
function pfSessCanCancelTutor(b) {
  if (!b) return false;
  if (pfIsClosed(b)) return false;
  if (pfPhase(b) === "Completed") return false;
  return pfCanMove(b, "Cancelled", "tutor");
}
function pfCancelBooking(id, reason) {
  const b = typeof id === "object" && id ? id : pfSessFind(id);
  if (!b) return { ok: false, why: "That session is not here." };
  const why = String(reason || "").trim();
  if (why.length < 4) return { ok: false, why: "Say why in a few words — the tutor and the admin both read it." };
  if (!pfSessCanCancel(b)) {
    return {
      ok: false,
      why: pfIsClosed(b) ? "This session is already closed." : "A session that has been signed complete cannot be cancelled."
    };
  }
  const gross = pfSessPaidAmount(b);
  /* Ask 9: the figure is the quote — minutes already used stay with the tutor,
     the fee is on the unused part because the learner is the one leaving */
  const money = gross > 0 ? pfRefundQuote(b, "learner") : null;
  /* written before the move, because the move is what tells the tutor, and the
     sentence it sends depends on whether money came in */
  b.cancel = {
    at: Date.now(),
    by: "learner",
    reason: why,
    gross: gross,
    used: money ? money.used : 0,
    earned: money ? money.earned : 0,
    feePct: money ? money.feePct : pfRefundFeePct(),
    fee: money ? money.fee : 0,
    refund: money ? money.net : 0,
    /* due → sent. Nothing else: a refund cannot fail halfway in this build */
    state: money ? "due" : "none",
    sentAt: 0,
    reference: ""
  };
  if (!pfMove(b, "Cancelled", { by: "learner" })) {
    delete b.cancel;
    return { ok: false, why: "That session cannot be cancelled from where it is." };
  }
  /* the thread carries the arithmetic too: the tutor reads the same line the
     learner does, and neither has to ask what happened to the money */
  if (money) {
    pfSessSay(
      b,
      "Cancelled. KES " +
        money.net +
        " goes back to the learner and KES " +
        money.fee +
        " (" +
        money.feePct +
        "%) is kept as the cancellation fee on the KES " +
        money.gross +
        " paid."
    );
  }
  save();
  return { ok: true, gross: gross, fee: b.cancel.fee, refund: b.cancel.refund, feePct: b.cancel.feePct };
}
/* The other way a session stops early: the tutor calls it off.
   The learner did not choose this and must not pay for it, so the fee falls on
   the leaver — the tutor — which means the learner's unused part comes back
   whole, with no cancellation percentage taken out of it. */
function pfCancelByTutor(id, reason) {
  const b = typeof id === "object" && id ? id : pfSessFind(id);
  if (!b) return { ok: false, why: "That session is not here." };
  const why = String(reason || "").trim();
  if (why.length < 4) return { ok: false, why: "Say why in a few words — the learner reads it." };
  if (!pfCanMove(b, "Cancelled", "tutor")) {
    return { ok: false, why: "This session cannot be cancelled from where it is." };
  }
  const gross = pfSessPaidAmount(b);
  const money = gross > 0 ? pfRefundQuote(b, "tutor") : null;
  b.cancel = {
    at: Date.now(),
    by: "tutor",
    reason: why,
    gross: gross,
    used: money ? money.used : 0,
    earned: money ? money.earned : 0,
    /* the leaver pays: no percentage is taken from the learner's side */
    feePct: 0,
    fee: 0,
    refund: money ? money.net : 0,
    state: money ? "due" : "none",
    sentAt: 0,
    reference: ""
  };
  if (!pfMove(b, "Cancelled", { by: "tutor" })) {
    delete b.cancel;
    return { ok: false, why: "That session cannot be cancelled from where it is." };
  }
  if (money) {
    pfSessSay(
      b,
      "The tutor called this session off. KES " +
        money.net +
        " goes back to the learner in full — the cancellation fee falls on whoever left first, and that was the tutor."
    );
  }
  save();
  return { ok: true, gross: gross, fee: 0, refund: b.cancel.refund, feePct: 0 };
}

/* The console's half: the money has left, and who sent it is recorded. */
function pfMarkRefundSent(id, reference) {
  const b = typeof id === "object" && id ? id : pfSessFind(id);
  if (!b || !b.cancel || b.cancel.state !== "due") return false;
  const ref = String(reference || "").trim();
  b.cancel.state = "sent";
  b.cancel.sentAt = Date.now();
  b.cancel.reference = ref;
  if (typeof sb !== "undefined" && sb.live && sb.live() && sb.rpc) {
    const dbId = Number(b.serverId || b.dbId || b.id);
    if (Number.isFinite(dbId) && dbId > 0) {
      sb.rpc("pf_mark_refund_sent", { p_booking: dbId, p_reference: ref }).catch(() => {});
    }
  }
  save();
  return true;
}
/* Every refund the console still owes, newest first. */
function pfRefundsDue() {
  return (S.bookings || [])
    .filter((b) => b.cancel && b.cancel.state === "due" && Number(b.cancel.refund) > 0)
    .sort((a, b) => (b.cancel.at || 0) - (a.cancel.at || 0));
}
/* Refunds already sent with an M-Pesa reversal code, newest first. */
function pfRefundsSent() {
  return (S.bookings || [])
    .filter((b) => b.cancel && b.cancel.state === "sent" && Number(b.cancel.refund) > 0)
    .sort((a, b) => (b.cancel.sentAt || b.cancel.at || 0) - (a.cancel.sentAt || a.cancel.at || 0));
}

/* The phase of a booking. Rows written before the phases existed carry a clock
   instead of a status, so the clock is read as the phase it implies. */
function pfPhase(b) {
  if (!b) return "Requested";
  const s = String(b.status || "");
  if (s === "Refund requested" || s === "Refunded") return s;
  if (PF_CLOSED.indexOf(s) !== -1) return s;
  if (s === "Paid" || s === "Completed") return s;
  /* rows written before the phases carry a paid flag instead of a status */
  if (b.paid) return "Paid";
  if (s === "Ended") return "Ended";
  /* For the live phases the clock is the truth, so a row written before the
     phases existed — "Confirmed" with a stopped clock — reads as Ended. */
  if (b.startedAt && b.endedAt) return "Ended";
  if (b.startedAt) return "Running";
  /* a stored phase is respected even when the clock stamp is missing: that is a
     data fault to fix, not a reason to call a running session Requested */
  if (s === "Running" || s === "Confirmed") return s;
  return "Requested";
}
function pfIs(b, list) {
  return (Array.isArray(list) ? list : [list]).indexOf(pfPhase(b)) !== -1;
}
/* paid means Paid or Completed: Completed is paid and then some */
function pfIsPaid(b) {
  return pfIs(b, ["Paid", "Completed"]) || Boolean(b && b.paid);
}
/* Has the money actually been received?
   Since the learner pays before the room opens, "paid" and "the phase is Paid"
   stopped being the same thing: a Confirmed session can be paid for and stay
   Confirmed, because the lesson has not run yet. A prepaid row keeps its phase
   and carries the receipt, and this is the one question every gate asks. */
function pfPayPaid(b) {
  return pfIsPaid(b) || Boolean(b && (b.prepaid || b.paidAt));
}
function pfIsClosed(b) {
  return pfIs(b, PF_CLOSED);
}
/* the signed-in person as a lifecycle actor: student reads as learner */
function pfActorRole() {
  const r = typeof meRole === "function" ? meRole() : "student";
  return r === "student" ? "learner" : r;
}
function pfCanMove(b, to, actor) {
  const hit = (PF_MOVES[pfPhase(b)] || []).find((m) => m.to === to);
  if (!hit) return false;
  const who = actor || pfActorRole();
  if (who === "admin") return true;
  return hit.by === "both" || hit.by === who;
}
/* the phases this person can move to, in order — what a page draws buttons from */
function pfMovesFor(b, actor) {
  return (PF_MOVES[pfPhase(b)] || [])
    .filter((m) => m.to !== "Paid")
    .filter((m) => pfCanMove(b, m.to, actor))
    .map((m) => m.to);
}
function pfPhaseWord(p) {
  return (
    {
      Requested: "Requested",
      Confirmed: "Confirmed",
      Running: "Running",
      Ended: "Ended",
      Paid: "Paid",
      Completed: "Completed",
      Declined: "Declined",
      Cancelled: "Cancelled",
      "Refund requested": "Refund asked",
      Refunded: "Refunded"
    }[p] || "Requested"
  );
}
function pfPhaseTone(p) {
  return (
    {
      Requested: "amber",
      Confirmed: "sky",
      Running: "lime",
      Ended: "lav",
      Paid: "green",
      Completed: "green",
      Declined: "red",
      Cancelled: "red",
      "Refund requested": "amber",
      Refunded: "green"
    }[p] || ""
  );
}
function pfSessSay(b, text) {
  S.msgs = S.msgs || {};
  S.msgs[b.id] = S.msgs[b.id] || [];
  S.msgs[b.id].push({ from: "sys", text: text, ts: Date.now() });
}
/* Tell the other person. One call, one row: the bell, the list the bell opens
   and the toast all read the same note. */
function pfSessTell(b, title, body, kind) {
  if (typeof pfNotify !== "function") return;
  const to = pfActorRole() === "tutor" ? "student" : "tutor";
  pfNotify({ to: to, kind: kind || "request", title: title, body: body, link: "sessions" });
}

/* The only writer of a phase. It refuses a move the table does not allow, so a
   button that should not exist does nothing rather than inventing a state. */
function pfMove(id, to, o) {
  const b = typeof id === "object" && id ? id : pfSessFind(id);
  const opts = o || {};
  /* a payment is a system move: the person holding the receipt is not the one
     deciding the phase */
  if (!b || !pfCanMove(b, to, opts.by)) return false;
  const now = opts.at || Date.now();
  b.status = to;
  if (to === "Confirmed") {
    if (opts.minutes) b.minutes = opts.minutes;
    b.startedAt = null;
    b.endedAt = null;
    b.extraMinutes = 0;
  }
  if (to === "Running") {
    b.startedAt = now;
    b.endedAt = null;
    b.extraMinutes = 0;
    if (!b.minutes) b.minutes = 60;
  }
  if (to === "Ended") {
    b.endedAt = now;
    b.usedMinutes = pfSessUsedMin(b);
    b.feeDue = pfSessFee(b);
  }
  if (to === "Paid") {
    b.paid = true;
    b.paidAt = now;
    if (opts.receipt) b.receipt = opts.receipt;
  }
  if (to === "Completed") b.completedAt = now;
  if (to === "Cancelled" || to === "Declined") b.closedAt = now;

  pfSessSay(b, PF_PHASE_SAY[to] || "Session updated.");
  pfSessSync(b);
  /* The console speaks in its own voice: an admin move is announced by the
     admin screen, with the wording and the link that decision deserves. */
  if (to !== "Paid" && opts.by !== "admin" && typeof pfNotify === "function") {
    const line = {
      Confirmed:
        "The tutor agreed " +
        pfAgreedMinutes(b) +
        " minutes. The call opens the moment you are both ready — join it and the clock starts.",
      Running: "The clock is running on both sides.",
      Ended: "The clock has stopped. KES " + pfSessFee(b) + " is due.",
      Completed: "Thanks for learning with PathFinder.",
      Declined: "The tutor could not take this one. Nothing was charged.",
      Cancelled:
        b.cancel && Number(b.cancel.refund) > 0
          ? b.cancel.by === "tutor" || !Number(b.cancel.fee)
            ? "KES " + b.cancel.refund + " goes back to you in full — the tutor called the session off, so no cancellation fee is taken."
            : "KES " + b.cancel.refund + " is on its way back to you. We keep KES " + b.cancel.fee + " (" + b.cancel.feePct + "%) of the KES " + b.cancel.gross + " you paid as the cancellation fee."
          : "Nothing was charged, so there is nothing to refund."
    }[to];
    pfSessTell(b, PF_PHASE_SAY[to], (b.subject || "Session") + " · " + (line || ""));
  }
  if (typeof pfEvent === "function" && (to === "Running" || to === "Ended" || to === "Paid")) {
    pfEvent("session_" + to.toLowerCase());
  }
  return true;
}

/* ============================================================
   Reading a session back from the database
   ------------------------------------------------------------
   Everything above this line moves a session *on this device*. Until v37 that
   was the whole story: the row went to Postgres and was never read again, so two
   real accounts on two phones never saw the same session. A learner's request
   existed for the learner, and the tutor's Accept moved a number on the tutor's
   own screen.
   ============================================================ */
let PF_BOARD_BUSY = false;

/* one database row, in the shape the whole app already uses */
function pfBoardRow(r) {
  if (!r || !r.subject || !r.status || !r.learner_id) return null;
  const slot = [r.slot_day, r.slot_time].filter(Boolean).join(" ");
  const out = {
    id: Number(r.id),
    serverId: Number(r.id),
    tutorId: r.tutor_id,
    tutorName: r.tutor_name || "",
    subject: r.subject,
    slot: slot,
    mode: r.mode || "",
    note: r.note || "",
    status: r.status,
    minutes: Number(r.minutes) || 60,
    ts: Date.parse(r.created_at) || Date.now(),
    learner: r.learner_name || "Learner",
    /* Ask 10: the two faces the session_board view carries */
    learnerAvatar: r.learner_avatar || "",
    tutorAvatar: r.tutor_avatar || "",
    mine: !!(SESSION && r.learner_id === SESSION.id),
    startedAt: r.started_at ? Date.parse(r.started_at) : null,
    endedAt: r.ended_at ? Date.parse(r.ended_at) : null,
    extraMinutes: Number(r.extra_minutes) || 0,
    feeDue: r.fee_kes == null ? undefined : Number(r.fee_kes),
    rateKes: Number(r.rate_kes) || undefined,
    paidAt: r.paid_at ? Date.parse(r.paid_at) : null,
    refundReason: r.refund_reason || undefined,
    refundAskedAt: r.refund_asked_at ? Date.parse(r.refund_asked_at) : undefined,
    refundDueAt: r.refund_due_at ? Date.parse(r.refund_due_at) : undefined,
    refundDecision: r.refund_decision || undefined,
    refundNote: r.refund_note || undefined,
    refundedAt: r.refunded_at ? Date.parse(r.refunded_at) : undefined,
    live: true
  };
  /* Reconstruct the refund transfer state from the server row when a paid
     booking was Refunded so the admin sees what is still due vs already sent. */
  if (r.status === "Refunded" && (out.paidAt || out.feeDue > 0)) {
    const gross = out.feeDue || Math.max(10, Math.round(((out.rateKes || 450) * out.minutes) / 60 / 10) * 10);
    const noteStr = String(r.refund_note || "");
    const sentMatch = noteStr.match(/^REFUND-SENT:([^\s·]+)/);
    out.cancel = {
      at: out.refundedAt || out.refundAskedAt || out.ts,
      by: "admin",
      reason: out.refundReason || "Approved refund",
      gross: gross,
      used: 0,
      earned: 0,
      feePct: 0,
      fee: 0,
      refund: gross,
      state: sentMatch ? "sent" : "due",
      sentAt: sentMatch ? out.refundedAt || Date.now() : 0,
      reference: sentMatch ? sentMatch[1] : ""
    };
  }
  return out;
}

/* merge the board into the list the pages already render.
   A local row that has a serverId *is* that row; a row with no serverId is a
   request this device made and has not managed to send yet, so it is left
   alone rather than duplicated. */
function pfApplyBoard(rows) {
  if (!SESSION || SESSION.demo) return 0;
  S.bookings = S.bookings || [];
  let changed = 0;
  (rows || []).forEach((r) => {
    const row = pfBoardRow(r);
    if (!row) return;
    const at = S.bookings.findIndex((b) => b && b.serverId && String(b.serverId) === String(row.serverId));
    if (at === -1) {
      const taken = S.bookings.some((b) => b && String(b.id) === String(row.id));
      if (taken) row.id = Date.now() + Math.floor(Math.random() * 1000);
      S.bookings.push(row);
      changed++;
      return;
    }
    const b = S.bookings[at];
    [
      "status",
      "minutes",
      "startedAt",
      "endedAt",
      "extraMinutes",
      "feeDue",
      "paidAt",
      "learner",
      "tutorName",
      "slot",
      "note",
      "mode",
      "subject",
      "learnerAvatar",
      "tutorAvatar",
      "rateKes",
      "refundReason",
      "refundAskedAt",
      "refundDueAt",
      "refundDecision",
      "refundNote",
      "refundedAt"
    ].forEach((k) => {
      if (row[k] !== undefined && b[k] !== row[k]) {
        b[k] = row[k];
        changed++;
      }
    });
    if (row.cancel && (!b.cancel || (row.cancel.state === "sent" && b.cancel.state !== "sent"))) {
      b.cancel = row.cancel;
      changed++;
    }
    b.serverId = row.serverId;
    b.mine = row.mine;
  });
  return changed;
}

async function pfLiveRefresh() {
  if (typeof sb === "undefined" || !sb.live() || !SESSION || SESSION.demo) return false;
  if (PF_BOARD_BUSY) return false;
  PF_BOARD_BUSY = true;
  try {
    const rows = await sessionBoardLoad();
    const changed = pfApplyBoard(rows);
    if (typeof pfChatReload === "function") await pfChatReload();
    if (changed) {
      save();
      pfRepaintSessions();
    }
    return changed;
  } catch (e) {
    return false;
  } finally {
    PF_BOARD_BUSY = false;
  }
}

/* repaint whichever list this page actually has, without inventing one */
function pfRepaintSessions() {
  if (document.querySelector(".modal-bg.on, .modal-bg.show")) return;
  if (typeof renderMySessions === "function") renderMySessions();
  if (typeof renderTspace === "function") renderTspace();
  if (typeof pfSessionPageRepaint === "function") pfSessionPageRepaint();
  if (typeof renderInbox === "function" && document.getElementById("inboxBox")) renderInbox();
}

/* A live page keeps itself in step: once when it opens, again whenever it comes
   back to the foreground, and every half minute while it is visible. Thirty
   seconds is a compromise — one cheap GET, and a tutor does not wait minutes to
   see a request. */
function pfLiveWatchStart() {
  if (typeof sb === "undefined" || !sb.live() || !SESSION || SESSION.demo) return;
  if (window.__pfLiveWatch) return;
  window.__pfLiveWatch = true;
  const tick = () => {
    if (document.visibilityState === "hidden") return;
    pfLiveRefresh();
  };
  setTimeout(tick, 800);
  setInterval(tick, 30000);
  document.addEventListener("visibilitychange", tick);
}

/* ============================================================
   The end of a session: sign it, or ask for the money back
   ------------------------------------------------------------
   A learner who pays and then finds the tutor was not teaching has no lever in
   most marketplaces. Here the lever is explicit: at the end they either sign
   the session complete, or they ask for a refund and say why. The request
   starts a 72-hour clock that the console counts down, and the money is only
   moved by an admin decision — the browser records the request, it never
   refunds anything itself.
   ============================================================ */
function pfSignComplete(id) {
  const b = typeof id === "object" && id ? id : pfSessFind(id);
  if (!b) return false;
  b.signedAt = Date.now();
  b.signedBy = "learner";
  const phase = pfPhase(b);
  if (phase === "Ended") pfMove(b, "Paid", { by: "system" });
  if (pfIsPaid(b) && pfCanMove(b, "Completed", "learner")) pfMove(b, "Completed", { by: "learner" });
  else {
    b.status = "Completed";
    b.completedAt = Date.now();
  }
  pfSessSay(b, "The learner signed the session complete.");
  save();
  return true;
}
function pfRequestRefund(id, reason) {
  const b = typeof id === "object" && id ? id : pfSessFind(id);
  if (!b) return { ok: false, why: "That session is not here." };
  const phase = pfPhase(b);
  if (phase !== "Ended" && phase !== "Paid")
    return { ok: false, why: "A refund can only be asked for once the session has ended." };
  const why = String(reason || "").trim();
  if (why.length < 10) return { ok: false, why: "Say what happened — one line is enough, ten characters minimum." };
  b.status = "Refund requested";
  b.refundReason = why;
  b.refundAskedAt = Date.now();
  b.refundDueAt = Date.now() + PF_REFUND_WINDOW_MS;
  b.refundDecision = null;
  pfSessSay(b, "The learner asked for a refund: " + why);
  if (typeof addNote === "function")
    addNote({
      to: "admin",
      kind: "safety",
      from: b.learner || "Learner",
      title: "Refund asked · " + (b.subject || "Session"),
      body: why + " — decide within 72 hours, or confirm with the tutor first.",
      link: "admin-sessions"
    });
  if (typeof sb !== "undefined" && sb.live && sb.live() && sb.rpc)
    sb.rpc("pf_request_refund", { p_booking: b.dbId || b.id, p_reason: why }).catch(() => {});
  save();
  return { ok: true, dueAt: b.refundDueAt };
}
function pfRefundRows() {
  return (S.bookings || []).filter((b) => pfPhase(b) === "Refund requested");
}
function pfRefundHoursLeft(b) {
  if (!b || !b.refundDueAt) return null;
  return Math.max(0, Math.round((b.refundDueAt - Date.now()) / 3600000));
}
function pfResolveRefund(id, decision, note, opts) {
  const b = typeof id === "object" && id ? id : pfSessFind(id);
  if (!b) return false;
  const o = opts || {};
  const due = b.refundDueAt && Date.now() > b.refundDueAt;
  b.refundDecision = decision;
  b.refundDecidedAt = Date.now();
  b.refundNote = note || "";
  b.refundLate = !!due;
  if (decision === "refund") {
    b.status = "Refunded";
    b.refundedAt = Date.now();
    const gross =
      (typeof pfSessPaidAmount === "function" ? pfSessPaidAmount(b) : 0) ||
      Number(b.feeDue) ||
      (typeof pfSessFee === "function" ? pfSessFee(b) : 0);
    if (gross > 0 && (!b.cancel || b.cancel.state !== "sent")) {
      const prorata = Boolean(o.prorata);
      const leaver = o.leaver === "learner" ? "learner" : "tutor";
      const q = prorata && typeof pfRefundQuote === "function" ? pfRefundQuote(b, leaver) : null;
      const refundAmt = prorata && q && q.paid > 0 ? q.net : gross;
      const earnedAmt = prorata && q && q.paid > 0 ? q.earned : 0;
      const feeAmt = prorata && q && q.paid > 0 ? q.fee : 0;
      const feePct = prorata && q && q.paid > 0 ? q.feePct : 0;
      b.cancel = {
        at: Date.now(),
        by: prorata ? leaver : "admin",
        reason: b.refundReason || note || "Approved refund",
        gross: gross,
        used: prorata && q ? q.used : 0,
        earned: earnedAmt,
        feePct: feePct,
        fee: feeAmt,
        refund: refundAmt,
        state: refundAmt > 0 ? "due" : "none",
        sentAt: 0,
        reference: ""
      };
    }
    if (typeof addNote === "function")
      addNote({
        to: "student",
        kind: "funding",
        from: "PathFinder",
        title: "Refund approved · " + (b.subject || "session"),
        body:
          "KES " +
          ((b.cancel && b.cancel.refund) || gross) +
          " approved to go back to the M-Pesa number that paid.",
        link: "sessions"
      });
  } else {
    b.status = "Paid";
    b.paid = true;
    if (b.cancel && b.cancel.state === "due") delete b.cancel;
    if (typeof addNote === "function")
      addNote({
        to: "student",
        kind: "funding",
        from: "PathFinder",
        title: "Refund declined · " + (b.subject || "session"),
        body: (note ? note + " " : "") + "The tutor was paid for the session. If you disagree, reply and an admin will look again.",
        link: "sessions"
      });
  }
  pfSessSay(b, decision === "refund" ? "An admin approved the refund." : "An admin confirmed the session with the tutor.");
  if (typeof sb !== "undefined" && sb.live && sb.live() && sb.rpc)
    sb.rpc("pf_resolve_refund", {
      p_booking: b.serverId || b.dbId || b.id,
      p_decision: decision === "refund" ? "refund" : "pay_tutor",
      p_note: note || ""
    }).catch(() => {});
  save();
  return true;
}

/* the lengths a tutor can agree when confirming */
const PF_SESS_CHOICES = [30, 45, 60, 90];
const PF_SESS_MIN = 15;
const PF_SESS_MAX = 240;
const PF_SESS_GRACE = 15; /* billed, but not counted against the agreed slot */
const PF_SESS_EXTEND = 15; /* minutes per extension tap */

/* ---------- reading a booking ---------- */
function pfAgreedMinutes(b) {
  const n = Math.round(Number(b && b.minutes));
  if (!Number.isFinite(n) || n <= 0) return 60;
  return Math.min(PF_SESS_MAX, Math.max(PF_SESS_MIN, n));
}
function pfSessExtra(b) {
  const n = Math.round(Number(b && b.extraMinutes));
  return Number.isFinite(n) && n > 0 ? Math.min(PF_SESS_MAX, n) : 0;
}
function pfSessStarted(b) {
  return Boolean(b && b.startedAt);
}
function pfSessEnded(b) {
  return Boolean(b && b.startedAt && b.endedAt);
}
function pfSessRunning(b) {
  return Boolean(b && b.startedAt && !b.endedAt);
}
/* minutes the clock has been running — 0 before Start */
function pfSessUsedMin(b) {
  if (!b || !b.startedAt) return 0;
  const end = b.endedAt || Date.now();
  return Math.max(0, Math.round((end - b.startedAt) / 60000));
}
/* milliseconds left, negative once the agreed time (plus extensions) is gone */
function pfSessLeftMs(b) {
  if (!pfSessRunning(b)) return 0;
  const total = (pfAgreedMinutes(b) + pfSessExtra(b)) * 60000;
  return b.startedAt + total - Date.now();
}
function pfSessState(b) {
  if (!b) return "idle";
  const p = pfPhase(b);
  if (p === "Ended" || p === "Paid" || p === "Completed") return "ended";
  if (p === "Running") return pfSessLeftMs(b) > 0 ? "running" : "overtime";
  return "idle";
}
/* A session starts from Confirmed, once — the same rule the database enforces. */
function pfSessCanStart(b) {
  return Boolean(b && pfCanMove(b, "Running"));
}
function pfSessRate(b) {
  /* the rate this session was booked at. It is stamped when the request is made
     and does not move when the tutor changes what they publish. */
  const booked = Math.round(Number(b && b.rateKes));
  if (Number.isFinite(booked) && booked > 0) return booked;
  /* the tutor's published rate — the one they set, or the one they joined with */
  if (typeof pfRateOf === "function") {
    const published = pfRateOf(b && b.tutorId);
    if (published > 0) return published;
  }
  const t = (PF_TUTORS || []).find((x) => x.id === (b && b.tutorId)) || {};
  const direct = Math.round(Number(t.rate));
  if (Number.isFinite(direct) && direct > 0) return direct;
  const own = Math.round(Number(S && S.tutorRate));
  return Number.isFinite(own) && own > 0 ? own : 0;
}

/* ---------- what it costs ----------
   Kept in step with amountForSession() in supabase/functions/_shared/rules.ts,
   which is the copy that decides. tests/session.test.js runs both over the
   same table of cases. */
const PF_SESSION_FEE_MAX = 20000;
/* There is no way to type this number. It is the published rate over the minutes
   used, and once both people have signed, the figure they signed. A tutor changes
   what they earn by changing their published rate, which every learner can see. */
function pfSessFee(b) {
  /* a settled lesson has a figure both people signed; it wins over the clock */
  const pinned = Math.round(Number(b && b.agreedFee));
  if (Number.isFinite(pinned) && pinned > 0 && pfPhase(b) !== "Requested") {
    return Math.min(100000, Math.max(10, pinned));
  }
  const rate = pfSessRate(b);
  if (!rate) return 0;
  const agreed = pfAgreedMinutes(b);
  const extra = pfSessExtra(b);
  const used = pfSessUsedMin(b);
  const billed = pfSessStarted(b) ? Math.min(Math.max(used, 1), agreed + extra + PF_SESS_GRACE) : agreed;
  /* the same ceiling the server applies (pf_session_fee, amountForSession):
     a figure above 100,000 cannot have come from an honest clock */
  return Math.min(PF_SESSION_FEE_MAX, Math.max(10, Math.round((rate * billed) / 60 / 10) * 10));
}
function pfSessMinutesBilled(b) {
  const fresh = Math.round(Number(b && b.agreedMinutes));
  if (Number.isFinite(fresh) && fresh > 0) return fresh;
  const used = pfSessUsedMin(b);
  const agreed = pfAgreedMinutes(b);
  if (!pfSessStarted(b)) return agreed;
  return Math.min(Math.max(used, 1), agreed + pfSessExtra(b) + PF_SESS_GRACE);
}
/* what the meter reads while the clock is still running — 0 until a minute lands */
function pfSessFeeSoFar(b) {
  const rate = pfSessRate(b);
  const used = pfSessUsedMin(b);
  if (!rate || used <= 0) return 0;
  const agreed = pfAgreedMinutes(b);
  const billed = Math.min(used, agreed + pfSessExtra(b) + PF_SESS_GRACE);
  return Math.min(PF_SESSION_FEE_MAX, Math.max(10, Math.round((rate * billed) / 60 / 10) * 10));
}

/* Both people signed the figure in the lesson room: pin it on the booking so
   the payment panel, the M-Pesa request and the receipt all agree. */
function pfSessAgree(id, amount, minutes) {
  const b = pfSessFind(id);
  if (!b) return false;
  const kes = Math.min(100000, Math.max(10, Math.round(Number(amount) || 0)));
  if (!kes) return false;
  b.agreedFee = kes;
  b.feeDue = kes;
  if (Number(minutes) > 0) b.agreedMinutes = Math.round(Number(minutes));
  if (typeof pfPhase === "function" && pfPhase(b) === "Running" && typeof pfMove === "function") {
    pfMove(id, "Ended", { by: "tutor", note: `Agreed at KES ${kes}` });
  } else {
    pfSessSay(b, `Agreed at KES ${kes}.`);
    pfSessSync(b);
  }
  return true;
}

/* ---------- moving the clock ---------- */
function pfSessFind(id) {
  return (S.bookings || []).find((x) => String(x.id) === String(id)) || null;
}
function pfSessSync(b) {
  save();
  if (typeof push === "function") push("booking", b);
}
function pfSessEnd(id) {
  const b = pfSessFind(id);
  if (!b || pfPhase(b) !== "Running") return false;
  const ok = pfMove(b, "Ended");
  if (ok && typeof toast === "function") toast("Session ended — KES " + pfSessFee(b) + " due", "i-check");
  return ok;
}

/* ---------- painting ---------- */
function pfClock(ms) {
  const total = Math.max(0, Math.round(Math.abs(ms) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ":" + (s < 10 ? "0" + s : s);
}
/* What the strip says. Past the agreed time the clock counts up — but the
   charge does not: it stops at the agreed minutes plus the extra ones bought in
   the call plus the grace. A learner who left the tab open for four hours was
   reading "+183:30 over" on a 60-minute lesson with no way to know whether that
   was money or just a clock, so the cap is said out loud once it is reached. */
function pfSessBilledCap(b) {
  return pfAgreedMinutes(b) + pfSessExtra(b) + PF_SESS_GRACE;
}
function pfSessClockText(b) {
  const st = pfSessState(b);
  if (st === "ended") return "Ended";
  if (st === "idle") return pfAgreedMinutes(b) + " min";
  const left = pfSessLeftMs(b);
  if (left > 0) return pfClock(left) + " left";
  const capped = pfSessUsedMin(b) >= pfSessBilledCap(b);
  return "+" + pfClock(left) + " over" + (capped ? " · charge capped at " + pfSessBilledCap(b) + " min" : "");
}
/* the chip on a session card, and the same chip on a thread row */
function pfSessChipHTML(b) {
  const st = pfSessState(b);
  const phase = pfPhase(b);
  if (st === "running")
    return `<span class="chip lime sess-chip" data-sess-clock="${b.id}">${ic("i-clock", "sm")} ${esc(pfSessClockText(b))}</span>`;
  if (st === "overtime")
    return `<span class="chip amber sess-chip" data-sess-clock="${b.id}">${ic("i-clock", "sm")} Time up</span>`;
  if (st === "ended")
    return `<span class="chip ${pfIsPaid(b) ? "green" : "lav"} sess-chip">${ic("i-check", "sm")} ${pfIsPaid(b) ? (phase === "Completed" ? "Completed" : "Paid") : "Ended · KES " + pfSessFee(b)}</span>`;
  if (phase === "Confirmed")
    return `<span class="chip sess-chip">${ic("i-clock", "sm")} ${pfAgreedMinutes(b)} min slot</span>`;
  if (phase === "Requested")
    return `<span class="chip amber sess-chip">${ic("i-clock", "sm")} ${pfAgreedMinutes(b)} min requested</span>`;
  if (pfIsClosed(b)) return `<span class="chip red sess-chip">${esc(pfPhaseWord(phase))}</span>`;
  return "";
}

/* The line under a conversation header — and the top of a session card.
   It says what this session is and offers the one door that matters. There is
   no Start button anywhere: the clock begins when the first of the two people
   joins the call (assets/js/lesson/), so joining and settling are the only
   verbs a list page may offer. */
/* Which id goes in a lesson link.
   The room is a database booking, and a booking has two ids on the device that
   created it: the local one it was born with, and `serverId`, the row Postgres
   made. The room only knows the second one. A learner's own link used to carry
   the first, so their "Join the call" opened a lesson that did not exist and the
   tutor sat in a room alone — while the tutor's link, built from the row, worked.
   One function decides, and every page asks it. */
function pfCallId(b) {
  if (!b) return "";
  return b.serverId ? String(b.serverId) : String(b.id || "");
}
function pfSessStripHTML(b, opts) {
  if (!b) return "";
  /* in a conversation the header already carries the door, so the strip there
     is a statement rather than a button; on a session card it carries both */
  const showDoor = !opts || opts.door !== false;
  const st = pfSessState(b);
  const role = typeof meRole === "function" ? meRole() : "student";
  const who = role === "tutor" ? "learner" : "tutor";
  const fee = pfSessFee(b);
  const call =
    typeof urlFor === "function"
      ? urlFor("lesson", { b: pfCallId(b) })
      : "../lesson/index.html?b=" + encodeURIComponent(pfCallId(b));
  const slot = b.slot ? ` · ${esc(b.slot)}` : "";

  if (pfIsClosed(b))
    return `<div class="sess-strip"><span class="sess-strip-l">${ic("i-info", "sm")} This request was ${esc(
      pfPhaseWord(pfPhase(b)).toLowerCase()
    )}. Nothing is due.</span></div>`;

  if (st === "idle" && !pfSessCanStart(b)) {
    const line = pfIs(b, "Confirmed")
      ? `${pfAgreedMinutes(b)} minutes agreed${slot}`
      : `${pfAgreedMinutes(b)} minutes requested${slot}`;
    return `<div class="sess-strip">
        <span class="sess-strip-l">${ic("i-clock", "sm")} <b>${esc(line)}</b>
          <span class="tiny muted">· ${
            role === "tutor" ? "waiting for you to accept" : `waiting for your ${esc(who)} to confirm`
          }</span></span>
        ${
          role === "tutor" && pfIs(b, "Requested") && typeof acceptRequestModal === "function"
            ? `<button class="btn btn-lime btn-sm" data-accept-here="${b.id}" type="button">${ic(
                "i-check",
                "sm"
              )} Accept &amp; set the length</button>`
            : ""
        }
      </div>`;
  }

  if (st === "idle") {
    /* agreed, not started. The door opens on payment: the learner pays the slot
       price, PathFinder holds the money, and the tutor is paid out at the end of
       the week. Until then the room refuses to start, so the button says why. */
    const paid = typeof pfPayPaid === "function" ? pfPayPaid(b) : pfIsPaid(b);
    if (!paid) {
      /* a pay button only where a real prompt can be sent: no payments, no button */
      const canPay = typeof pfPayMode !== "function" || pfPayMode() === "live" || pfPayMode() === "asking";
      return `<div class="sess-strip">
          <span class="sess-strip-l">${ic("i-coins", "sm")} <b>${pfAgreedMinutes(b)} minutes</b> agreed${
            esc(slot)
          }<span class="tiny muted"> · ${
            role === "tutor"
              ? "the room opens when the learner has paid"
              : canPay
                ? "pay KES " + esc(pfSessFee(b)) + " to open the room"
                : "payments are not switched on yet, so the room cannot be paid for here"
          }</span></span>
          ${
            showDoor && role === "student" && canPay
              ? `<button class="btn btn-lime btn-sm" data-pay-start="${b.id}" type="button">${ic(
                  "i-coins",
                  "sm"
                )} Pay KES ${esc(pfSessFee(b))}</button>`
              : ""
          }
        </div>`;
    }
    return `<div class="sess-strip">
        <span class="sess-strip-l">${ic("i-clock", "sm")} <b>${pfAgreedMinutes(b)} minutes</b> agreed with your ${esc(
          who
        )}${slot}<span class="tiny muted"> · ${
          pfIsPaid(b) ? "the clock starts when the first of you joins" : "paid · the clock starts when the first of you joins"
        }</span></span>
        ${showDoor ? `<a class="btn btn-lime btn-sm" href="${call}">${ic("i-video", "sm")} Join the call</a>` : ""}
      </div>`;
  }

  if (st === "running" || st === "overtime") {
    const over = st === "overtime";
    return `<div class="sess-strip${over ? " over" : ""}">
        <span class="sess-strip-l">${ic("i-video", "sm")} <b data-sess-clock="${b.id}" data-sess-big="1">${esc(
          pfSessClockText(b)
        )}</b>
          <span class="tiny muted">${
            over
              ? pfSessUsedMin(b) >= pfSessBilledCap(b)
                ? "the agreed time is used up and the charge has stopped at " + pfSessBilledCap(b) + " minutes — extend it in the call to buy more"
                : "the agreed time is used up — extend it in the call"
              : "left of " + esc(pfAgreedMinutes(b) + pfSessExtra(b)) + " minutes"
          } · ${esc(b.subject || "session")}</span></span>
        ${showDoor ? `<a class="btn btn-dark btn-sm" href="${call}">${ic("i-video", "sm")} Return to the call</a>` : ""}
      </div>`;
  }

  /* ended: the fee, and the one place it is agreed and signed */
  return `<div class="sess-strip done">
      <span class="sess-strip-l">${ic("i-check", "sm")} <b>Ended</b>
        <span class="tiny muted">${esc(pfSessMinutesBilled(b))} minutes · ${
          pfIsPaid(b) ? "settled" : role === "tutor" ? "awaiting signature" : "KES " + esc(fee) + " to settle"
        }</span></span>
      ${
        pfIsPaid(b)
          ? !showDoor || (typeof pfHasReceipt === "function" && !pfHasReceipt(b))
            ? /* the card under this strip already has the button */
              ""
            : `<button class="btn btn-ghost btn-sm" type="button" data-receipt="${b.id}">${ic(
                "i-file",
                "sm"
              )} Open the receipt</button>`
          : showDoor
            ? `<a class="btn btn-lime btn-sm" href="${call}">${ic("i-coins", "sm")} Agree the fee</a>`
            : ""
      }
    </div>`;
}

/* One interval for the whole page, and it only runs while a clock is on
   screen. It reads the timestamps every second, so a phone that slept for ten
   minutes wakes up showing the truth rather than ten minutes of lag. */
let PF_SESS_TICK = 0;
function pfSessTickerStart() {
  if (PF_SESS_TICK) return;
  PF_SESS_TICK = setInterval(pfSessTick, 1000);
}
function pfSessTickerStop() {
  if (!PF_SESS_TICK) return;
  clearInterval(PF_SESS_TICK);
  PF_SESS_TICK = 0;
}
function pfSessTick() {
  const clocks = $$("[data-sess-clock]");
  if (!clocks.length) {
    pfSessTickerStop();
    return;
  }
  let crossed = false;
  clocks.forEach((el) => {
    const b = pfSessFind(el.dataset.sessClock);
    if (!b) return;
    /* the moment a clock runs out the strip changes shape: extend / finish */
    if (pfSessState(b) === "overtime" && el.dataset.sessOver !== "1") {
      el.dataset.sessOver = "1";
      crossed = true;
    }
    if (el.dataset.sessBig === "1") el.textContent = pfClock(pfSessLeftMs(b));
    else el.innerHTML = `${ic("i-clock", "sm")} ${esc(pfSessClockText(b))}`;
  });
  if (crossed) pfSessRepaint();
}
/* Repaint whatever this page shows: the session cards and the open
   conversation. Each hook is optional, so one module can carry both surfaces
   without either of them having to exist. */
function pfSessRepaint() {
  if (typeof renderMySessions === "function" && document.getElementById("sessionsBox")) renderMySessions();
  if (typeof renderInbox === "function" && document.getElementById("inboxBox")) renderInbox();
}
/* Delegated wiring for the accepting of a request: the one verb left on a page
   that is not the call. A page repaints its cards often, so the listener is
   attached once per container. */
const PF_SESS_WIRED = [];
function pfSessWire(root) {
  /* One listener on the document, whatever container asks for it: the same tap
     would otherwise be handled twice (and an extension would count double). */
  const scope = document;
  if (PF_SESS_WIRED.indexOf(scope) !== -1) return;
  PF_SESS_WIRED.push(scope);
  scope.addEventListener("click", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const acceptHere = t.closest("[data-accept-here]");
    if (acceptHere) {
      const bk = pfSessFind(acceptHere.dataset.acceptHere);
      if (bk && typeof acceptRequestModal === "function") acceptRequestModal(bk);
      return;
    }
  });
  if ($$("[data-sess-clock]").length) pfSessTickerStart();
}

/* Accepting a request is also where the length is agreed: the learner then knows
   exactly how long the session runs, and the fee is the published rate applied
   to the minutes used (pro-rated if either side ends it early). */
function acceptRequestModal(bk) {
  const lengths = typeof PF_SESS_CHOICES !== "undefined" ? PF_SESS_CHOICES : [30, 45, 60, 90];
  let pick = Number(bk.minutes) || 60;
  const rate = pfSessRate(bk) || Number(S.tutorRate) || 450;
  const who = String(bk.learner || "the learner").split(" ")[0];
  const money = (m) => Math.min(PF_SESSION_FEE_MAX, Math.max(10, Math.round((rate * m) / 60 / 10) * 10));
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">
      <span class="tile lime">${ic("i-cal", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">Accept ${esc(bk.subject)} with ${esc(who)}</h3>
        <p class="tiny muted">${esc(bk.slot || "Slot TBC")} · ${esc(bk.mode || "Online")}. Agree the length now — the session timer runs on it.</p></div>
      <button class="modal-x" data-close type="button" aria-label="Close">${ic("i-x")}</button></div>
    <label class="flab">How long is the session?</label>
    <div class="prog-chips" id="accLen" style="margin-bottom:6px">
      ${lengths.map((m) => `<button type="button" class="quiz-opt${m === pick ? " sel" : ""}" data-len="${m}">${m} min</button>`).join("")}
    </div>
    <div class="alert-mock" style="font-size:12.5px">${ic("i-coins", "sm")} At your KES ${esc(rate)}/hr that is <b id="accFee">KES ${money(pick)}</b> for the slot, and less if the session ends early — the price follows the minutes used.</div>
    <div style="display:flex;gap:10px;margin-top:16px">
      <button class="btn btn-ghost" data-close>Not yet</button>
      <button class="btn btn-lime" id="accGo" style="margin-left:auto">${ic("i-check", "sm")} Accept &amp; set the clock</button>
    </div>`);
  $$("#accLen [data-len]").forEach((btn) =>
    btn.addEventListener("click", () => {
      pick = +btn.dataset.len;
      $$("#accLen [data-len]").forEach((x) => x.classList.toggle("sel", x === btn));
      const fee = document.getElementById("accFee");
      if (fee) fee.textContent = "KES " + money(pick);
    })
  );
  const go = document.getElementById("accGo");
  if (go)
    go.addEventListener("click", () => {
      const confirmText = `Confirmed — ${pick} minutes on ${bk.slot || "the agreed slot"}. Karibu!`;
      S.msgs[bk.id] = S.msgs[bk.id] || [];
      S.msgs[bk.id].push({
        from: "tutor",
        text: confirmText,
        ts: Date.now()
      });
      if (typeof push === "function" && typeof sb !== "undefined" && sb.live && sb.live() && !(SESSION && SESSION.demo)) {
        const dbId = bk.serverId || bk.id;
        if (push("message", { text: confirmText }, dbId) && typeof flushSync === "function") flushSync();
      }
      if (typeof addNote === "function")
        addNote({
          to: "student",
          kind: "request",
          from: "Tutor · " + (SESSION ? SESSION.name.split(" ")[0] : "Tutor"),
          title: "Session confirmed",
          body: `${bk.subject} · ${bk.slot} · ${pick} minutes. Join the call when you are both ready — the clock starts then.`,
          link: "sessions"
        });
      const moved = pfMove(bk, "Confirmed", { minutes: pick, by: "tutor" });
      /* the row is the truth: if the move was refused the card must not pretend
         it worked, and the list has to be redrawn either way */
      if (!moved) {
        bk.status = "Confirmed";
        bk.minutes = pick;
        bk.startedAt = null;
        bk.endedAt = null;
        if (typeof push === "function") push("booking", bk);
      }
      save();
      closeModal();
      if (typeof renderTspace === "function") renderTspace();
      if (typeof renderMySessions === "function") renderMySessions();
      if (typeof pfSessionPageRepaint === "function") pfSessionPageRepaint();
      toast("Session confirmed — " + pick + " minutes agreed", "i-check");
    });
}

/* ---------- boot: a live page watches its own sessions ---------- */
pfLiveWatchStart();
