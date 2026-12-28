# v40 · the learner pays first, the admin pays the tutors on Friday

This is a change of model, asked for in one sentence: *"before a session starts
the student pays money to the admin and the admin will pay tutors at the end of
the week, hence this will make payments easier."*

Before this, a lesson ran first and was paid for afterwards, learner to tutor,
with the platform's cut taken out of a payout that never actually happened. Now
the money comes in **before** the class, lands with PathFinder, and leaves once a
week in one run per tutor. The two consequences that matter: a tutor is never
chasing a learner for money, and a learner never sits in a room that will not be
paid for.

---

## 1 · The room will not open on an unpaid lesson

`public.lesson_start()` is the only thing that starts a clock, and it now asks
one question first — `pf_session_paid(booking)`, which is a `success` row in
`payments` for that booking. If the answer is no:

```
This lesson has not been paid for yet. The learner pays before the room opens.
```

That sentence is asserted in the SQL harness (an unpaid lesson cannot start, and
the same call succeeds the moment a payment row exists).

The page says it before the database has to. `lesson_brief()` already reported
`paid`, so the lesson room asks it on arrival: an unpaid lesson shows a card —
*"This lesson is not paid for yet"* to the learner, *"Waiting for the learner to
pay"* to the tutor — and opens no camera and mints no token. If the database
disagrees anyway (an old page, a stale brief), the refusal is shown on that same
card instead of being swallowed; the room leaves, the join is not marked done.

`canPay()` in `_shared/rules.ts` was rewritten for this order of events. It used
to refuse anything that had not **ended**; it now accepts a lesson from the
moment the tutor confirms it, and still accepts one that has already run (a
lesson from before this change, or one that ran long and was signed off).

## 2 · Paying does not make a lesson look finished

A payment used to move a session `Ended → Paid`. That is the wrong shape for a
lesson that has not happened: `Confirmed` is exactly where it must stay, or the
clock has nothing to move from.

- `payments_settle()` now stamps `paid_at` on a lesson that is paid in advance and
  leaves its phase alone. The `Ended → Paid` move still exists, unchanged.
- On the device, `pfPayPaid()` in `session.js` answers the one question every gate
  actually asks — *has the money arrived* — where `pfIsPaid()` answers *is the
  phase Paid*. A prepaid row carries `prepaid: true` and its receipt.
- `pfPayMark()` in `mpesa.js` is the one place that decides what a receipt does to
  a row: `Ended` → paid; anything with a clock still to run → paid in advance.

Both "Join the call" doors (the session card and the inbox card) now offer the
payment instead of the room while the money is outstanding, and the pay panel is
one honest pair of lines — live and simulated — instead of three half-states.

## 3 · The admin sees what a week costs, and records it paid

`public.pf_admin_payouts(from, to)` answers, per tutor, for one week:

| | |
|---|---|
| `sessions`, `minutes` | the lessons that were **paid for** in that week |
| `gross` | what the learners actually paid |
| `commission` | `round(gross × commission_pct / 100)`, the rate the platform has set |
| `payable` | `gross − commission` |
| `sent` | what has already been recorded for that exact week |
| `due` | `payable − sent` |
| `lines[]` | every lesson behind the figure, so a tutor can ask about one row |

`public.pf_mark_payout(tutor, from, to, reference, note)` records the transfer in
`tutor_payouts` (unique on `(tutor_id, period_from, period_to)`). It refuses an
empty week, a week with nothing due, and a week already recorded — in the
database, not in the page. `pf_my_payouts(limit)` lets a tutor read their own.

The Payments tab of the console now opens with **the week**: Monday to Sunday,
stepped back and forward, one row per tutor, and a Record button that asks for the
M-Pesa code of the transfer. Recording does not move money — the admin sends it —
it closes the week so the next one starts clean. The on-device ledger below it
stays as the demo build's view and says so.

Tutors no longer see "charges are held three days after a settlement", which was
never true in this build either.

## 4 · Two bugs this uncovered

**A learner could not end their own lesson.** The lifecycle names four actors:
`learner`, `tutor`, `admin`, `system`. A profile's role column says `student`.
Those two vocabularies never met, so every learner-initiated move — cancelling a
request, ending a lesson, asking for a refund — was refused with *"Only the
learner can …"* by the learner. It stayed invisible because `payments_settle()`
set a `pf.system` flag and never put it back, which made every later move in the
same transaction look like the system's. Now `pf_actor_role()` reads `student` as
`learner`, and the flag is cleared after the one move that needs it. The SQL
harness had been leaning on that leak in two places; both now do what a person
would (the tutor confirms; the money row is what says Paid).

**A guard that priced a lesson only after it ended.** `guard_payment()` refused a
browser payment unless the session had `Ended`, and priced it from the clock. A
lesson paid in advance has no clock, so it is priced at the slot that was booked —
rate × the minutes agreed, rounded to ten shillings — which is the same figure the
page quotes and the same one `amountForSession()` produces.

## 5 · Two things from a real prompt

**`Bad Request - Invalid CallBackURL`.** A live STK push answered this and nothing
else: no URL, no rule, no way to tell whether the secret was wrong, missing, or
merely unfashionable. It was missing — `MPESA_CALLBACK_URL` was never set, so the
function sent Safaricom an empty `CallBackURL`.

The address is now built in one place, `callbackAddress()` in `_shared/daraja.ts`,
and checked before any request is made: https, a public host, no port, no query
string, inside Daraja's 255 characters. When the secret is absent it is derived
from `SUPABASE_URL`, which every project has, so there is nothing to type. The
callback token moved into the **path** (`…/mpesa-callback/<token>`) because a query
string is one of the things Daraja refuses; `mpesa-callback` still accepts `?t=…`,
so a project already using it keeps working. A refusal from Safaricom about the
callback now names the address that was sent, and the card says it is a setting on
the server rather than something the learner did.

**The "try again" limit is gone.** Three prompts in ten minutes used to be the cap
in `mpesa-stk`, and it turned into a wall: a learner whose prompt timed out, or who
mistyped their number twice, was locked out of paying for their own lesson. It has
been removed (`tooManyAttempts` and its 429 are deleted from the code and the docs).
Nothing can be charged twice — `payments_paid_once` is a unique index on
`booking_id`, and `mpesa-stk` refuses an already-paid session before it talks to
Safaricom.

`mpesa-config` now reports the address itself — `callback: { ok, url, why }` — and the
admin's **Deployment → M-Pesa** card prints it. A broken address reads *"callback
refused"* in red with the rule it broke and the secret to fix, rather than the console
saying "sandbox, prompts are on" while every prompt is guaranteed to fail.

All three are in the edge functions, so they need a deploy, not just a copy:

```bash
supabase functions deploy mpesa-config
supabase functions deploy mpesa-stk
supabase functions deploy mpesa-callback
```

---

## What was run

| | |
|---|---|
| `./tools/sql_harness/run.sh` | **102 behaviour checks**, every migration applied twice, `verify.sql` clean |
| `deno test supabase/functions/` | **52 passed** |
| `npm run test:all` | **14 suites, 1,958 checks, 0 failures** |

New checks cover: the unpaid gate (SQL and page), the payout sheet's arithmetic
(`gross`, the cut, `payable`, `due`, `sent`) and that the same week cannot be paid
twice, a tutor reading their own payouts and not the sheet, a learner paying a
`Confirmed` lesson without the row pretending the lesson ran, the join door on
both cards, and the console's Record button sending the database's own argument
names.

## The migration

```
supabase/migrations/20261227150000_pay_before_the_lesson.sql
```

Safe to run on a live project: it creates `tutor_payouts` if it is missing,
replaces five functions (`lesson_start`, `pf_actor_role`, `guard_payment`,
`payments_settle`, plus the new payout functions), and changes no data. Existing
payments keep their receipts; a lesson that was already paid for shows `due = 0`
on the week it was paid in.
