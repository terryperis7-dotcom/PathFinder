# v36 — a tutor you can actually find, and nothing fake in the way

Three reports came in from people using the live site, not from tests:

1. *"I signed up as a tutor, then signed in as a learner and I could not see my
   other account as a tutor."*
2. *"Sample accounts and DEMO badges are showing to real users."*
3. *"The admin list shows this device only, not everybody who signed up."*

All three were real. The first one had **two** causes, and the second half of it
was found by driving a real browser against the real server — the unit tests
could not see it. Below is what was wrong, what changed, and how to check it on
your own project in one minute.

---

## 1 · A tutor could be created and stay invisible for ever

### What was wrong

`profiles` is private by design: row level security lets you read **your own**
row and nothing else. The directory page, however, was looking tutors up by name
in a **list that ships in the browser** (`PF_TUTORS` — eight demonstration
tutors). So:

* a real tutor was never in that list, and
* there was no readable path from a tutor row in the database to a **name**, so
  nothing could have put them there.

Granting the role wrote a `tutor_profiles` row, and that row was unreachable from
the learner side. That is the whole bug.

### What changed

**A view, not a wider table.** `supabase/migrations/20261119120000_tutor_directory.sql`
creates `public.tutor_directory`: one row per tutor a learner may see.

| It carries | It never carries |
| --- | --- |
| name, county, area | email |
| subjects, mode, rate | school, stage |
| the four checks + `verified` | who verified them, when they applied |
| published availability | anything from a demonstration account |

Two `where` clauses matter: `suspended = false`, so a ban removes somebody from
the directory the instant an admin uses it, and `not p.demo`, so a sample account
can never appear in a real directory. Granted to `anon` and `authenticated` —
a signed-out visitor can look at tutors, which is what a directory is for.

**The client reads it.** `tutorDirectoryLoad()` fetches the view and fills
`PF_LIVE_TUTORS`; `allTutors()` / `findTutor()` read that and nothing else.
The sample list is only reachable from an explicit demo account on a build with
no backend.

**The tutor's own record.** The workspace used to *invent* one — subjects
"Mathematics", rating 4.5, KES 450 — and every edit went into `localStorage`, so a
real tutor saw somebody else's numbers and a learner saw nothing at all. Now:

* `tutorSelfLoad()` reads their row from `tutor_profiles` and keeps it in memory;
* a tutor with **no** row gets an honest card — *"Your tutor record is not
  created yet"* — and a button that creates it, instead of a fake dashboard;
* **My profile** writes `subjects`, `area`, `bio`, `mode` and `rate_kes` to that
  row (previously it only patched `profiles.name`, which is why a save appeared
  to do nothing);
* publishing an availability window writes `availability` rows, so the slots a
  learner sees are the slots the tutor opened.

### The second cause — found in a real browser, not in a test

After all of the above, the live learner page still showed *"No tutors are
listed yet"* while `tutorDirectoryLoad()` returned a row when called by hand.

The load flag was `PF_LIVE_TUTORS.at`. **`at` is a built-in method on every
array**, so `PF_LIVE_TUTORS.at` was truthy before anything had loaded — the page
decided the directory was already fetched, rendered the empty state, and never
made a request at all. Renamed to `loadedAt`. The new UI checks assert the
request is actually made, not just that the page renders.

Related, and worth knowing: the browser probe also needed CORS headers on the
stubbed responses. A failed cross-origin read **rejects**; it does not return an
empty list. The page already distinguishes the two — *"The directory could not be
reached"* with **Try again** — and that path is now tested as well.

---

## 2 · A price a tutor could set and the database would refuse

`tutor_profiles.rate_kes` was `check (rate_kes between 350 and 600)`. The
interface has offered **300–2500** since the rate card was built
(`PF_RATE_MIN` / `PF_RATE_MAX`). So a tutor who typed `800` pressed Save, the
update was rejected, the page said *"Saved"*, and their details stayed behind.

`20261119121000_tutor_rates_and_profile_writes.sql` widens the constraint to the
range the interface offers and names it. It does **not** touch the four checks,
`verified_at` or suspension — `guard_tutor_profile()` still freezes those for
everybody who is not an admin, so a wider price range does not widen a badge.

---

## 3 · No samples, no DEMO chips, for anybody with a real account

Everything demonstration-only is now gated on `pfDemoAccount()` **and** a build
with no backend:

| Where | Live build |
| --- | --- |
| Seeded sample accounts in the admin list | not seeded |
| `DEMO` chips, "Add DEMO request", "Show the sample directory", SAMPLE badges | not rendered |
| Sample rows in requests / safety / dashboard | replaced by the real (possibly empty) table |
| "Use demo *role*" buttons on the lock screen | not rendered — sign-in is the only door |
| The demo tour on sign-in | block removed from the DOM at boot |
| The sample tutor directory | only for the explicit demo account, with the *"These are samples"* banner |

Seeding is now a **local-build tool**: `adCanSeed()` / `adSeedBtn()` produce the
seed buttons, and the action switch refuses `seed-report` on a live build even if
somebody forges the attribute.

One more invented label went with them: the sidebar called every tutor account
*"TSC Tutor"*. It says **Tutor**, and **TSC tutor** only once a reviewer has
recorded the TSC check.

---

## 4 · The admin sees everybody, or is told why not

The console read `ACCOUNTS` from local storage, so on a live deployment it was
showing *this device*. It now hydrates from `profiles` (RLS: admins only) plus
`tutor_profiles`, so each row shows the tutor's real check count and a **Verify**
button that points at the actual row.

* A failed read paints **"The account list could not be read"** with **Retry** —
  never a silent fallback to sample rows.
* A stale read can no longer overwrite a good one: `adHydrate()` keeps an attempt
  counter and only the newest read may paint. (This was a real race: the first
  paint's error landed after a second render and replaced a good list.)
* "Make tutor" on a live account calls `pf_set_role()` (which creates the
  unverified row) and then **re-reads** the accounts, so the new record's checks
  appear without a page reload.

---

## What to run on your project

Two files, both safe to run more than once:

```
supabase/migrations/20261119120000_tutor_directory.sql
supabase/migrations/20261119121000_tutor_rates_and_profile_writes.sql
```

or re-run `supabase/schema.sql`, which now contains both. Then, one line:

```sql
select name, county, subjects, rate_kes, verified from public.tutor_directory;
```

Everyone who should be findable is in that list. If somebody is missing, the
migration file ends with the four possible reasons and the query that tells you
which one applies — role not `tutor`, `demo` true, suspended, or no
`tutor_profiles` row (the admin's **Make tutor** button is what creates it).

---

## Verified

| Suite | Checks |
| --- | --- |
| 13 JS suites (admin, ui, lesson, app, roles, theme, session, onboarding, mpesa, communication, auth, verification, signals) | **1,770** — all green |
| SQL behaviour harness on a real Postgres (two passes, plus `verify.sql`) | **46** (55 after v37) |
| `check_sql.py` | 36 tables, 61 policies, 36 RLS switches |
| `check_html.py` / `render_check.js` | 42 files / 41 pages clean |
| `click_check.js` | 350 controls on 31 pages |
| `phone_audit.py` | every page fits a phone |
| Real-browser probes (stubbed Supabase) | signed-out · live learner · demo · live admin · failing DB · live tutor with and without a row |

The probes, in one line each:

* **signed-out visitor** — locked panel, no sample names, 0 demo buttons.
* **real learner** — two tutors from the database, their real rates; the
  unverified one is shown, labelled *"Waiting on verification"* and cannot be
  requested.
* **demo account** — samples with the *"These are samples"* banner (intended).
* **live admin** — three real rows, `(you)` on their own, `2/4 checks` + **Verify**.
* **failing database** — *"could not be read"* + **Retry**, no fake rows.
* **live tutor, no row** — *"Your tutor record is not created yet"*, no invented
  subjects, no invented rating.
* **live tutor, with a row** — their 800/hr, `2/4` checks, *"Tutor"* in the
  sidebar; **My profile** pre-filled from the row and saving it sends
  `PATCH tutor_profiles` with `rate_kes: 950`.
