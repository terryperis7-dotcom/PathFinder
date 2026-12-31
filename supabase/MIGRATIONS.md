# Migrations: what to run on an existing database

If your Supabase project was created before server-side moderation shipped, it is
missing four things: moderation and telemetry, the `payments` table, the session
timer columns on `bookings`, and the **session lifecycle** — the phase vocabulary,
the `session_events` trail, the triggers that price and settle a session, and the
demo-payment path. This page is the whole update. Nothing here deletes a row, with
one exception that says so: `20261231090000_no_demo_receipts.sql` removes simulated
receipts (see 1a).

---

## 1. Which version am I on?

Paste [`supabase/verify.sql`](verify.sql) into **SQL editor → Run**. It prints one
line per feature, `ok` or `MISSING`, with the file that fixes it:

```
 result  | what                                                  | do_this
---------+-------------------------------------------------------+--------------------------------------
 ok      | moderation · a browser cannot insert a message         |
 ok      | moderation · client_errors table with RLS              |
 MISSING | moderation · messages go through send_message()        | run …_moderation_and_telemetry.sql
 MISSING | payments · payments table with RLS                     | run …_mpesa_payments.sql
```

It is safe to run on any version, including one that has never been updated — it
reports rather than fails.

## 1b. The newest file, and why it matters

`20261119110000_signup_creates_a_learner.sql` is the one that stops a person
handing themselves a role. Sign-up now always creates a **learner**; `tutor` and
`admin` are granted by an admin, in `admin/users.html` → **Make tutor** / **Make
admin**. Without this file an old database still trusts whatever role a browser
puts in the sign-up metadata, so run it (or Option A, which includes it).

It changes one function — `handle_new_user()` — and re-creates `pf_set_role()`. No
existing tutor or admin is demoted and no row is deleted.

## 1a. The three newest files (December 2026)

| File | What it does | Deletes anything? |
| --- | --- | --- |
| `20261230100002_profile_avatars.sql` | a profile picture lives on the account, not on one phone | no |
| `20261231090000_no_demo_receipts.sql` | removes receipts the payment simulator wrote (`mode = 'demo'`, `DEMO…`) and stops the table accepting any more | **yes** — only those rows. M-Pesa payments, bookings and sessions are not touched |
| `20261231100000_rate_locked_at_booking.sql` | a session keeps the hourly rate it was requested at; raising the published rate only affects the next booking | no |

Then redeploy the `pay` function, so M-Pesa charges the locked rate too.

To see what the second one will remove before you run it:

```sql
select id, booking_id, amount_kes, mpesa_receipt, created_at
  from public.payments where mode = 'demo' or mpesa_receipt ilike 'DEMO%';
```

## 1c. The two files that make a tutor visible (v36)

This is the fix for "I made a tutor account and my learner account cannot see it".
**Neither works without these two files**, so an existing database needs them even
if you change nothing else:

| File | Why it matters |
| --- | --- |
| `20261119120000_tutor_directory.sql` | `profiles` is private (RLS: you may read your own row and nothing else), so the app had no readable path to a tutor's **name**. It creates the `tutor_directory` view — name, county, subjects, rate, the four checks, published slots — granted to `anon` and `authenticated`, with suspended and demo tutors excluded. The learner directory now reads this and nothing else. |
| `20261119121000_tutor_rates_and_profile_writes.sql` | `rate_kes` was constrained to 350–600 while the interface offers 300–2500, so a tutor who saved 800/hr was rejected by the database and their details silently stayed behind. Widens the constraint to match the interface. |

After running the first one, the check is one line:

```sql
select name, county, subjects, rate_kes, verified from public.tutor_directory;
```

Everyone who should be findable appears there. If someone is missing, the file ends
with the four reasons and the query that tells you which one applies (role not
`tutor`, `demo` true, `suspended` true, or no `tutor_profiles` row).

## 1d. The file that makes a session a round trip (v37)

`20261119121500_session_board.sql` adds two read-only views:

| View | What it answers |
| --- | --- |
| `session_board` | every session you are in, with **both names** on it, plus the phase, the agreed minutes, the price the trigger derived and the timestamps |
| `session_messages` | the chat on one booking, with the sender's name and side; blocked messages excluded |

Both are filtered to the two participants (and an admin) **inside the view**, for
the same reason the tutor directory exists: `profiles` is private, so a booking row
carries two ids and neither side can put a name on the other.

Before this file, a learner's request reached Postgres and was never read again —
two real accounts on two phones never saw the same lesson. After it, the page
reads the board on open, when the tab regains focus, and every 30 seconds.

Check it with one query:

```sql
select id, subject, status, learner_name, tutor_name, created_at
  from public.session_board order by created_at desc;
```

## 1e. Tutor sign-up, the owner account, and verification (v38/v39)

Three files, in this order. The first two are the project owner's own versions;
the third is the one that makes `verified` reachable.

| File | What it does |
| --- | --- |
| `20261227134111_tutor_signup_and_ban.sql` | `handle_new_user()` two doors (`student` or `tutor`, `admin` always becomes a learner) and, for a tutor, the `tutor_profiles` row in the same transaction; `pf_set_role()` limited to `admin`; `pf_ban_user()` = an `events.account_deleted` row **then** `delete from auth.users`; `pf_onboarded()` + `profiles.onboarded_at` |
| `20261227134236_restore_owner_guard_and_message_rule.sql` | **the owner account** — `is_owner()` is true only for `terryperis7@gmail.com` while it is an admin; `guard_profile()` freezes that account's role, suspension and email, and stops any non-owner admin from changing a role that is or becomes `admin`; only the owner may grant/remove administrator access or delete an administrator; the `message read` policy is restored for the two people in a booking |
| `20261227140000_verification_is_recorded.sql` | `stamp_tutor_verification()` — all four checks true stamps `verified_at` (first date kept), any check revoked or a suspension clears it; `pf_record_check(tutor, check, on)` — one guarded door per check, admin only, with an `events` row; `v_tutor_listing` — one row per account that teaches and **why** they are or are not in the directory |

`pf_ban_user` deletes from `auth.users`, so it runs with the definer's rights
(`security definer`, owner `postgres`). Do not run it as `anon`.

### The owner account

`is_owner()` recognises one address, in SQL only — the browser never sees it and
never sends it. It is the account that can grant or remove administrator access
and the account that cannot be demoted, deleted or suspended by anyone else. An
ordinary admin runs the platform: suspensions, reports, verification, deleting a
learner. When they press something the owner must do, the database refuses in
words and the console shows those words.

### Why the directory needs the third file

`tutor_directory` lists **verified tutors only**: all four checks true *and*
`verified_at` stamped. Nothing in the project wrote `verified_at` — so a tutor
could be checked by an admin and still never appear, and the only way out was a
hand-written `UPDATE`. `20261227140000` is what turns "verified" from a
hand-maintained column into a consequence of the four checks, and it is also the
file that gives the console a write path at all (until it, the Verify panel only
ticked boxes in the browser).

Check it with three queries:

```sql
-- every account that teaches, and why a learner can or cannot find them
select name, role, four_of_four, verified_at, in_public_directory, why
  from public.v_tutor_listing order by name;

-- what a learner actually sees
select name, county, subjects, rate_kes from public.tutor_directory;

-- the trail a delete or a verification leaves behind
select created_at, name, props from public.events
 where name in ('account_deleted', 'tutor_verified', 'check_recorded', 'role_change')
 order by created_at desc limit 20;
```

**The console changed with it:** `admin/users.html` has no Make tutor / Remove
tutor button; admin access is the only role it changes; **Delete** asks once, takes
a reason, and calls `pf_ban_user`; and the Verification panel now writes each check
through `pf_record_check()`, taking the tick back off if the database refuses.

## 1e-bis. Money before minutes, and the Friday payout (v40)

One file. It finishes the change from "the learner pays the tutor afterwards" to
"the learner pays PathFinder first, and PathFinder pays the tutors once a week".

| File | What it does |
| --- | --- |
| `20261227150000_pay_before_the_lesson.sql` | `pf_session_paid(booking)`; **`lesson_start()` refuses an unpaid lesson** (`This lesson has not been paid for yet. The learner pays before the room opens.`); `pf_actor_role()` reads a profile role of `student` as `learner` (before this, a learner could not end their own lesson); `guard_payment()` accepts a payment before the class, priced at the booked slot, and still prices an ended one from the clock; `payments_settle()` stamps `paid_at` on a prepayment without moving the phase, and clears the `pf.system` flag it sets; `pf_commission_pct()` (optional `platform_settings.commission_pct`, default 10); table `tutor_payouts` (unique per tutor per week, no writes from a browser); `pf_admin_payouts(from, to)` — per-tutor sessions, minutes, gross, commission, payable, sent, due and the lesson lines behind them; `pf_mark_payout(tutor, from, to, reference, note)` — records the week, refuses an empty week, a week with nothing due, or the same week twice; `pf_my_payouts(limit)` for the tutor's own page |

Apply it last; it replaces functions defined in `20261119090300`, `…090500` and
`schema.sql`, so a project that has not brought those up to date will get a
"function does not exist" from `verify.sql` first.

Check the week in the console (Payments → the week's sheet), or by hand:

```sql
select public.pf_week_start(current_date) as monday;
select public.pf_admin_payouts(public.pf_week_start(current_date),
                               public.pf_week_start(current_date) + 6);
```

`due` is `payable − sent` for that exact week, so the sheet is the answer to the
only question the admin has on a Friday. Recording a payout does **not** move
money: the admin sends it (M-Pesa, or the B2C function later) and types the code
in, which is what makes the row checkable afterwards.

## 1f. The live project's own state

What has already been applied to the real Supabase project, and what lives there
but not here, is kept in one place: **[docs/LIVE-PROJECT.md](../docs/LIVE-PROJECT.md)**.
Read it before applying anything, and before `supabase db push` (which is never
run blindly on this project).

## 2. Apply it — pick one

### Option A — re-run the schema (simplest, recommended)

Open `supabase/schema.sql` and run the **whole file** in the SQL editor.

It is written to be re-runnable: `create table if not exists`, `create or replace
function`, `drop policy if exists` before every `create policy`, `alter table … add
column if not exists`. Running it on an up-to-date database changes nothing; running
it on an old one brings it up to date. No table is dropped, no row is touched.

`schema.sql` is the base. It does **not** contain the changes that live only in a
migration — tutor sign-up and the ban (v38), the owner account and verification
(v39), and paid-before-the-room with the weekly payout (v40). After running it,
apply the newest delta files from the list below in filename order; they are
written to be re-runnable too, so applying one twice is harmless.

### Option B — the delta files, in order

If you prefer to apply only what is new:

```
supabase/migrations/20261119090000_moderation_and_telemetry.sql
supabase/migrations/20261119090100_mpesa_payments.sql
supabase/migrations/20261119090200_session_timer.sql
supabase/migrations/20261119090250_booking_status_values.sql   ← run this one ALONE
supabase/migrations/20261119090300_session_lifecycle.sql
supabase/migrations/20261119090400_lesson_room.sql
supabase/migrations/20261119090500_lesson_settlement.sql
supabase/migrations/20261119090700_admin_roles.sql
supabase/migrations/20261119090800_session_refunds.sql
supabase/migrations/20261119110000_signup_creates_a_learner.sql
supabase/migrations/20261119120000_tutor_directory.sql            ← v36, needed for tutors to be visible
supabase/migrations/20261119121000_tutor_rates_and_profile_writes.sql  ← v36, needed for tutor saves to stick
supabase/migrations/20261119121500_session_board.sql              ← v37, sessions and chat read back
supabase/migrations/20261227134111_tutor_signup_and_ban.sql        ← v38, tutor sign-up + delete
supabase/migrations/20261227134236_restore_owner_guard_and_message_rule.sql  ← v39, the owner account
supabase/migrations/20261227140000_verification_is_recorded.sql    ← v39, verification reaches the directory
supabase/migrations/20261227150000_pay_before_the_lesson.sql       ← v40, paid before the room, paid out on Friday
```

`20261119090250_booking_status_values.sql` adds values to an enum. Postgres will
not let a value be added and used in the same transaction, and the SQL editor
sends a file as one transaction — so paste that file on its own, press run, and
only then carry on with the next one.

Paste them into the SQL editor one after the other, **in that order**, or with the
CLI:

```bash
supabase db push          # applies migrations in filename order
```

> **If you have been running `schema.sql` by hand**, your project has no migration
> history, and `supabase db push` may refuse or try to replay everything. Either
> stay in the SQL editor (fine, and what this project has always done), or tell the
> CLI those migrations are already applied:
>
> ```bash
> supabase migration repair --status applied 20261119090000
> supabase migration repair --status applied 20261119090100
> supabase migration repair --status applied 20261119090200
> ```

Either way, finish with:

```sql
-- makes the new tables visible to the REST API immediately
notify pgrst, 'reload schema';
```

(Supabase normally reloads the PostgREST schema cache by itself after DDL; this is
the manual fallback for the case where `/rest/v1/payments` answers `404` while the
table plainly exists.)

## 3. What the lifecycle migration adds

| Object                                                                     | What it does                                                                                                                        |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `bookings.status`                                                          | enum → `text` + `bookings_status_check`: `Requested`, `Confirmed`, `Running`, `Ended`, `Paid`, `Completed`, `Declined`, `Cancelled` |
| `bookings.paid_at / completed_at / cancelled_at / cancel_reason / fee_kes` | when each phase happened, why a session was cancelled, and what it cost                                                             |
| `public.session_events`                                                    | one row per phase change: who, from, to, fee. RLS: the two participants and the admin                                               |
| `pf_transition_ok()` / `pf_transition_actor()` / `pf_actor_role()`         | the move table, on the server, so a browser cannot invent a transition                                                              |
| `pf_session_fee(rate, agreed, extra, started, ended)`                      | the price: rate × minutes used, rounded to 10 KES, floor 10, cap 100000                                                             |
| `bookings_lifecycle` trigger                                               | validates the move, stamps the timestamp, prices an `Ended` session, writes `session_events`, notifies the other person             |
| `payments.mode` (`mpesa` \| `demo`) + `payments.fee_kes`                   | how the row was paid, and what the session was priced at                                                                            |
| `payments_guard` trigger                                                   | a browser insert can only be a **demo** row: mode forced, amount taken from the session, receipt generated, `Ended` required        |
| `payments_settle` trigger                                                  | a successful payment moves `Ended → Paid`, once                                                                                     |
| `payments_paid_once`                                                       | a unique index: one successful payment per session                                                                                  |
| `notify_payment`                                                           | now fires on insert as well as update, so a demo row is announced like a real one                                                   |

The migrate-then-roll-back recipe below is the safe way to try it. `verify.sql`
gained eleven checks for these objects; all twenty-eight rows should read `ok`
(five more cover the lesson room).

## 3b. What the lesson room migration adds

`20261119090400_lesson_room.sql` is the live lesson (`lesson/index.html`). It is
`if not exists` / `create or replace` throughout, so running it twice is a no-op.

| Object                                                 | What it does                                                                                                |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `public.lesson_messages`                               | the room's chat: booking, sender, author name frozen at send time, body ≤ 500                               |
| `public.lesson_notes`                                  | one shared note per lesson (last writer wins)                                                               |
| `public.lesson_boards`                                 | the strokes as JSON: an array, ≤ 400 strokes, < 400 kB                                                      |
| `public.lesson_hands`                                  | one row per raised hand, so a reconnect does not lose it                                                    |
| `public.lesson_role(booking)`                          | **the** answer to "who am I in this lesson": `tutor`, `learner`, or null. Every policy and function asks it |
| `public.lesson_brief(booking)`                         | everything the lobby draws, or null for a stranger                                                          |
| `public.lesson_state(booking)`                         | chat + notes + board + hands, for a late joiner                                                             |
| `public.lesson_chat / lesson_notes_save / lesson_hand` | the writes, with the `pf_text_flags()` filter and a 30/minute ceiling                                       |
| `public.lesson_board_save / lesson_board_clear`        | bounded saves; clearing is tutor-only on the server                                                         |
| RLS                                                    | read for the two people on the booking only; `revoke insert, update, delete` from `anon, authenticated`     |

The Agora secrets are not in SQL: they are edge-function secrets. See
[`docs/LESSON.md`](../docs/LESSON.md) §3.

## 3c. What the settlement migration adds

`20261119090800_session_refunds.sql` is the end of a session: the learner pays
to open the call, sits it, then either signs it complete or asks for a refund
within 72 hours; an admin decides between the learner and the tutor. It adds the
two states (`Refund requested`, `Refunded`), the deadline columns, and two
functions — `pf_request_refund()` and `pf_resolve_refund()` — that refuse a
request before the session has ended, a tutor deciding their own case, and a
second decision on the same session. Nothing in it moves money: it records the
decision, and the reversal is issued by the payment provider.

`20261119090500_lesson_settlement.sql` is the timed call: the clock, the
extension, and the figure both people sign before any money moves. It runs after
3b and is safe to run twice.

| Object                                   | What it does                                                                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `public.lesson_settlements`              | one row per lesson: amount, minutes billed, rate, both signatures, `agreed_at`. Read by the two people, written by nobody |
| `public.lesson_start(booking)`           | the clock starts on the first join; a request becomes confirmed → running quietly, so one action is one notification      |
| `public.lesson_extend(booking, minutes)` | either person adds 5–60 minutes, up to four hours in total, and the end time moves                                        |
| `public.lesson_finish(booking, started)` | either person stops the clock; `pf_session_fee()` prices the lesson, one event and one note are written                   |
| `public.lesson_settle_open(booking)`     | opens (or refreshes) the settlement at the server's figure                                                                |
| `public.lesson_sign(booking, sig, name)` | one signature per side, ≤ 20 kB of path; when both are in, `agreed_at` is set and `bookings.fee_kes` is pinned            |
| `lesson_brief()` / `lesson_state()`      | replaced: they also carry `started_at`, `ends_at`, `extra_minutes`, `rate_kes`, `fee_kes` and the settlement              |
| `bookings_lifecycle()`                   | replaced: one addition, `pf.quiet`, so the lesson room's two-step move does not send three notifications                  |

The amount is never sent from the browser. `pay` charges the pinned
`fee_kes` when there is one, and `amountForSession()` prefers it over its own
arithmetic — the signature, not the clock, is the last word.

## 4. What each migration does

### Moderation on the server, and two signals

| Object                                                              | Why                                                                                                                               |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `public.pf_text_flags(body)`                                        | the safety filter, in SQL, mirroring `assets/js/safety.js`                                                                        |
| `public.send_message(booking_id, body)`                             | the only door into `messages`: proves the sender is on that booking, six a minute, stores `blocked`/`reason`, writes `safety_log` |
| `revoke insert on public.messages` + `drop policy "message create"` | a crafted request can no longer skip the function                                                                                 |
| `public.client_errors`                                              | a page that breaks on a phone leaves one row (5 per visit, deduplicated)                                                          |
| `public.events`                                                     | ten named funnel steps, once each per visit                                                                                       |

### M-Pesa

| Object                                                     | Why                                                                         |
| ---------------------------------------------------------- | --------------------------------------------------------------------------- |
| `public.payment_status`                                    | `pending · sent · success · failed · cancelled · timeout`                   |
| `public.payments`                                          | amount, masked MSISDN, checkout id (unique), receipt, result                |
| `revoke insert, update, delete … from authenticated, anon` | only the edge functions write money                                         |
| `public.notify_payment()` + trigger                        | "Payment received · receipt …" in the learner's bell, and the tutor is told |

The four functions in `supabase/functions/` still have to be deployed and given
their secrets — the table alone takes no money. That is
[`docs/MPESA.md`](../docs/MPESA.md) §3–4.

## 5. The dashboard settings that are not SQL

Do these once, in this order:

| Where                                  | What                                                                                                                            | Why                                                                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Authentication → URL configuration** | Site URL = your deployed origin. Redirect URLs: your deployed `https://…/reset.html` **and** `http://localhost:8000/reset.html` | the recovery link is built as `<origin>/reset.html`; a mismatch silently falls back to the Site URL                     |
| **Authentication → Email templates**   | _Reset password_ switched on, pointing at `{{ .ConfirmationURL }}`                                                              | it is the only mail this build sends                                                                                    |
| **Authentication → Providers → Email** | confirmation **off**                                                                                                            | deliberate: sign-up signs straight in; the reset link is the only mail this build sends                                 |
| **Edge Functions**                     | deploy `pay` (one function; `config.toml` sets `verify_jwt = false`)                                                          | Safaricom cannot present a Supabase JWT                                                                                 |
| **Edge Functions → Secrets**           | the seven `MPESA_*` values                                                                                                      | `docs/MPESA.md` §4; `supabase/secrets list` shows names only                                                            |
| **Database → Realtime**                | leave off                                                                                                                       | nothing in this build subscribes; leaving it on only costs you                                                          |
| **Storage**                            | nothing to create                                                                                                               | the paperclip records a name and size; **no upload exists**, so no bucket is needed and none should be made yet         |
| **Database → Extensions**              | nothing to install                                                                                                              | `gen_random_uuid()` is core in PG13+; no `pgcrypto` needed                                                              |
| **Auth → Rate limits**                 | leave the email limits on                                                                                                       | the recovery endpoint is public by design and cannot be used to enumerate users, but the mail cap is the brake on abuse |

## 6. Order of operations

1. **SQL** — Option A or B above, then `notify pgrst, 'reload schema';`
2. **Verify** — paste `supabase/verify.sql`; every row should say `ok`.
3. **Functions** — `supabase functions deploy pay`. One function does the whole M-Pesa path.
4. **Secrets** — `supabase secrets set --env-file supabase/.env.mpesa`.
5. **App check** — Admin → Deployment centre: "M-Pesa ready" should be green, and
   the M-Pesa panel should say `sandbox` or `live`, not "not configured".
6. **Money test** — `docs/MPESA.md` §6, with `0708 374 149`.

## 7. What this does to your data

Nothing. Neither migration drops, truncates or rewrites a row:

- `create table if not exists` for the three new tables,
- `create or replace function` for the new functions,
- `revoke`/`grant` change permissions, not data,
- the only `drop` statements are `drop policy "message create"` and `drop trigger if
exists` before re-creating — the old insert policy is the thing being removed on
  purpose.

`supabase/seed.sql` is unchanged by either migration, so there is no reason to re-run it. If
you do, it truncates and refills only the **reference** tables (institutions,
scholarships, counties, clusters, funding bands, pathways) — never a learner row.

## 8. If you need to back out

Payments, in this order (this **does** delete receipts — export first):

```sql
select * from public.payments;          -- keep this if you might need it
drop trigger if exists payment_notify on public.payments;
drop function if exists public.notify_payment();
drop table if exists public.payments;   -- drops the policies and indexes with it
drop type if exists public.payment_status;
```

Moderation, only if you must:

```sql
drop table if exists public.client_errors, public.events;
drop function if exists public.send_message(bigint, text);
drop function if exists public.pf_text_flags(text);
-- messages: re-open direct inserts (this is a downgrade, not a fix)
create policy "message create" on public.messages for insert with check (sender_id = auth.uid());
grant insert on public.messages to authenticated;
```

## 9. What has been checked

These files were not written and left untested:

- `schema.sql` was applied to a **fresh PostgreSQL 17** with a Supabase-shaped shim
  (`auth.users`, `auth.uid()`, `anon`, `authenticated`) — it runs clean.
- The database was then **rolled back to its pre-moderation state** (payments, client_errors,
  events dropped; `send_message`, `pf_text_flags`, `notify_payment` dropped;
  `payment_status` dropped; the old `"message create"` policy and the `insert` grant
  put back), and **only the two migration files** were applied. Every object came
  back, the old policy was gone, and both files ran a **second time without error**.
- After migrating, behaviour was re-tested as three real users: a clean message
  inserts, a phone number is stored `blocked` with `safety_log` +1, someone else's
  booking is refused, a direct insert gets `permission denied`.
- `verify.sql` was run against both a complete and a deliberately broken database:
  it reports `ok` for every check when current, and names the exact migration when
  an object is missing — including when `payments` does not exist at all.
