# Escrow: how it would fit into PathFinder

_Written before any code, as asked. Nothing in this document is built yet. It answers
three questions: where money would sit, how it moves, and what would have to change —
in this codebase specifically, and in Kenya specifically._

---

## 1. The short answer

**It fits, and better than most features would**, because the session already has the
exact moments escrow needs:

| Escrow needs                               | PathFinder already has                               |
| ------------------------------------------ | ---------------------------------------------------- |
| A price agreed before the lesson           | `pfAgreedMinutes(b)`, `pfSessRate(b)`                |
| A trustworthy "the lesson happened" signal | `startedAt`, `endedAt`, `pfPhase(b) === "Ended"`     |
| Two people who can each confirm            | learner and tutor are both on the booking row        |
| A single place money settles               | `payments` table + `payments_settle()` trigger       |
| An audit trail                             | `notify_payment()`, threads, the admin payments page |

The honest gap is **not the app**. It is custody: holding a learner's money and paying
it out later is a regulated activity in Kenya, and M-Pesa has no "hold this payment"
button. That is a partner/licence decision, not a coding decision (section 7).

Two things in the current build fight escrow and must be decided first:

1. **The fee is only known after the session.** `pfSessFee()` bills by the minute with a
   grace window and optional extra minutes, so today the learner pays _after_ `Ended`.
   Escrow must take money _before_. You cannot hold an amount you have not fixed.
   (Section 5 gives three ways out; I recommend the third.)
2. **Payment currently _is_ the end of the lifecycle** (`Ended → Paid → Completed`).
   Escrow splits that into two things that move independently: _the lesson happened_
   and _the money was released_. Those cannot share one status column (section 3).

---

## 2. What the money does today

```
Requested ──► Confirmed ──► Running ──► Ended ──► Paid ──► Completed
                (tutor)      (both)    (both)  (system)  (tutor)

money:  ───────────────────────────────────────── M-Pesa STK at "Ended"
                                                  → payments.status = 'success'
                                                  → payments_settle() flips
                                                    bookings.status → 'Paid'
```

Rules already enforced in `supabase/schema.sql`:

- `guard_payment()` refuses a payment from anyone but the learner, refuses a session
  that is not `Ended`, and **takes the amount from the session, never from the browser**.
- `payments_paid_once` — a unique index on `booking_id where status = 'success'`.
- `payments_settle()` — one successful row moves `Ended → Paid`, once.
- Every status change is checked twice: `pf_transition_ok` in the database and
  `PF_MOVES` in `assets/js/session.js`, which every screen reads through `pfPhase(b)`.

That is a good foundation: escrow is not a rewrite, it is a second axis.

---

## 3. The shape I recommend: two lifecycles, not one

Keep the session lifecycle exactly as it is. Add a **money lifecycle** on the payment
row, and let the two reference each other.

```
SESSION   Requested → Confirmed → Running → Ended → Completed
                          │           │         │
                          │           │         └─ evidence for release
                          ▼           ▼
MONEY     none → held → release_pending → released
                    │            │
                    │            ├─► refunded        (no-show, cancel, dispute won)
                    └────────────┴─► partially_released (lesson cut short)
```

Why two axes and not more statuses:

- A lesson can end while money is still `held` (the classic escrow moment — and the
  status the learner sees must be _"session ended, payment releasing"_, not _"unpaid"_).
- A payment can be refunded while the booking is still `Cancelled` — the learner must
  not lose the record just because the money went back.
- The existing DB rules (`pf_transition_ok`, `guard_payment`) already assume a session
  status means "what happened in the call". Bolting money onto it would break them.

**Money states** (new `enum escrow_status`):

| State                | Means                                                | Who can move it                         |
| -------------------- | ---------------------------------------------------- | --------------------------------------- |
| `held`               | STK succeeded; funds are with the PSP, not the tutor | system (callback)                       |
| `release_pending`    | lesson `Ended`; waiting for the release rule         | system (trigger)                        |
| `released`           | paid out to the tutor, minus commission              | system / admin                          |
| `partially_released` | cut short: some released, the rest refunded          | admin                                   |
| `refunded`           | back to the learner's number                         | system / admin                          |
| `disputed`           | frozen; no timer can release it                      | learner, tutor (raise), admin (resolve) |

`held` must be the _only_ state a callback can create, and `released` must be
impossible without either (a) both acknowledgements or (b) the timer having expired.

---

## 4. Where each piece lands in this codebase

### Database (`supabase/schema.sql`)

```sql
create type public.escrow_status as enum
  ('held','release_pending','released','partially_released','refunded','disputed');

alter table public.payments
  add column if not exists escrow      public.escrow_status,
  add column if not exists held_at     timestamptz,
  add column if not exists release_at  timestamptz,   -- when the timer may fire
  add column if not exists released_at timestamptz,
  add column if not exists ack_learner  timestamptz,
  add column if not exists ack_tutor    timestamptz,
  add column if not exists payout_ref   text,          -- B2C conversation id
  add column if not exists commission_kes integer;

-- append-only: every movement is a row, never an edit
create table public.escrow_events (
  id         bigserial primary key,
  booking_id bigint not null references public.bookings(id) on delete cascade,
  kind       text not null,       -- held | ack | release | refund | dispute | resolve
  amount_kes integer,
  actor      uuid,
  reason     text,
  at         timestamptz not null default now()
);
```

Functions to add, in the same style as the ones already there (security definer, the
amount always read from the server, `pf.system` set when the app moves a row itself):

- `pf_escrow_ack(booking)` — one row per side, idempotent, refuses a booking that is not
  `Running`/`Ended`, refuses a tutor who never joined the call.
- `pf_escrow_release(booking, reason)` — the only writer of `released`; checks the rule
  (both acks, or `now() > release_at`), refuses `disputed`, writes the `escrow_events`
  row, and sets `bookings.status = 'Completed'`.
- `pf_escrow_refund(booking, amount, reason)` — admin only; the DB refuses a refund of
  more than is held.
- `guard_escrow()` trigger — nothing may `released` a payment whose session never
  reached `Ended` (or was cancelled before start), the same way `guard_payment()`
  already refuses a payment on a session that has not ended.

### Edge functions (`supabase/functions/`)

`mpesa-stk` currently asks for the amount of an _ended_ session. In escrow it asks for
the **quote** of a _confirmed_ one:

- `mpesa-quote` (new, or a mode on `mpesa-stk`): rate × agreed minutes, rounded, plus a
  stated tolerance. This is the number shown on the checkout screen.
- `pay-callback` (was `mpesa-callback`): `ResultCode 0` → write `escrow='held'`, `held_at=now()`,
  `release_at = slot_end + release_window`; announce "your slot is held" to both sides.
- `mpesa-b2c` (new): pays the tutor from the working account; writes `payout_ref`,
  `released_at`, `commission_kes`; on failure keeps the money `held` and alerts admin —
  **never** marks released on a failed payout.
- `mpesa-refund` (new, admin-triggered): reversal, with the honesty problem in section 7.

### Browser (`assets/js/`)

| File                                       | Change                                                                                                                                 |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `session.js` (`PF_MOVES`)                  | no new phases; add `pfEscrow(b)` and `pfEscrowWord(b)` beside `pfPhase(b)`, so every card can read money the same way it reads phase   |
| `mpesa.js` (`pfPayPanel`)                  | the panel becomes the escrow card: **Held · releases when the lesson ends** while the slot is pre-paid, instead of "Pay" after `Ended` |
| `pages/checkout.js`                        | a real price before booking: quote → confirm → STK, with the release rule printed under the button                                     |
| `pages/sessions.js`, `inbox.js`, `chat.js` | chips: `Held`, `Releasing`, `Released`, `Refunded` — the same words everywhere, as `pfPhaseWord` already does                          |
| `pages/tutor-workspace.js` (`ledgerFee`)   | the ledger splits into _held_ and _earned_; a tutor must never see held money as income                                                |
| `pages/admin.js` (`adPayments`)            | a release/refund column, a "releasing in 3h" clock, and a per-row audit from `escrow_events`                                           |

The release acknowledgements belong on the **end-of-call screen** that already exists in
the lesson room ("Agree the fee" is already there) — one button, both sides, and the
second press is what fires the payout.

---

## 5. The one hard product decision: what price is held

The session is billed by the minute (`pfSessFee`), with a grace window and optional
extra minutes. Escrow must hold a number _before_ the call. Three options:

| Option                                                          | How it works                                                                                                                                                  | Cost                                                                                                             |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **A. Fixed price**                                              | rate × agreed minutes, taken once, no extra minutes                                                                                                           | simplest, but a lesson that runs 20 minutes over is unpaid, and tutors will notice                               |
| **B. Hold the maximum**                                         | hold rate × (agreed + extra + grace); release the used part, refund the rest                                                                                  | correct, but the learner's phone shows a bigger debit than the lesson costs, and every lesson needs a refund leg |
| **C. Hold the agreed estimate, bill the delta** _(recommended)_ | hold rate × agreed minutes; if the lesson overran, ask for a second small STK at the end ("20 extra minutes — KES 170") with a "decline" that ends it cleanly | one extra prompt on overruns only; no money is held that is not owed                                             |

Option C keeps the escrow amount equal to the price the learner agreed to, which is the
only version that is easy to explain in a country where people read every M-Pesa SMS.

---

## 6. The cases the code must get right

| Case                                | What should happen                                                                                                                                              |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Happy path**                      | held → lesson runs → ended → both ack → released in minutes (B2C), commission withheld                                                                          |
| **Learner joins, tutor never does** | no `startedAt` on the tutor side; after the no-show window the learner gets a **full refund**, and the tutor's acceptance rate drops                            |
| **Tutor joins, learner never does** | learner forfeits a stated share (or nothing, if you are generous); the rest is refunded; the tutor is paid for the slot from the forfeited part                 |
| **Lesson cut short**                | both agree on the fee in the room (already built: `pfSessAgree`) → `partially_released`                                                                         |
| **Nobody acknowledges**             | the timer releases after `release_window` (recommend 48h) — otherwise a silent learner can starve a tutor                                                       |
| **Dispute**                         | `disputed` freezes the release timer; admin decides from the call record (`startedAt`, `endedAt`, minutes, chat) and either releases or refunds                 |
| **Cancel before start**             | refund in full inside the free window; after it, the stated share goes to the tutor                                                                             |
| **Tutor's payout fails**            | money stays `held`, admin retries; the learner is never told "paid" until the payout id exists                                                                  |
| **Duplicate callback**              | idempotent on `checkout_request_id`; `payments_paid_once` already models this for the one-shot path                                                             |
| **Demo mode**                       | no custody at all: the simulator writes `escrow='held'` with `mode='demo'` and the UI labels it `DEMO · no money moved`, exactly as the demo payment does today |

---

## 7. Kenya reality check (the part that decides the schedule)

These are the constraints that matter more than any screen:

- **M-Pesa has no escrow.** An STK push moves money from the learner's phone, through
  the paybill/till, into **your** M-Pesa organisation account. The "hold" is _your
  ledger's_ idea, and the money is legally in your hands from the moment the callback
  succeeds. There is no Safaricom product that keeps it in the middle.
- **Holding customer money is regulated.** In Kenya that is a payment-service activity
  under the National Payments System framework and CBK licensing. The practical routes
  are (a) become/partner with a licensed PSP (IntaSend, Pesapal, Flutterwave, DPO and
  similar offer collection + payout and take the custody question off you), or (b) hold
  funds in a designated account with a documented client-funds policy and take legal
  advice before the first shilling moves. **This is the decision to take first**;
  everything else is reversible.
- **Payouts are a second product.** B2C to a tutor's phone needs an approved shortcode,
  float in the working account, and per-transaction limits. Payout failures are normal
  (wrong number, limits, downtime) and must land as `held`, never as `released`.
- **Reversals are limited.** A wrong STK cannot be reversed indefinitely — in practice
  you must act the same day, and the reliable refund path is a B2C from your account
  back to the number. So a refund is a _payout_ with its own cost and its own failure
  mode. Refunds of many small amounts get expensive; a cancellation window exists for
  that reason, not for punishment.
- **Costs and tax.** Each STK and each payout carries a charge, so a KES 300 lesson can
  lose a meaningful share. Decide who bears it (recommend: the platform, inside the
  commission) and state it in the checkout copy. Tutor payouts are income: a tutor needs
  a KRA PIN, and a platform may carry withholding obligations — get this confirmed by an
  accountant before automating payouts.
- **Consent and data.** Holding a learner's money means holding their phone number,
  amount and timing: that is personal data under the DPA 2019 and belongs in the
  privacy notice and the DPO conversation already tracked in `docs/AUDIT.md`.

---

## 7a. Vendor check: eConfirm (`econfirm.co.ke`)

_Checked against their public site and API v2 documentation on 22 Dec 2026. Everything
below is from those pages; the due-diligence list at the end is what is **not** on them._

### What they are

A Kenyan escrow service built on M-Pesa: money comes in by STK push, sits in their
escrow, and is paid out to a Safaricom number when the deal completes. They expose:

| Endpoint (API v2, base `https://api.econfirm.co.ke/api/v2`) | What it does                                                                                                        |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `POST /transactions`                                        | create a pending escrow: `amount`, `buyer_email`, `seller_email`, `receiver_phone`, `description`, optional `terms` |
| `POST /transactions/{id}/fund/stk-push`                     | send the M-Pesa prompt for the frozen collect total                                                                 |
| `GET /transactions/{id}`                                    | status and the fee breakdown frozen at creation                                                                     |
| `POST /transactions/{id}/release`                           | pay the remaining balance out, using the stored fee snapshot; `confirmation_code` required                          |
| `POST /transactions/{id}/reversal`                          | return the eligible balance to the original STK payer                                                               |
| `POST /checkout/sessions`                                   | hosted checkout: iframe, `checkout_url`, signed `checkout.funded` webhook, idempotency key                          |
| `GET /fee-quote`                                            | preview the split before creating anything                                                                          |

Fees: **1% platform fee + an M-Pesa payout reserve**, charged on the goods amount, with
the payer (sender or receiver) configurable per transaction. They also support a
**merchant commission** that is credited to the business's market wallet when the escrow
completes — which is exactly the shape of a platform fee for us.

Limits stated in the docs: principal KES 100–1,000 while the API account is unverified,
KES 100–500,000 after verification; KES only; Safaricom M-Pesa numbers only for payout
(no Paybill/Till payout, no Pesalink, no Airtel Money).

### Why this changes the plan: it answers the custody question

Section 7 says the hard part is holding a learner's money without a payment licence.
With eConfirm **we never hold it**: their vault does, and our commission rides on the
merchant-commission field instead of on funds passing through us. That removes the
blocker that would otherwise have decided the whole schedule, and it means we do not
need our own paybill, B2C shortcode, float or client-funds account.

It also means the escrow state machine moves from "our ledger is the money" to **"our
database is the record, eConfirm is the rail"** — which is what the design in section 3
already assumes.

### How our states map onto theirs

| Ours (`escrow_status`) | eConfirm                                                                 | Who acts                                       |
| ---------------------- | ------------------------------------------------------------------------ | ---------------------------------------------- |
| `held`                 | transaction created + funded (`checkout.funded` webhook, or status poll) | our server, after the learner pays             |
| `release_pending`      | unchanged — money still funded at eConfirm                               | our system, when the lesson reaches `Ended`    |
| `released`             | `POST /release` returns payout initiated; confirm by polling status      | our server, only after the release rule passes |
| `refunded`             | `POST /reversal` (before delivery is confirmed)                          | admin, from the console                        |
| `disputed`             | unchanged — funds stay funded; no release, no reversal                   | admin decides, then one of the two calls above |
| `partially_released`   | **not supported by the API**                                             | see below                                      |

### Three things that do _not_ fit as they stand

1. **No partial release through the API.** Their release endpoint accepts funded and
   payout-failed escrows but not `Partially Released`, and the status response does not
   return a remaining balance. Our current billing is by the minute (`pfSessFee`), with
   a grace window and extra minutes — that number is only known after the call, and
   "hold the maximum, refund the rest" (option B in section 5) is exactly what the API
   cannot do. **So the price decision is now made for us: escrow the agreed slot price**
   (rate × agreed minutes, rounded), and treat overtime as a _second small escrow_
   created at the end of the call. Option C survives; option B does not.
2. **Their release is unguarded by design.** "API v2 release initiates payout directly
   and is **not** held for eConfirm admin approval or the dashboard's buyer
   confirmation/OTP flow. Your marketplace must authenticate the buyer, record delivery
   approval, and authorize payout." That is fine — it is the same shape as our dual
   acknowledgement — but it means the safety of the money is _our_ `pf_escrow_release()`
   function and nothing else. The API key and `confirmation_code` must live in the edge
   function, never in `assets/js/`.
3. **Refunds go back to the paying number, before delivery is confirmed, minus M-Pesa
   charges.** Our cancellation copy cannot promise "full refund of everything you paid"
   unless the platform absorbs the network charge. It also means a cancellation has to
   happen _before_ release — after release the only route is a manual B2C from eConfirm's
   dashboard or a conversation.

### What it does not remove

- **The lesson price still has to be fixed before the call** (section 5). eConfirm
  enforces this harder than we would have.
- **Disputes are still ours to adjudicate.** They offer mediation, but the evidence
  (who joined, when, for how long, what was said) lives in our database — `startedAt`,
  `endedAt`, the presence list and the thread. The console should assemble that package
  before anyone calls eConfirm.
- **The demo build stays demo.** No keys in `assets/js/`, and the page keeps saying
  `DEMO · no money moved` until a real API account exists.
- **Tutor payouts are still income.** KRA PIN, withholding and payout statements are our
  problem, not theirs.
- **Account verification before launch.** Most lessons cost more than KES 1,000, so the
  unverified limit is not enough; the business account must be verified before the first
  real booking.

### Due diligence to ask them in writing

1. **Who holds the money, and under what authority** — partner bank or licensed PSP?
   Their own blog argues Kenya still lacks an escrow law, so "regulated vault" needs
   evidence: a client-funds/trust account, and what happens to held funds if eConfirm
   stops trading.
2. **Settlement timing** for M-Pesa payouts in practice, and the failure rate; what a
   payout failure does to the escrow balance.
3. **Partial release** — on the roadmap, and when? Until then our product must avoid
   needing it.
4. **Dispute process** — who decides, in what time, with what evidence, and can we see
   the case file?
5. **Limits after verification** (per transaction, per day, float ceiling) and rate
   limits on the API.
6. **Data protection** — where the personal data sits, whether they are registered as a
   data controller/processor under the DPA 2019, and their breach-notification terms.
7. **Sandbox** — test keys, test M-Pesa behaviour, and whether their checkout can be
   driven end to end without moving money (we need this for the demo and for tests).
8. **Fees in writing** — 1% + payout reserve, who it is charged to, and whether the
   reserve is refunded or kept.
9. **Webhook signing** — algorithm, replay window, retry policy.
10. **Exit** — how held funds are returned to learners if we stop using the service.

### Revised build plan with eConfirm in the picture

| Step                 | What we build                                                                                                                                          | What eConfirm does                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| 1 (paper)            | policy: fixed slot price, release rule, cancellation windows, commission, no-show split                                                                | nothing                                                              |
| 2 (demo)             | our state machine + chips + console, driven by a fake provider module behind the same interface (`escrowCreate/escrowFund/escrowRelease/escrowRefund`) | nothing — this is what keeps tests and the demo working without keys |
| 3 (live collection)  | edge function creates the escrow and the hosted checkout session; signed webhook → `held`; booking cannot go `Confirmed → Running` unpaid              | holds funds                                                          |
| 4 (release)          | end-of-call dual acknowledgement → server calls `release`; payout status polled and stored                                                             | pays the tutor                                                       |
| 5 (disputes/refunds) | admin console: evidence package, then `release` or `reversal`                                                                                          | moves money either way                                               |

The important architectural consequence: **write the provider interface first, eConfirm
second.** Then the demo build, the tests and any future switch of provider all keep
working, and nothing in `assets/js/` ever learns an API key.

---

## 8. Rollout in four steps (the version without a vendor)

1. **Paper and policy (no code).** Release rule, cancellation windows, no-show split,
   commission, dispute SLA, and the custody route (PSP partner × own account). Nothing
   in the app changes; nothing is charged.
2. **State machine with demo money.** Add `escrow_status`, `escrow_events`, the
   transitions, the audit page and the chips — but the only writer is the demo
   simulator. The whole flow can be walked end to end with `DEMO · no money moved`
   labels, and tested the way `tests/session.test.js` and `tests/mpesa.test.js` test the
   current phases.
3. **Real collection, manual payout.** Live STK into your account on booking; release is
   recorded in the console and paid out by hand (B2C from the portal). This is the step
   where the real failure modes show up — and where a PSP partner is worth its fee.
4. **Automated payouts, then disputes.** `mpesa-b2c` on release, refunds from the
   console, a dispute queue with the call record attached.

Each step is shippable on its own, and step 2 is worth doing even if custody never
happens: it makes the money legible instead of a single `paid` flag.

---

## 9. What I need from you before writing any of it

1. **Custody route** — eConfirm (section 7a) or another licensed partner? Using a vendor
   converts a licence problem into a fee and takes the float off our books. (Recommended:
   eConfirm for the rail, provided the trust-account evidence and partial-release answers
   in 7a come back clean.)
2. **Release rule** — both sign, or a 48h timer after the lesson, or both? (Recommended:
   both, with a 48h timer as the fallback so silence cannot starve a tutor.)
3. **The price question** — option A, B or C in section 5? (Recommended: C.)
4. **No-show split** — tutor no-show refunds 100%; learner no-show: 0%, 50% or 100% to
   the tutor?
5. **Commission** — % of each session, and is the M-Pesa cost inside it?
6. **Minimum ticket** — below what amount is escrow not worth its fees (a KES 200 lesson
   costs more to move twice than once)?
7. **Who may be paid** — only tutors whose four verification checks are recorded and
   reviewed, or anyone who takes a booking? (Recommended: checks + review closed, which
   the console now enforces with **Mark review done → Checked**.)

Answer those and the build is unambiguous: roughly a week of state machine, schema and
tests; the payout leg is mostly partner integration.

---

## 10. Recommendation: escrow is the destination, not the next release

If the question is "should we go with escrow", the answer is **yes — but not next week,
and not by building a vault ourselves.** In order:

### 1. Decide the policy now (costs nothing, blocks everything)

Fixed slot price, release rule, cancellation windows, no-show split, commission. Every
route below needs exactly these five answers, so they are the only work that is never
thrown away. Nothing in the codebase should change until they exist.

### 2. Build the state machine and the price, with a fake money rail

- A **fixed price per slot** shown before booking (needed for escrow _and_ for honesty:
  today the learner only learns the price after the lesson).
- The money states from section 3, the chips, the console columns, the audit table.
- One provider module — `escrowCreate / escrowFund / escrowRelease / escrowRefund` —
  with a **fake provider** behind it that writes `DEMO · no money moved`.

This is the part that is worth doing regardless of which vendor, or no vendor, is chosen
later. It is also testable the way `tests/session.test.js` already tests phases, so it
does not depend on anyone's API being reachable.

### 3. Pilot with prepay held by hand, not by code

For the first paid lessons, collect by M-Pesa to the platform account and release by hand
from the console, with a written refund promise. This is exactly what eConfirm does, done
slowly and by a human, and at pilot volume it is the cheapest correct thing: the total
sum in play is small, every refund is a person's decision, and the failure modes show up
before they are automated.

The conditions for doing this honestly: a written refund policy with a stated turnaround,
a record of every payment (the console already has the ledger), and no marketing claim
stronger than "your money is held until the lesson ends".

### 4. Move to eConfirm when volume says so

| Signal                             | Threshold that justifies the vendor                          |
| ---------------------------------- | ------------------------------------------------------------ |
| Paid lessons per month             | more than ~30 (manual release becomes a daily chore)         |
| Money held at any one moment       | more than ~KES 50,000                                        |
| Refunds per month                  | more than ~5 (a manual error becomes expensive)              |
| Second city or second tutor cohort | yes — you can no longer be the person who decides every case |

Below those numbers, a vendor costs more in fees and integration than the problem it
solves. Above them, holding funds by hand stops being defensible — that is the moment to
sign, verify the API account (KES 1,000 limit until you do) and switch the provider
module's implementation, not the product.

### What not to do

- **Do not combine metered billing with escrow.** eConfirm cannot partially release; a
  minute-billed price and an escrow hold cannot be the same number. Fixed slot price, or
  no escrow.
- **Do not take prepayment before a fixed price exists.** It is the one order of work
  that cannot be reversed: learners would be asked to pay a number that later changes.
- **Do not say "escrow" in the product until money is really held somewhere.** The demo
  keeps saying `DEMO · no money moved`, and the word escrow appears only when a provider
  is live and the policy is published.
- **Do not hold learner money without either a vendor or a documented client-funds
  policy.** Hand-held is acceptable only while the sums are tiny and every case is
  decided by a named person.

### The one product risk worth naming

**Prepay can cost bookings.** The current model asks for nothing until the lesson ends,
which is a very easy first step for a learner who has just found the site. Asking KES 500
up front to a stranger's escrow is a much harder ask, and it may cost more bookings than
the no-show risk it removes. Mitigations, in order of preference: keep the first lesson's
price low, state the free-cancellation window on the button, and offer a platform-funded
guarantee ("if the tutor does not join, you are refunded the same day") — a promise that
is cheap while volume is low and that builds the trust escrow is meant to buy.
