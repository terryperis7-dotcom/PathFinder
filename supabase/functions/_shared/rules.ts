/* The rules of a payment, as pure functions so they can be tested without
 * Safaricom, a phone or a database. The server decides all of these; the browser
 * is only ever asked for a booking id and a phone number. */

export interface BookingRow {
  id: number;
  learner_id: string;
  tutor_id: string | null;
  subject: string | null;
  status: string;
}

/** One slot at the tutor's published rate. The rate is a database column with a
 *  350–600 check constraint; this is the last line of defence on the amount. */
export function amountForRate(rateKes: number | string | null | undefined): number {
  const n = Math.round(Number(rateKes));
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n < 10) return 0; // a "rate" of 1–9 KES is a data bug, not a price
  return Math.min(n, 100000);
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

export type PayCheck = { ok: boolean; why?: string };

/** Only the learner on that booking may pay, and only once it is Confirmed. */
export function canPay(booking: BookingRow | null, userId: string, alreadyPaid: boolean): PayCheck {
  if (!booking) return { ok: false, why: "That session does not exist." };
  if (booking.learner_id !== userId) return { ok: false, why: "Only the learner on this session can pay for it." };
  if (alreadyPaid) return { ok: false, why: "This session is already paid for." };
  if (booking.status !== "Confirmed")
    return {
      ok: false,
      why:
        booking.status === "Requested"
          ? "The tutor has not confirmed this session yet."
          : "This session is " + String(booking.status).toLowerCase() + ", so there is nothing to pay.",
    };
  if (!booking.tutor_id) return { ok: false, why: "This session has no tutor record to pay." };
  return { ok: true };
}

/** Three prompts per ten minutes is plenty; a fourth is a stuck tap or a script. */
export function tooManyAttempts(recentCount: number): boolean {
  return Number(recentCount) >= 3;
}
