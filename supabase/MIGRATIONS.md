# Migrations: what to run on an existing database

If your Supabase project was created before server-side moderation shipped, it is
missing four things: moderation and telemetry, the `payments` table, the session
timer columns on `bookings`, and the **session lifecycle** — the phase vocabulary,
the `session_events` trail, the triggers that price and settle a session, and the
demo-payment path. This page is the whole update. Nothing here deletes a row.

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

## 2. Apply it — pick one

### Option A — re-run the schema (simplest, recommended)

Open `supabase/schema.sql` and run the **whole file** in the SQL editor.

It is written to be re-runnable: `create table if not exists`, `create or replace
function`, `drop policy if exists` before every `create policy`, `alter table … add
column if not exists`. Running it on an up-to-date database changes nothing; running
it on an old one brings it up to date. No table is dropped, no row is touched.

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

The amount is never sent from the browser. `mpesa-stk` charges the pinned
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
| **Edge Functions**                     | deploy `mpesa-stk`, `mpesa-status`, `mpesa-config`, and `mpesa-callback` **with `--no-verify-jwt`**                             | Safaricom cannot present a Supabase JWT                                                                                 |
| **Edge Functions → Secrets**           | the seven `MPESA_*` values                                                                                                      | `docs/MPESA.md` §4; `supabase/secrets list` shows names only                                                            |
| **Database → Realtime**                | leave off                                                                                                                       | nothing in this build subscribes; leaving it on only costs you                                                          |
| **Storage**                            | nothing to create                                                                                                               | the paperclip records a name and size; **no upload exists**, so no bucket is needed and none should be made yet         |
| **Database → Extensions**              | nothing to install                                                                                                              | `gen_random_uuid()` is core in PG13+; no `pgcrypto` needed                                                              |
| **Auth → Rate limits**                 | leave the email limits on                                                                                                       | the recovery endpoint is public by design and cannot be used to enumerate users, but the mail cap is the brake on abuse |

## 6. Order of operations

1. **SQL** — Option A or B above, then `notify pgrst, 'reload schema';`
2. **Verify** — paste `supabase/verify.sql`; every row should say `ok`.
3. **Functions** — deploy the four, `mpesa-callback` with `--no-verify-jwt`.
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
