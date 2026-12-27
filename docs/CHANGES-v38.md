# v38 — two doors in, one honest exit

Four things were broken at once, and they were all the same broken idea: that a
role is something an administrator hands out. It is not. A person decides whether
they are here to learn or to teach, and an administrator's job is the safety of
the room — not the power to turn a learner into a tutor, or a tutor back into a
learner.

So v38 does three things: it opens a **tutor sign-up door**, it takes the tutor
role **out of the admin console**, and it makes **Delete** mean deleted.


> **v39 addendum (your files).** `supabase/migrations/20261227134111_tutor_signup_and_ban.sql`
> and `20261227134236_restore_owner_guard_and_message_rule.sql` are the project
> owner's own versions and are used **unmodified**; my `20261119122000_…` file is
> gone. They add a fourth rule this note did not know about: **only the owner
> account can grant or remove administrator access** (and only the owner can delete
> an administrator), enforced in `pf_set_role()`, `pf_ban_user()` and
> `guard_profile()`, with `is_owner()` reading the address in SQL — never in the
> browser. See §7 for what that meant for the rest of the project.

---

## 1 · "I signed up as a tutor and no learner can see me"

The v35 decision — *every account starts as a learner* — was right about admin and
wrong about tutor. `handle_new_user()` wrote `role = 'student'` and no
`tutor_profiles` row, and the directory view reads `tutor_profiles`. A tutor could
sign in, reach the tutor pages, and be **invisible to every learner on the
platform**, with no button anywhere that could fix it.

| before | now |
| --- | --- |
| one sign-up form, learner only | two doors: `signup.html` (learner) and **`tutor/signup.html`** (I teach) |
| a tutor account could only be made by an admin, after review | the tutor makes it: subjects, county, rate, in one screen |
| no `tutor_profiles` row → not in the directory | the same transaction writes the row: subjects, county, `rate_kes`, four checks `false`, `verified_at null` |
| invisible until somebody in the console remembered | listed **the day they join**, marked *awaiting verification* |
| a stage question ("CBC Grade 6") on a tutor's form | no stage: a tutor has no timetable. The form asks for a rate instead |

`handle_new_user()` now reads `role` from the sign-up metadata and accepts
`student` or `tutor` **only**:

```sql
v_role := coalesce(nullif(trim(v_meta->>'role'), ''), 'student');
if v_role <> 'tutor' then v_role := 'student'; end if;   -- admin is never granted here
```

**Verification did not move.** The role gets you listed; the badge is still earned
by the four checks (identity, TSC, good conduct, safeguarding), each recorded by a
named reviewer. The directory chip reads *"3 verified · 9 listed"* rather than
pretending the list is all verified.

## 2 · An admin cannot change anybody's role

The console had four buttons — Make tutor, Remove tutor, Make admin, Remove admin
— and one of them was the only way a tutor could exist. That is gone:

| removed | kept |
| --- | --- |
| `Make tutor`, `Remove tutor` — no markup, no handler, no verb | `Make admin` / `Remove admin`, still refusing yourself and the last admin |
| a role change logged as "Made a tutor" | `pf_set_role(uuid, text)` accepts **`'admin'` or `'student'` only**, and refuses a tutor row with a sentence rather than an error code |
| — | every change still writes `events.role_change` with who did it |

`pf_set_role` is the authority, and the browser is a mirror of it:

```sql
if v_target_role = 'tutor' then
  raise exception 'A tutor account stays a tutor account. Suspend the listing instead.';
end if;
if p_role not in ('admin', 'student') then
  raise exception 'An administrator can grant admin access, and nothing else.';
end if;
```

The server also refuses a caller who is not an admin, so a hand-written fetch from
a learner's browser does nothing.

## 3 · Ban deletes the account

"Ban" used to leave the row behind, suspended: the person still occupied their
email, still appeared in the numbers, and "unban" put them back with one tap.
Banned now means **deleted**, and the record of *why* survives the account.

`pf_ban_user(p_profile uuid, p_reason text)`:

1. writes an `events` row `account_deleted` — `{profile, name, email, role, reason}`
   plus the admin's id, which is the point: the trail outlives the account;
2. `delete from auth.users where id = p_profile` (cascade takes the profile, the
   tutor row and the sessions);
3. refuses **yourself** and refuses the **last admin**.

The console asks once, in a dialog that says *"This is not a suspension. It cannot
be undone."*, takes a reason, and only then calls the function. A failure says so
and changes nothing — the account stays in the list.

The device-only "Remove" (two taps) is gone too: one destructive path, the same
one on both sides.

## 4 · A demo you can still show, without a second build

The three demonstration accounts had been deleted from live builds for good
reason — a real learner should not find three imaginary classmates. But the tour
is how the platform gets explained to a head teacher, a reviewer or a buyer.

Now there is **one labelled entry** on the sign-in page:

- Local build: unchanged ("One-click demo accounts").
- Real deployment: relabelled **"Explore the demo"**, and it says *"Nothing here is
  real — no lesson, no payment, no message leaves this device, and your own
  account is untouched."*
- The three accounts are written to the device **only when the button is pressed**
  (`pfEnsureDemoAccounts()`), never at boot.
- The session they start carries `demo: true` and **no token**, so every loader
  that talks to Supabase bails on it — the tour cannot read a real row, and a real
  learner never sees a demo row.

## 5 · The safety check belongs to the account, not the phone

`onbDone()` read `S.onboarding[uid].completed` — a per-device record. A tutor who
signed in on a second phone was asked to sign again, and (worse) a learner could
clear the gate by clearing storage.

New column `profiles.onboarded_at` and function `pf_onboarded()`, which stamps it
once and returns the date (idempotent: the second call keeps the first date).
`myProfile()` selects it, the session carries it, and `onbDone()` in a real
deployment answers from the server. If the migration has not been run yet, the
local record still holds and the gate says so instead of looping.

---

## 6 · The lesson room was not fake — it was silent

The report was *"the session room doesn't work, I cannot see the other user — I
think the session is just fake."* Two defects, both real, both on the client:

**a. A real link opened the demo room.** The lesson page decided between "real"
and "demo" on one thing: is there a session on this device? A WhatsApp or
Messenger link opens in a browser with its own storage and no sign-in, so the
answer was no — and the page walked into the demonstration room, which has the
same lobby, the same camera, the same clock and nobody else in it. That *is* what
"fake" looks like. Now a link with no session gets a card that says a room needs an
account, offers **Sign in and come back** (`signin.html?next=/lesson/index.html?b=7`),
and keeps the demo behind a button that names itself: *"Open the demo room
instead"*. `signin.html` honours `next` — and only a path on this site, so it is not
an open redirect.

**b. The learner's link carried the wrong id.** A booking made on a phone has a
local id and, once written, a `serverId`. The room only knows the second. Every
page was building its link from `b.id`, so the **learner's** "Join the call" opened
a lesson that does not exist while the **tutor's** link (built from the row) worked
— the tutor sat in a room on their own. One helper now decides:

```js
function pfCallId(b) { return b.serverId ? String(b.serverId) : String(b.id || ""); }
```

used by `session.js`, `inbox.js`, `chat.js` and `tutor-workspace.js`.

**c. Copying is not a promise.** `Copy invite link` said "copied" whenever
`navigator.clipboard` existed, even when the promise rejected — and on a phone over
http there is no clipboard at all. When copying is refused the link is now written
into the chat panel, where it can be long-pressed, and the toast says so.

**The one thing the code cannot fix:** two phones cannot see each other until
`supabase functions deploy agora-token` has run on the project and the App ID /
Certificate secrets exist. Before that the room says exactly that, with the command,
instead of opening a room with nobody in it (`apiErrorText`, 404 → *"The video
function has not been deployed on this project yet"*).

---

## 7 · What your `schema.sql` changed, and what it needed

Your `schema.sql` makes `tutor_directory` **verified tutors only** — all four checks
true *and* `verified_at` stamped — and returns `slots` as jsonb `{day, band}`
objects instead of `"Day|Band"` strings. Three things had to follow, none of them in
your files:

| Consequence | What I changed |
| --- | --- |
| **Nothing ever wrote `verified_at`.** Not the console, not a trigger, not a function. With a verified-only view, a checked tutor would still never appear and the directory could only be filled by a hand-written `UPDATE`. | New file of mine, `20261227140000_verification_is_recorded.sql`: a trigger that stamps `verified_at` when the fourth check is recorded (keeping the first date), clears it when a check is revoked or the tutor is suspended, `pf_record_check()` as the one admin-only door per check with an `events` row, and `v_tutor_listing` — every account that teaches, with the sentence saying why they are or are not listed. |
| **The console could not verify a real tutor at all.** The Verify panel only ticked boxes in `S.verify` on the device; it never wrote `tutor_profiles`, and `adTutorList()` could not even see a live tutor, so the panel only opened for sample tutors. | `admin.js`: real tutors now appear in the verification list; each check is written through `pf_record_check()`; a refusal takes the tick back off and shows the database's own sentence. `supabase.js`: the device's stale overrides are dropped after a live read, so the console cannot show a badge the database does not have. |
| **jsonb slots** would have painted `[object Object]` in the slot grid. | `pfTutorRecord()` reads `{day, band}` **and** the old `"Day|Band"` strings; both come out as the same `{d, t, key}`. |

Two smaller consequences, honestly stated:

- A tutor who signs up is **not** in the learner directory until an admin records
  the four checks. That is your rule, and `v_tutor_listing` makes it visible rather
  than mysterious. The empty-directory copy on `student/tutors.html` now says so
  instead of promising same-day listing.
- The console's "an admin can do this" copy is now "the owner can" where it applies:
  the browser never holds the owner's address, so it shows the database's refusal
  rather than guessing.

---

## 8 · The CI failure in `agora_test.ts` was the test's fault

`deno test supabase/functions/_shared/` failed on one check — *"secrets:
whitespace is not a secret"*, `expected false, got true` — and the cause was a test
that had not kept up with the feature it was testing.

The test answered `"abc"` for **every** secret name except `AGORA_APP_CERTIFICATE`,
which it set to `"   "`. Since v37 the certificate may be set under any of five
names, so the function skipped the blank one, found `"abc"` under
`AGORA_CERTIFICATE`, and correctly reported *the secrets are set*. The test was
measuring the aliases, not the spaces.

Fixed by asking one question per test:

| Test | What it pins |
| --- | --- |
| whitespace is not a secret | only the two canonical names are answered; a value of spaces reads as missing |
| spaces around a real value are not part of it | a pasted `"  abcdef0123\n"` still works |
| a blank name does not hide the same secret under another | the alias fallback, which is what the old test accidentally broke |

`deno test --allow-env supabase/functions/_shared/` → **50 passed, 0 failed**.
Nothing in `agora.ts` needed to change: `first()` already trimmed and skipped
blanks.

---

## What to run

```
supabase/migrations/20261227134111_tutor_signup_and_ban.sql        (your file)
supabase/migrations/20261227134236_restore_owner_guard_and_message_rule.sql   (your file)
supabase/migrations/20261227140000_verification_is_recorded.sql    (mine, added)
```

or `supabase/schema.sql` (re-runnable; it contains the same objects). Then
`notify pgrst, 'reload schema';`. Details and two check queries in
`supabase/MIGRATIONS.md` §1e.

**`pf_ban_user` deletes from `auth.users`.** It is `security definer`, so it must
be owned by a role with that right (the SQL editor's `postgres` is fine).

## Tests

| Suite | Before | Now |
| --- | --- | --- |
| `tests/app.test.js` | 173 | 173 |
| `tests/ui.test.js` | 564 | **568** |
| `tests/admin.test.js` | 312 | **322** |
| `tests/roles.test.js` | 125 | **140** |
| `tests/lesson.test.js` | 215 | **226** |
| `tests/session.test.js` | 70 | **75** |
| `tests/theme.test.js` | 70 | 70 |
| `tools/sql_harness` | 55 | **83** |
| **14 JS suites** | 1,808 | **1,853** |

New behaviour covered: a tutor sign-up sends `role:"tutor"` with its subjects and
rate, and a hand-written `role:"admin"` on the same door is stored as a learner;
the console has no tutor button at all and no wording that offers one; Delete asks
first, calls `pf_ban_user` with the reason, removes the row, and admits a refusal;
a refused delete keeps the account listed. In SQL: a tutor sign-up produces the
directory row unverified; `pf_set_role` refuses a tutor grant and a tutor
demotion; the last admin cannot be deleted; `pf_onboarded()` is idempotent.

## Files

| File | Change |
| --- | --- |
| `supabase/migrations/20261227134111_tutor_signup_and_ban.sql` | the owner's own file, unmodified |
| `supabase/migrations/20261227134236_restore_owner_guard_and_message_rule.sql` | the owner's own file, unmodified |
| `supabase/migrations/20261227140000_verification_is_recorded.sql` | new — the fourth check stamps `verified_at`; `pf_record_check`; `v_tutor_listing` |
| `supabase/schema.sql` | same objects, re-runnable |
| `tutor/signup.html`, `assets/js/pages/tutor-signup.js` | new — the tutor door |
| `assets/js/auth.js` | `doSignUp` sends `role` + `subjects`; `signInDemo` works in any build; session carries `subjects`, `onboardedAt` |
| `assets/js/core.js` | `PF_DEMO_ACCOUNTS` + `pfEnsureDemoAccounts()` — demo on request, not at boot |
| `assets/js/pages/signin.js` | the labelled "Explore the demo" entry |
| `assets/js/pages/admin.js` | tutor buttons gone; Delete → `pf_ban_user` with a reason; no `del` verb; verification writes `pf_record_check`; real tutors in the verify list; the database's own refusal shown |
| `assets/js/onboarding.js` | `onbLive()`, `onbStamp()`, server-backed `onbDone()` |
| `assets/js/supabase.js` | `myProfile` also selects `onboarded_at`; `pfTutorRecord` reads jsonb slots; `sb.call` keeps the server's sentence; stale device overrides dropped after a live read |
| `assets/js/pages/tutors.js` | the empty-directory copy tells the truth about how a tutor appears |
| `assets/js/pages/tutor-workspace.js` | a local tutor's card starts from the subjects they chose |
| `assets/js/shell.js`, `sw.js` | the new page in `URLS`, the crumb, the precache |
| `assets/js/session.js` | `pfCallId()` — the call link carries the database row |
| `assets/js/inbox.js`, `assets/js/chat.js`, `assets/js/pages/tutor-workspace.js` | the same id in every link into the room |
| `assets/js/lesson/app.js` | no demo behind a real link; `lessonSignInCard()`; invite copy that cannot lie |
| `assets/js/pages/signin.js` | `?next=` honoured (same-site paths only) |
| `signup.html`, `signin.html` | links to the tutor door |
| `docs/ROLES.md`, `supabase/MIGRATIONS.md` | the role rules and the migration |

## Still open

- **Agora:** `supabase functions deploy agora-token` and
  `20261119090400_lesson_room.sql` are still the user's to run. Without the
  function the room now says *"The video function has not been deployed on this
  project yet"* instead of opening a room with nobody in it — that sentence is the
  proof that the client is behaving and the deploy is what is missing.
- **Award-year copy** (funding/KUCCPS assume the 2026 intake while KCSE is
  Nov 2027) — unchanged, still a decision rather than a bug.
