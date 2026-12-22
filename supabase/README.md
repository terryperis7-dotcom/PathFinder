# Connecting PathFinder to Supabase (real accounts)

Without this, PathFinder runs in **local demo mode**: accounts and progress live
in the visitor's browser and no request leaves the device. That is the default,
and it is a complete experience — use it for demos and for the pilot.

Adding Supabase switches on real email accounts, cloud sync of grades and
assessments, and a shared admin safety queue.

---

## 1. Create the project

1. Create a project at [supabase.com](https://supabase.com).
2. Copy the **Project URL** and the **publishable** (anon) key from _Project settings → API_.
3. Never copy the `service_role` key into this repo — it bypasses every RLS rule.

## 2. Create the schema

The six files in `supabase/migrations/` follow it, in filename order — they add
moderation, payments, the session clock, the session lifecycle, **the lesson room**
and lesson settlement. `START-HERE.md` (in the bundle) lists them with what each does.

Open _SQL editor_ and run, in order:

```
supabase/schema.sql     -- 36 tables, enums, triggers, 61 RLS policies, indexes
supabase/seed.sql       -- a sample of the institution register, 12 scholarships, 47 counties, 14 clusters
```

`schema.sql` is re-runnable: it drops the policies it owns and recreates them,
uses `create table if not exists`, and `alter table … add column if not exists`
for the report outcome columns. Run it again after a pull without dropping data.

Audit the SQL without a database:

```bash
npm run test:sql
# checked 30 tables, 54 policies, 30 RLS switches — all SQL checks passed
```

`seed.sql` is generated — do not hand-edit it. Change `assets/js/data.js` and run:

```bash
npm run seed
```

## 3. Point the app at your project

Edit `assets/js/supabase-config.js`:

```js
const SUPABASE = {
  url: "https://YOUR-PROJECT.supabase.co",
  anonKey: "eyJhbGciOi..."
};
```

That single file is the only thing standing between demo mode and live mode.
Everything else checks `sb.enabled()` at runtime.

## 4. Auth settings

- _Authentication → Providers → Email_: on.
- _Authentication → URL configuration_: add your deployed origin and
  `http://localhost:8000` as redirect URLs. The reset link is built as
  `<origin>/reset.html`, so the origin must match exactly or Supabase falls back
  to the Site URL and the link lands on the home page.
- **Email confirmation can stay off.** The build does not ask for it: sign-up
  signs straight in. The one email it relies on is the password-recovery message
  (_Authentication → Email templates → Reset password_), so check that it is
  switched on and that _Reset password_ points at `{{ .ConfirmationURL }}`.
- Rate limits: the recovery endpoint is public by design and answers `200` for an
  address that does not exist, so it cannot be used to discover accounts. Supabase's
  own per-hour email cap is the brake on abuse — leave it on.

## 5. Make yourself an admin

Register normally in the app, then run once in the SQL editor:

```sql
update public.profiles set role = 'admin' where email = 'you@example.com';
```

Reload `/admin/dashboard.html` and the console unlocks.

## What is in the schema

| Area           | Tables                                                                                | Who can read it                                                                 |
| -------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| People         | `profiles`, `tutor_profiles`                                                          | your own row; the tutor directory is public but suspension-aware                |
| Learning       | `grades`, `quiz_answers`, `pathway_matches`, `assessments`, `targets`, `shortlists`   | the learner only                                                                |
| Sessions       | `bookings`, `messages`, `availability`, `session_log`, `reviews`                      | the two parties on the booking                                                  |
| Safety         | `reports` (+ `resolution`, `resolved_at`, `resolved_by`), `safety_log`, `suspensions` | the reporter for their own row, admins for the queue                            |
| Trust          | `verify_checks`, `verify_submissions`, `tutor_applications`                           | the tutor for their own, admins to decide                                       |
| Comms          | `notifications`                                                                       | your own rows plus broadcasts to your role                                      |
| Money          | `payments`                                                                            | the learner, their tutor, admins — **read only**; only the edge functions write |
| Accountability | `admin_actions`                                                                       | admins only, append-only                                                        |
| Reference      | `institutions`, `scholarships`, `counties`, `clusters`, `funding_bands`, `pathways`   | everyone (read-only)                                                            |

Triggers do the things a client must never be trusted to do:

- `booking_decision_notify` writes the learner's notification when a booking
  moves to Confirmed / Declined / Completed, running as the definer so the
  learner does not need write access to their own inbox.
- `report_notify` puts every new report in the admin safety queue.

Every policy is exercised by `tools/check_sql.py`, which fails the build if a
table has RLS with no policy, if a policy points at a missing table, or if a
personal table is made world-readable.

## What the client does with it

| Layer    | File                      | Behaviour                                                                                                               |
| -------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Auth     | `assets/js/auth.js`       | Supabase Auth sign-up / sign-in. Role and suspension are read from `profiles`, never from the browser                   |
| REST     | `assets/js/supabase.js`   | one `sb.call()` door with token refresh; writes are **queued** if offline and replayed in order                         |
| Mapping  | `SB_MAP` in the same file | `push("booking" \| "message" \| "note" \| "assessment" \| "review", …)` turns a local row into the exact PostgREST body |
| Fallback | every page                | if `SUPABASE.url` is empty, hashing and storage stay local (PBKDF2, 60 000 iterations)                                  |

## Verifying it works

1. Register an account, sign out, sign back in.
2. _Table editor → profiles_: your row exists with role `student`.
3. Log a mock in the tracker, reload: the row is in `assessments`.
4. Open **Admin → Deployment centre** — the Supabase check turns green.
5. Approve a request as admin: the learner's bell shows the decision even after
   a reload (the trigger wrote it), and _Admin → Overview → Action trail_ has the
   entry.
6. As a tutor, mark a session complete: `session_log` gains a row with a fee
   derived from the published rate. No money moves — payments are not live.

## Known limits

- The nine tutors in the tutor directory are sample data and have no database
  row, so bookings with them stay on the device. Real tutors register as
  `tutor`, appear in `tutor_profiles` once an admin verifies them, and their
  bookings sync.
- Notifications are written by database triggers and by admins. A learner's
  browser cannot insert one, so the client does not try.
- Email confirmation is **off by design** in this build (deferred by the owner).
  The recovery email is the only mail PathFinder sends; a reset link is good for
  one hour and one use, and the page refuses a link that is dead _before_ it asks
  for a password.
- The demo-mode reset ("Password help" with no keys) changes a password for an
  account that lives in one browser. It proves nothing — the page says so — and
  it refuses demo accounts outright.

---

## Moderation runs on the server

The browser filter (`assets/js/safety.js`) stops a message before it is sent and
tells the learner why. It is a courtesy, not a control: a client can be edited.
The rule that counts is at the end of `schema.sql`:

- `public.pf_text_flags(body)` returns the reasons a message is refused —
  `phone number`, `social handle (@…)`, `social app name`, `offensive language`.
  It mirrors the browser filter pattern for pattern.
- `public.send_message(p_booking_id, p_body)` is the only door into
  `public.messages`. It checks the caller is on that booking (learner or the
  tutor on it), allows six messages a minute per sender, stores the row with
  `blocked` and `reason` set by the database, and writes `safety_log` when it
  catches something.
- `revoke insert on public.messages from authenticated, anon` — there is no
  insert policy any more, so a crafted request cannot skip the function.
- The client's offline queue replays messages through the same function
  (`flushSync()` calls `sb.sendMessage()` rather than a table insert).

Checked against a real Postgres 17 with a Supabase-shaped shim (`auth.users`,
`auth.uid()`, `anon`/`authenticated`), not only read as text:

```
clean message            → inserted, blocked = false
"call me on 0712 345 678"→ inserted, blocked = true, reason = phone number, safety_log +1
someone else's booking   → "That conversation is not yours"
seventh message a minute → "Slow down — six messages a minute"
direct insert as learner → permission denied for table messages
```

## Two tables that tell you what happened

| Table           | Written by                    | Who reads it                  | Notes                                                                                                                                                                                           |
| --------------- | ----------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client_errors` | any browser, signed in or not | admins                        | capped at **five per visit**, deduplicated by message; carries page, message, stack, user agent — never a grade, a name or anything typed                                                       |
| `events`        | a signed-in browser           | the account itself and admins | ten named steps (`signed_in`, `signup_done`, `onboarding_done`, `quiz_done`, `request_sent`, `message_sent`, `assessment_saved`, `report_sent`, …), once each per visit, twenty a visit at most |

**Admin → Deployment centre → "What the server saw"** reads both. In demo mode
it says so and sends nothing: `pfEvent()` and `pfReportError()` are no-ops until
`sb.enabled()` is true, and they never carry free text.

## If you are not on Supabase

Supabase grants `authenticated` and `anon` the table privileges and creates
`auth.uid()` for you. On plain Postgres you must do it yourself, and the grants
must **not** include `insert` on `messages`:

```sql
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.profiles, public.tutor_profiles,
      public.bookings, public.notifications, public.safety_log, public.reports,
      public.session_log, public.reviews to authenticated;
grant select on public.messages to authenticated;
grant insert on public.client_errors to anon, authenticated;
grant select on public.client_errors to authenticated;
grant select, insert on public.events to authenticated;
grant usage, select on all sequences in schema public to anon, authenticated;
```

## Updating an existing project

If your database was created before the moderation work, it needs two migrations. Paste
[`supabase/verify.sql`](verify.sql) first: it prints `ok` or `MISSING` for every
feature and names the file that fixes it. Then either re-run `schema.sql` (it is
re-runnable and touches no data) or apply the two files in `supabase/migrations/`
in order. Everything that is a dashboard setting rather than SQL — Auth URLs, the
reset template, function deployment, secrets, Realtime, Storage — is in
[`supabase/MIGRATIONS.md`](MIGRATIONS.md).

## M-Pesa

`payments` and the four functions in `supabase/functions/` are the payment path.
`insert`, `update` and `delete` are revoked on the table, so the only writer is a
function holding the service key. Setup, the seven secret names and the sandbox
walkthrough are in **`docs/MPESA.md`** — start there rather than here.

```bash
supabase functions deploy mpesa-stk mpesa-status mpesa-config
supabase functions deploy mpesa-callback --no-verify-jwt   # Safaricom cannot send a JWT
npm run test:functions                                      # the money rules, without a phone
```
