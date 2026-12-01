# Migrations: what to run on an existing database

If your Supabase project was created before server-side moderation shipped, it is
missing two things: moderation and telemetry, and the `payments` table. This page is
the whole update. Nothing here deletes a row.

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

### Option B — the two delta files, in order

If you prefer to apply only what is new:

```
supabase/migrations/20261119090000_moderation_and_telemetry.sql
supabase/migrations/20261119090100_mpesa_payments.sql
```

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
> ```

Either way, finish with:

```sql
-- makes the new tables visible to the REST API immediately
notify pgrst, 'reload schema';
```

(Supabase normally reloads the PostgREST schema cache by itself after DDL; this is
the manual fallback for the case where `/rest/v1/payments` answers `404` while the
table plainly exists.)

## 3. What each migration does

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

## 4. The dashboard settings that are not SQL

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

## 5. Order of operations

1. **SQL** — Option A or B above, then `notify pgrst, 'reload schema';`
2. **Verify** — paste `supabase/verify.sql`; every row should say `ok`.
3. **Functions** — deploy the four, `mpesa-callback` with `--no-verify-jwt`.
4. **Secrets** — `supabase secrets set --env-file supabase/.env.mpesa`.
5. **App check** — Admin → Deployment centre: "M-Pesa ready" should be green, and
   the M-Pesa panel should say `sandbox` or `live`, not "not configured".
6. **Money test** — `docs/MPESA.md` §6, with `0708 374 149`.

## 6. What this does to your data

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

## 7. If you need to back out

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

## 8. What has been checked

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
  it reports `ok` for eleven checks when current, and names the exact migration when
  an object is missing — including when `payments` does not exist at all.
