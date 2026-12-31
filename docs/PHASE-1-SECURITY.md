# Phase 1 · security and money

Branch `fix/phase-1-security-and-money`. Two migrations, one edge-function change,
one client change, and the tests that prove each of them.

---

## What was wrong, in one line each

| ID | The hole | Now |
|---|---|---|
| **S1** | `payment demo insert` let any signed-in learner insert a `payments` row; `guard_payment()` stamped it `success` with a `DEMO…` receipt, so a lesson unlocked for free and a tutor was shown money nobody paid | no policy, no `INSERT` grant, and `guard_payment()` refuses a browser insert outright. Only the payment function writes, with the service role |
| **S2** | `payments_settle()`, `pf_session_paid()` and `pf_admin_payouts()` never asked `mode`, so a demo row settled the session, opened the room and paid the tutor | all three count `mode = 'mpesa'` only. `notify_payment()` is quiet about a demo too |
| **S3** | the `INSERT` branch of `bookings_lifecycle()` took any `status`, `paid_at` and `fee_kes` the page sent — a booking could be born `Paid` | for everyone but an admin the row is born `Requested`, `extra_minutes = 0`, with no clock, no `paid_at`, no fee |
| **S4** | `guard_booking()` left `minutes`, `extra_minutes`, `started_at`, `ended_at` and `subject` writable — and the fee is computed from those five | they move only inside a server function (`pf.system` / `pf.quiet` / `pf.clock`) |
| **S5** | `MPESA_CALLBACK_TOKEN` was optional, and the "checks" were the checkout id and the amount — both of which the payer already had | the token is **required**; an unset token refuses every callback with a sentence naming the secret. A claimed success is confirmed with `stkQuery()` before a row is written |
| **S6** | `POST /pay {test:true, phone}` was open to every signed-in account: a free way to ring any Safaricom number, repeatedly | admin only, and every push is limited to 3 per 10 minutes **per person** and **per number** (test prompts: 3 per hour) |

---

## What I had to change to make S4 safe

`lesson_extend()` was the one clock function that did not announce itself. With the
new guard it silently did nothing — the harness caught it (`lesson_extend adds the
minutes`: want 15, got 0). It now sets `pf.clock`, like the payment path sets
`pf.system` and the lesson room sets `pf.quiet`.

A page cannot set any of them: they are transaction-local GUCs and a browser has no
way to call `set_config`.

## The audit the phase asked for

I listed every table's RLS state and every `security definer` function with the
grants it carries, then read the ones that touch money, safety or proof of identity.

**Found and fixed here**

* **The refund case was a page's to write.** `guard_booking()` froze the clock but
  left `refund_reason`, `refund_asked_at`, `refund_due_at`, `refund_decision`,
  `refund_note`, `refund_decided_at`, `refunded_at` and `signed_at` writable by
  either participant. A learner could PATCH their own session to
  `refund_decision = 'refund'` (approving their own refund), clear the 72-hour
  deadline, or set `signed_at` to claim a signature nobody gave. Those eight columns
  now move only inside `pf_request_refund()`, `pf_resolve_refund()` and
  `lesson_sign()`, which set `pf.case`. Four new behaviour checks prove a learner
  cannot, and that an admin's decision still lands.
* **`anon` could execute every function.** Most raise `sign in first` anyway, but
  `pf_session_paid(bigint)` answers *"has this lesson been paid for"* for any id with
  no sign-in at all, and the lesson functions were reachable from a page that was
  never signed in. `anon` is now revoked on 17 functions; `authenticated` keeps them.

**Found, not fixed here (with the reason)**

| Finding | Why it is not a hole of this kind |
|---|---|
| `tutor_profiles` "tutor self write" is `ALL` for the owner, including `DELETE` | `guard_tutor_profile()` pins the four checks, `verified_at/by` and the suspension; the table's check pins the rate to 300–2500, and `pf_set_my_rate()` clamps to the same range. A tutor deleting their own row cascades their sessions away — a product decision, not a leak |
| `bookings` update still lets either side write `note`, `slot_day`, `slot_time`, `mode`, `cancel_reason` | none of them decide money, and the note is meant to be theirs |
| `verify_submissions` "verify sub own" lets a tutor `DELETE` their own submission | the review trail is better kept — that belongs with D1 in phase 2, where submissions move to Storage |
| trigger functions are executable by `anon` | Postgres refuses to call a trigger function outside a trigger; the grant is inert |
| `pf_set_commission()`, `pf_resolve_refund()` and older admin checks test `profiles.role = 'admin'` inline instead of `public.is_admin()` | correct today; one helper is better than three opinions, and it is noted for the next pass |

Every table has RLS on (38/38). The only `using (true)` policies are `SELECT` on the
reference tables (institutions, courses, scholarships, counties, clusters, funding
bands, pathways, platform settings) and on `availability`, which is the tutor
directory's public half.

---

## The query you asked for: demo rows already in the live database

Nothing in the migrations deletes a row. Run this in the SQL editor and keep the
answer — these are real rows whose meaning changes.

```sql
select count(*) as demo_rows,
       count(*) filter (where status = 'success') as demo_success,
       count(distinct booking_id) filter (where status = 'success') as sessions_unlocked,
       coalesce(sum(amount_kes) filter (where status = 'success'), 0) as "demo_kes (not money)"
  from public.payments
 where mode = 'demo';
```

The rows behind those numbers:

```sql
select p.id, p.booking_id, p.learner_id, p.tutor_id, p.amount_kes, p.status,
       p.mpesa_receipt, p.created_at, b.status as booking_status
  from public.payments p
  left join public.bookings b on b.id = p.booking_id
 where p.mode = 'demo'
 order by p.created_at desc;
```

**What the migration does to them:** a demo row stops unlocking its lesson and stops
appearing on the payout sheet. A session that a demo row moved to `Paid` keeps that
status (nothing is rewritten backwards), so check the third column above: those are
the sessions to look at by hand. If you want them reverted to `Ended`, that is one
statement and I will write it when you say so — I will not run it.

**Existing payments whose number was never hashed:** `msisdn_hash` is nullable and
starts empty. The per-number rate limit counts from the rows written after this
deploy; no backfill is needed and no number is recoverable from a mask.

---

## The tests

| Fix | Test | Where |
|---|---|---|
| S1 | a learner's insert into `payments` is refused; the grant is gone; no INSERT policy exists | `tools/sql_harness/10-behaviour.sql` (3 checks) + `tools/check_sql.py` (the money rule is now "no insert at all") |
| S2 | a demo row does not settle the session, does not unlock the room, is not on the payout sheet | behaviour (3 checks) |
| S3 | a booking posted as `Paid`, with `paid_at`, a fee and a running clock is stored `Requested` with none of them | behaviour (5 checks) |
| S4 | the learner cannot shorten the length, move `ended_at` or rename the subject; the note still works; the lesson room can still extend | behaviour (5 checks) |
| S4b | a learner cannot approve their own refund, clear the deadline or claim a signature; an admin's decision lands | behaviour (4 checks) |
| S5 | no token configured refuses every callback and names the secret; a wrong or absent token is refused; only a query that agrees makes a success; an amount mismatch fails it; each failure has its own sentence | `supabase/functions/_shared/payguard_test.ts` (12 checks) |
| S6 | the test prompt is admin only; 3 prompts per 10 minutes per person and per number; the refusal is a sentence with a wait time | `payguard_test.ts` (3 checks) |
| H4 (found early) | the payout sheet was compared against a **one-day** window (`wk_from + 1`) instead of the week, so every run from Tuesday onwards reported nine failures | corrected in the harness expectation, not in the sheet |

### Results

```
npm test                  ✓ 242 app checks · 44 HTML files · SQL 36 tables / 60 policies / 36 RLS
npm run test:functions    ✓ 67 passed (52 before · 15 new)
tools/sql_harness/run.sh  ✓ every file applies cleanly, twice · verify.sql nothing missing
                          ✓ all 123 behaviour checks passed (103 before · 20 new)
npm run test:render       ✗ killed at tests/ui.test.js (out of memory — see below)
node tools/render_check.js  ✓ ALL 42 PAGES CLEAN
node tools/click_check.js   ✓ 31/31 pages, 379 controls
roles 185 · admin 353 · lesson 282 · mpesa 100 · calendar 96 · theme 87 · session 83
onboarding 56 · communication 41 · live 37 · auth 34 · verification 33 · sw 33 · signals 22
```

`tests/ui.test.js` exhausts the sandbox's 2 GB and is killed by the kernel; it is the
one suite I could not run, before or after these changes, and it is unrelated to
them. Everything in `test:render` that runs before it passed (render, click, admin),
and the rest was run suite by suite.

---

## Files

```
supabase/migrations/20261230100000_phase1_money_and_guards.sql   new · S1 S2 S3 S4 S6(db)
supabase/migrations/20261230100001_phase1_case_and_grants.sql    new · refund case, anon grants
supabase/schema.sql                    the same rules, so a fresh install matches
supabase/verify.sql                    the demo-insert row is turned around; 3 new rows
supabase/functions/_shared/payguard.ts       new · callbackToken, queryVerdict, throttle
supabase/functions/_shared/payguard_test.ts  new · 15 checks
supabase/functions/pay/index.ts        S5, S6, health reports a missing token
supabase/functions/_bundled/pay.ts     regenerated
assets/js/supabase.js                  SB_MAP.payment removed: no browser payment writes
assets/js/mpesa.js                     the device ledger no longer syncs; the demo says it does not unlock the room
tools/check_sql.py                     the money rule is now "no insert at all"
tools/sql_harness/10-behaviour.sql     20 new checks; the 3 old payment inserts now write as the server does
```

## Before you deploy

1. `supabase db push` (or paste the two migrations into the SQL editor, in order).
2. `supabase functions deploy pay` — `verify_jwt` stays **off** for `pay`.
3. Set `MPESA_CALLBACK_TOKEN` (any long random string) in Edge Functions → Secrets,
   and put `?t=<the same value>` on the callback URL in the Daraja portal. Without
   it the function now refuses every callback and says so, which is the point.
4. Run the demo-row query above and send me the numbers.

Nothing in this phase was run against the live database, and no function was
deployed from here.
