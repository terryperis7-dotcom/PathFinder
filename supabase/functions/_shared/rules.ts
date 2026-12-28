/* The rules of a payment, as pure functions so they can be tested without
 * Safaricom, a phone or a database. The server decides all of these; the browser
 * is only ever asked for a booking id and a phone number. */

export interface BookingRow {
  id: number;
  learner_id: string;
  tutor_id: string | null;
  subject: string | null;
  status: string;
  /** agreed length, set by the tutor when confirming */
  minutes?: number | null;
  /** minutes added by an extension */
  extra_minutes?: number | null;
  /** the timer — both are null until a session actually runs */
  started_at?: string | null;
  ended_at?: string | null;
}

/** One slot at the tutor's published rate. The rate is a database column with a
 *  350–600 check constraint; this is the last line of defence on the amount. */
export function amountForRate(rateKes: number | string | null | undefined): number {
  const n = Math.round(Number(rateKes));
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n < 10) return 0; // a "rate" of 1–9 KES is a data bug, not a price
  return Math.min(n, 100000);
}

/* ---------- the session timer ----------
 * The page runs a countdown, but neither the clock nor the price is trusted from
 * the browser: the timestamps live in the database and the amount is derived
 * here. A session that never ran is one whole slot. */

export const PF_SESSION_MIN = 15;
export const PF_SESSION_MAX = 240;

/** The agreed length, clamped. A missing or wild value means one hour. */
export function agreedMinutes(minutes: number | string | null | undefined): number {
  const n = Math.round(Number(minutes));
  if (!Number.isFinite(n) || n <= 0) return 60;
  return Math.min(PF_SESSION_MAX, Math.max(PF_SESSION_MIN, n));
}

/** Minutes actually used, from the two timestamps. 0 when it never started. */
export function usedMinutes(row: Pick<BookingRow, "started_at" | "ended_at"> | null | undefined): number {
  if (!row || !row.started_at || !row.ended_at) return 0;
  const a = Date.parse(String(row.started_at));
  const b = Date.parse(String(row.ended_at));
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 0;
  return Math.round((b - a) / 60000);
}

/** Is the clock running right now? */
export function running(row: Pick<BookingRow, "started_at" | "ended_at"> | null | undefined): boolean {
  return Boolean(row && row.started_at && !row.ended_at);
}

/** What the learner owes.
 *
 *  rate_kes is an hourly rate, so the price is rate × minutes used / 60, rounded
 *  to the nearest 10 KES with a 10 KES floor. A session that never ran is billed
 *  at its agreed length: that is the slot the tutor set aside.
 *
 *  The minutes billed are capped at (agreed + extensions + a 15 minute grace),
 *  so a tab left open overnight cannot turn into a bill nobody agreed to.
 */
export const PF_SESSION_GRACE = 15;

export function amountForSession(
  rateKes: number | string | null | undefined,
  agreed: number | string | null | undefined,
  extra: number | string | null | undefined,
  used: number | string | null | undefined,
  started: boolean,
  /* the figure both people signed off in the lesson room, if there is one */
  agreedAmount?: number | string | null,
): number {
  const rate = amountForRate(rateKes);
  if (!rate) return 0;
  const pinned = Math.round(Number(agreedAmount) || 0);
  if (pinned > 0) return Math.max(10, Math.min(100000, pinned));
  const a = agreedMinutes(agreed);
  const x = Math.max(0, Math.min(PF_SESSION_MAX, Math.round(Number(extra)) || 0));
  const u = Math.max(0, Math.round(Number(used)) || 0);
  /* never started: the slot the tutor set aside is owed.
     started and stopped inside a minute: one minute, not a whole hour. */
  const billed = started ? Math.min(Math.max(u, 1), a + x + PF_SESSION_GRACE) : a;
  const raw = (rate * billed) / 60;
  return Math.max(10, Math.min(100000, Math.round(raw / 10) * 10));
}

/** Daraja allows 12 characters; the booking id makes it unmistakable. */
export function referenceFor(bookingId: number | string): string {
  return ("PF" + String(bookingId).replace(/[^\d]/g, "")).slice(0, 12);
}

/** What the tutor sees on their M-Pesa statement. */
export function descriptionFor(subject: string | null | undefined): string {
  const s = String(subject || "session").replace(/[^\w\s&/-]/g, "").trim().slice(0, 40);
  return ("PathFinder " + s).slice(0, 60);
}

/* ---------- the lifecycle ----------
 * One vocabulary for the whole system. The browser mirrors these names in
 * assets/js/session.js; nothing anywhere else compares a raw status string.
 *
 *   Requested → Confirmed → Running → Ended → Paid → Completed
 *                    ↘ Declined        ↘ Cancelled (before Running)
 */
export const PHASES = ["Requested", "Confirmed", "Running", "Ended", "Paid", "Completed"] as const;
export type Phase = (typeof PHASES)[number];
export const CLOSED = ["Declined", "Cancelled"] as const;

/** Transitions a human is allowed to make, and who may make them. */
const TRANSITIONS: Record<string, { to: string; by: "learner" | "tutor" | "both" | "system" }[]> = {
  Requested: [
    { to: "Confirmed", by: "tutor" },
    { to: "Declined", by: "tutor" },
    { to: "Cancelled", by: "learner" }
  ],
  Confirmed: [
    { to: "Running", by: "both" },
    /* the tutor can record a session as finished without running the clock:
       it is then billed at the agreed length */
    { to: "Ended", by: "both" },
    { to: "Cancelled", by: "both" }
  ],
  Running: [
    { to: "Ended", by: "both" },
    { to: "Cancelled", by: "both" }
  ],
  Ended: [
    { to: "Paid", by: "system" },
    { to: "Completed", by: "tutor" }
  ],
  Paid: [{ to: "Completed", by: "tutor" }],
  Completed: [],
  Declined: [],
  Cancelled: []
};

export function phaseOf(status: string | null | undefined): string {
  const s = String(status || "Requested");
  return (PHASES as readonly string[]).includes(s) || (CLOSED as readonly string[]).includes(s) ? s : "Requested";
}
/** Has the tutor accepted it? True for every phase from Confirmed onwards. */
export function isConfirmed(status: string | null | undefined): boolean {
  return ["Confirmed", "Running", "Ended", "Paid", "Completed"].includes(phaseOf(status));
}
export function isFinished(status: string | null | undefined): boolean {
  return ["Ended", "Paid", "Completed"].includes(phaseOf(status));
}
export function isPaid(status: string | null | undefined): boolean {
  return ["Paid", "Completed"].includes(phaseOf(status));
}
export function isOpen(status: string | null | undefined): boolean {
  return ["Requested", "Confirmed", "Running"].includes(phaseOf(status));
}

/** May this actor move the session to `to`? `actor` is a role, not a mood. */
export function canTransition(
  status: string | null | undefined,
  to: string,
  actor: "learner" | "tutor" | "admin" | "system"
): { ok: boolean; why?: string } {
  const from = phaseOf(status);
  const allowed = TRANSITIONS[from] || [];
  if (!allowed.length) return { ok: false, why: `A ${from.toLowerCase()} session cannot change.` };
  const hit = allowed.find((t) => t.to === to);
  if (!hit) return { ok: false, why: `A ${from.toLowerCase()} session cannot become ${to.toLowerCase()}.` };
  if (actor === "admin" || actor === "system") return { ok: true };
  if (hit.by !== "both" && hit.by !== actor)
    return { ok: false, why: `Only the ${hit.by} can ${to.toLowerCase()} this session.` };
  return { ok: true };
}

export type PayCheck = { ok: boolean; why?: string };

/** Only the learner on that booking may pay — and now they pay first.
 *
 * The money used to be collected after the lesson, from the learner straight to
 * the tutor. PathFinder collects it instead: the learner pays the slot price
 * when the tutor confirms, the room refuses to open until it is paid, and the
 * tutor is paid out by the admin at the end of the week. So the gate is no
 * longer "has it ended" but "has the tutor accepted it and is it still owed".
 *
 * Paying after the lesson is still allowed: a lesson that somehow ran unpaid, or
 * that ran long and was signed off in the room, must still be settleable. */
export function canPay(booking: BookingRow | null, userId: string, alreadyPaid: boolean): PayCheck {
  if (!booking) return { ok: false, why: "That session does not exist." };
  if (booking.learner_id !== userId) return { ok: false, why: "Only the learner on this session can pay for it." };
  if (alreadyPaid || isPaid(booking.status)) return { ok: false, why: "This session is already paid for." };
  const phase = phaseOf(booking.status);
  if (phase === "Requested")
    return {
      ok: false,
      why: "The tutor has not confirmed this session yet. You pay once they accept, and before the room opens."
    };
  if (phase === "Declined" || phase === "Cancelled" || phase === "Completed")
    return { ok: false, why: "This session is " + phase.toLowerCase() + ", so there is nothing to pay." };
  if (!booking.tutor_id) return { ok: false, why: "This session has no tutor record to pay." };
  return { ok: true };
}

/* There used to be an attempt limit here — three prompts in ten minutes — and it
   was removed on request: a learner whose prompt timed out, or who mistyped their
   number twice, was locked out of paying for their own lesson by their own good
   behaviour. What actually stops a double charge is the database: one `success`
   row per booking (`payments_paid_once`), and Safaricom's own prompt. */
