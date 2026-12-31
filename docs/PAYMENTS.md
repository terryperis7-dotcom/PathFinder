# Payments: the one page to end the confusion

Survive this page and you do not need to read `ESCROW.md` until you have 30 paid lessons
a month. It says what money does on the site, in order, and nothing else.

---

## The rule, in one sentence

**The learner is quoted a fixed price when they book, pays it by M-Pesa at the end of the
lesson, and the tutor is paid by the platform every week.**

No money up front during the pilot. No wallet, no credits, no vault, no escrow — until
the volume in the last section says otherwise.

---

## Why this one

| Concern       | How this handles it                                                                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Learner trust | They pay _after_ they got the lesson. The easiest possible first step, which is what a stranger's tutoring site needs.                                                         |
| Tutor trust   | Price is fixed at booking, so the tutor knows what the slot is worth before they join. The console shows the unpaid queue and blocks a learner with a debt from booking again. |
| Cost          | One M-Pesa collection + one payout per lesson. No escrow fee, no float, no licence.                                                                                            |
| Work          | This is 80% built: `Ended → Paid` already exists, `guard_payment()` already refuses a wrong payer or a wrong amount, and receipts already print.                               |

The trade-off, stated honestly: **if a learner refuses to pay after a lesson, the platform
eats it** (or chases it). At pilot volume that is a handful of cases and a phone call. That
is cheaper than the escrow integration, the verification, and the conversion you lose by
asking for money up front.

---

## The flow, screen by screen

```
Tutor sets an hourly rate            → KES 500/hr, shown on the tutor card
Learner picks a slot (60 min)        → quote screen: KES 500, "you pay after the lesson"
Learner sends the request            → Requested
Tutor accepts                        → Confirmed   (both sides told the price again)
 ─── lesson happens in the room ───
Both press End                       → Ended      (minutes billed = the agreed slot)
Learner taps Pay in the room         → M-Pesa STK on their phone
Callback succeeds                    → payments row 'success' → Paid → Completed
Platform pays the tutor              → weekly batch, M-Pesa B2C, commission withheld
```

### What each person sees

| Moment         | Learner sees                                                        | Tutor sees                                         |
| -------------- | ------------------------------------------------------------------- | -------------------------------------------------- |
| Before booking | **KES 500 · 60 min · pay after the lesson**                         | their rate, and what a slot earns after commission |
| Confirmed      | "Your slot is booked. Nothing to pay yet."                          | "Sat 9–11 · KES 500 on completion"                 |
| In the room    | the timer and a running fee meter                                   | the same timer, and the fee they will earn         |
| Lesson ended   | **Pay KES 500** (one button, one STK prompt)                        | "Waiting for payment"                              |
| Paid           | receipt with the M-Pesa code                                        | "Paid · pays out Friday"                           |
| Never paid     | one reminder after 24h, a second after 72h, then booking is blocked | "unpaid — we are chasing it"                       |

---

## The four cases that actually happen

| Case                       | What the site does                                                                                                                                                            |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tutor never joins**      | No `startedAt` on the tutor's side → the lesson is void, the learner is asked for nothing, and the tutor's acceptance rate drops.                                             |
| **Learner never joins**    | Tutor's time is wasted; nothing to collect. Record it, warn the learner, and after two, require a small deposit for future bookings (that is the first place prepay starts).  |
| **Lesson cut short**       | Both agree the fee in the room (already built: `pfSessAgree`) — the meter stops where they agreed and the rest is not charged.                                                |
| **Learner refuses to pay** | Mark the booking `Unpaid`, block new bookings until it clears, and the platform covers the tutor for that one. Log it — this count is the signal that the model needs escrow. |

---

## Money movement (this is the whole diagram)

```
learner's phone  ──STK──►  platform M-Pesa  ──weekly B2C──►  tutor's phone
                          (your account)          minus commission
```

The platform account is yours. There is no third party, no float held for anyone else, and
therefore no licence question — you are collecting for a service you provide, then paying
a supplier. That is ordinary business, unlike holding a learner's money for a later
lesson.

---

## What to build, in this order

1. **A fixed quote at booking** — `rate × slot length`, shown on the tutor card, the
   request button and the confirmation. This is the only real change: today the figure is
   computed after the call by `pfSessFee()`, which means nobody knows the price when they
   agree to the lesson. (After this, `pfSessFee()` mostly returns the quote; the minute
   meter stays for "cut short" and for the running display.)
2. **The Pay button in the room, at the end** — already there via `pfPayPanel(b)`; make it
   the only place a learner is asked, and put the amount and the "you only pay after the
   lesson" line on it.
3. **The unpaid queue** — a `payments-due` state in the console (`adPayments`) with two
   reminder messages and a block on new bookings. Three lines of policy, one list.
4. **The weekly payout** — a console screen that totals each tutor's completed lessons for
   the week, shows commission, and records the M-Pesa code you sent. CSV export exists;
   this is a table and a "mark paid" button.
5. **The receipt** — already built; add the tutor payout line so both sides hold the same
   record.

Nothing here needs a vendor, a licence, or a backend migration to start.

---

## Why weekly, and what "pay me now" costs

The honest answer to "why not at that exact moment": **at that exact moment the money has
not arrived yet.** The learner taps Pay when the lesson ends; the STK prompt is answered a
minute later, and if they close the app, it can be a day. A payout at the bell is therefore
not a payout — it is the platform lending the tutor its own cash until the learner pays.

Three concrete reasons the default is a weekly run:

1. **The cash is not in yet.** Payout must never run ahead of collection. Otherwise one
   non-paying learner per week becomes a hole in the platform's account, not the tutor's
   problem.
2. **A dispute window has to exist between the lesson and the payout.** A learner has 48–72
   hours to say "the tutor left after ten minutes". Once M-Pesa lands on a tutor's phone,
   pulling it back needs the recipient's consent and enough balance in their wallet — in
   practice you do not get it back. A weekly run means most disputes are settled before the
   money leaves.
3. **It is materially cheaper.** B2C payouts are charged per transaction, banded, roughly
   **KES 20–50** for a lesson-sized amount (negotiated with Safaricom; confirm your rate
   card). Twenty KES 450 lessons paid one by one ≈ **KES 400 of fees on KES 9,000 gross —
   4.4%**. The same money in one weekly batch ≈ **KES 50, or 0.55%**. Across 50 tutors that
   is on the order of KES 15,000–17,000 a month, which is more than the commission on 30
   lessons.

Against that: tutors in Kenya expect instant M-Pesa, and a platform that holds their money
for five days will be described as one that holds their money. So do not make weekly a
prison:

- **Default:** the Friday batch, with a per-tutor statement (lessons, gross, commission,
  net, M-Pesa code).
- **Escape hatch from day one:** a **Pay now** button in the console on any booking whose
  learner payment has cleared and is past 48 hours. An admin presses it when a tutor asks.
  No automation needed, no policy argument, and it costs one B2C charge when it is used.
- **Trusted-tutor express later:** once a tutor has 10+ completed lessons, a verified ID and
  no open dispute, let them request same-day payout themselves, with the B2C fee their
  choice to pay.

And the real answer for "at the bell": **that is a feature of the prepaid model, not of this
one.** When the learner pays at booking and a provider holds the money (the eConfirm route),
the funds are already sitting there when the lesson ends — so releasing at the bell costs
nothing in cash-flow risk, and the tutor can be paid within minutes. Instant payout is one
of the things prepaid buys you. Until then, "paid weekly, or on request the same day" is
the honest offer.

---

## Who pays, what you keep, and what to set up first

### The flow you described is right — with one correction

"Student pays → the money is in my account → I pay the tutor weekly" is the pilot model, and
it is ordinary business (you collect for a service, then pay a supplier). The correction is
**which account**: it must be a business Paybill or Till in a registered name, not a personal
number. The name on the M-Pesa prompt is the first thing a parent reads — `PATHFINDER KENYA`
builds trust, a stranger's phone number invites a screenshot to the family WhatsApp group.

Keep the tutor's share as a **liability, not income**: what arrives is not all yours, and the
part that is not yours should never be spent before it is paid out. One rule that prevents
every mess: _the tutor float is never touched, even for a week._

### Who carries the commission, and what it should be

| Model                                 | Student pays | Tutor receives | You keep         | Verdict                                                                                                                            |
| ------------------------------------- | ------------ | -------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **A. Fee on the tutor (recommended)** | **KES 500**  | **KES 450**    | **KES 50 (10%)** | The student's price equals the price on the card — comparable, no surprises. The tutor sees "your rate minus 10%" once, at signup. |
| B. Mark-up on the student             | KES 550      | KES 500        | KES 50           | Tutor-friendly, but the card says KES 500 and the prompt says KES 550. Every learner asks why.                                     |
| C. Both sides                         | KES 530      | KES 475        | KES 55           | Two messages, two complaints, for KES 5 more.                                                                                      |
| D. Flat student fee                   | KES 520      | KES 500        | KES 20           | Easy to explain, but it does not grow with lesson value and it taxes the scarce side.                                              |

**Launch setting: 10% on the tutor, 0% on the student, minimum lesson price KES 300.** The
learner is the scarce side — there are far more willing tutors than paying students — so the
learner's side stays clean and free. Take the cut from the side that has the most of them.

Two guardrails:

- **A floor price** (KES 300) so a 10% commission is never a number too small to be worth
  collecting. Below that, the M-Pesa cost is the same and the margin disappears.
- **A launch offer, not a permanent rate:** 0% commission for a tutor's first 10 completed
  lessons. It recruits supply fast, costs little, and makes the 10% feel earned afterwards.

Then move the rate deliberately: 10% while you are finding product-market fit, **12–15%** when
you are supplying demand (marketing, matching, dispute handling) rather than just a payment
rail, **20–25% on group classes** because you are filling the room. Announce changes with a
month's notice — a tutor who is surprised by a rate change tells other tutors.

### What it actually leaves you, per lesson

|                                           | KES 500 lesson                        | KES 1,000 lesson      |
| ----------------------------------------- | ------------------------------------- | --------------------- |
| Collected from the learner                | 500                                   | 1,000                 |
| M-Pesa collection cost                    | 0 (merchant fee waived under KES 500) | ~5.50 (0.55%, capped) |
| Your commission                           | 50                                    | 100                   |
| Payout cost, weekly batch                 | ~5                                    | ~5                    |
| **Video** (Agora, 60 min, 480p, 2 people) | **~62**                               | ~62                   |
| **Net to you**                            | **~−22**                              | **~28 (3%)**          |

Read the video line: on a one-hour 480p call **the video costs more than the commission**.
The arithmetic and the options are in `docs/LESSON.md` §5a — the money is in group lessons
(the same minute sold four times) and in audio-plus-board, not in one-to-one hourly video.
Without that correction, "roughly 9% of gross" is only true of minutes nobody spends on a
call.

### The commission is a setting, and the tutor sets their own price

Two numbers move through four screens, so each one lives in exactly one place:

| Number                | Where it is set                           | Where it is read                                          | Band               |
| --------------------- | ----------------------------------------- | --------------------------------------------------------- | ------------------ |
| Platform commission   | Admin console → Payments → **Commission** | every quote, the payouts table, the tutor's own page      | 5–35%, default 10% |
| A tutor's hourly rate | Tutor workspace → **Your rate**           | tutor cards, checkout, the session fee, the M-Pesa amount | KES 300–2,500      |

Both are read through `pfCommission()` and `pfRateOf()` in `assets/js/core.js`, and
both are visible to the person they affect:

- the tutor's editor says **"PathFinder keeps 10% of each settled lesson; you receive
  KES 450 an hour"**, and the monthly figure it shows is already net;
- the tutor's overview shows the ledger value of what they have taught, and what they
  keep of it; a single session's fee cannot be edited by anybody — it is the published
  rate over the minutes used, and `guard_booking()` refuses any other figure;
- the admin's payouts table is headed `Our 12%` the moment the rate changes, and a
  payout that was already recorded keeps the rate it was paid at.

A rate change is a **setting, not a migration**: `S.commission` and `S.rates{tutorId}`
in this device's state today, one `settings` row and one `tutor_profiles.rate` column
when the backend owns it. `pfApplyRates()` writes the stored rates into `PF_TUTORS` at
boot, which is why the tutor list, the checkout page, the lesson fee and the M-Pesa
request cannot disagree about a price.

Two rules that protect the numbers:

1. **The learner always pays the lesson fee, never a marked-up one.** The commission is
   deducted from the tutor's side, so the price on the card is the price on the prompt.
2. **Raising the commission is an announcement, not a surprise.** The sheet says so,
   and the tutor page shows the current percentage permanently — a tutor who discovers
   a cut by comparing payouts stops trusting the ledger.

### Where the money actually is

| Product                           | Example                                             | Your take            | Why it is bigger                                                                      |
| --------------------------------- | --------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------- |
| **Group revision classes**        | 10 learners × KES 200 for 90 minutes = KES 2,000    | KES 600 (30%)        | One session earns what 12 individual lessons earn, with one payout instead of ten     |
| **Exam-prep bundles**             | 8 lessons prepaid = KES 3,600                       | KES 360–540 (10–15%) | Bigger ticket, fewer M-Pesa costs, the learner is committed                           |
| **Monthly tutor plans**           | KES 500/month for analytics and priority placement  | KES 500 recurring    | Only once tutors are earning — a tutor with no bookings resents a fee                 |
| **Paid career-guidance sessions** | KES 1,500 with a real counsellor                    | KES 300–450          | The guidance half of the site finally earns rather than only informing                |
| **Sponsored placement**           | A verified tuition centre pays for a disclosed slot | negotiated           | Legitimate only with a visible "Sponsored" label and never for an unverified provider |

Do **not** monetise the scholarship and HELB data, and do not sell ranking. That section is
what makes the site worth visiting in the first place; the moment it becomes an advert it
stops being an authority.

### The tax part you must not skip

You are now a business collecting money, so three things follow. None of this is formal tax
advice — take it to a CPA with your numbers — but these are the questions to ask.

1. **Withholding tax on tutor payments.** Resident _training fees_ carry **5% WHT**, which you
   deduct and remit within five working days — but it applies only once a payee's fees reach
   **KES 24,000 in a month** [KRA]. Most pilot tutors will sit under that, so most payouts need
   no deduction; keep the monthly totals anyway, because the threshold is per payee per month
   and one busy tutor crosses it quietly.
2. **Turnover tax and the pass-through trap.** TOT is **1.5% of gross receipts** for turnover
   between KES 1M and KES 25M, with no deductions allowed, and below KES 1M you are on normal
   income tax on profit. The trap: if learners pay you and you pay tutors, TOT may look at the
   _whole volume_ rather than your commission — KES 1M of lessons would be KES 15,000 of tax
   against KES 90,000 of commission. Ask your accountant how to document that you collect on
   behalf of tutors, and keep the lesson → payment code → payout code trail that proves it.
3. **Invoices and registration.** A business name, a KRA PIN, eTIMS invoices, a county single
   business permit, and the VAT threshold noted (KES 5M). Tutors are independent contractors,
   not employees — no PAYE for them, but get that confirmed in writing.

### What to set up this week (no code involved)

1. Register the business name and open a **business Paybill or Till** — the name on the prompt
   is a product decision, not an admin detail.
2. Write the two sentences a tutor signs up to: _"We keep 10% of each completed lesson. You are
   paid every Friday by M-Pesa, or the same day on request."_
3. Open a notebook (or a spreadsheet tab) for the tutor float, separate from everything else.
4. One 30-minute call with a CPA, asking exactly the three questions above.

---

## When this stops being enough

Move to **prepay held by a provider** (`ESCROW.md` §7a, eConfirm) when any of these is true:

- more than ~30 paid lessons a month, **or**
- unpaid lessons become a pattern rather than an accident, **or**
- a tutor asks to be paid before teaching (the first real signal that you have a
  marketplace rather than a service), **or**
- you are holding more than ~KES 50,000 of weekly payout at a time.

Then the change is narrow: the learner pays when booking, the provider holds it, the same
end-of-lesson acknowledgement releases it, and your database keeps being the record. That
is why step 1 above matters now — a fixed price is the one thing both models need.

---

## The words to use on the site (keep them consistent everywhere)

- On the tutor card: **"KES 500 · 60 min"** — never "from".
- At booking: **"You pay after the lesson, by M-Pesa. Nothing is taken today."**
- In the room, at the end: **"Pay KES 500"** — one button, one prompt.
- After payment: **"Paid · receipt sent"**, and the M-Pesa code.
- Never say _escrow_, _wallet_, _credit_ or _funds are held_ while this model is live,
  because none of it is true yet.
