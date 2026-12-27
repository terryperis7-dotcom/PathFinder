# v35 — six doors closed, one phone pass, three coloured steps

Everything below is in the build you are holding. The suites are green:
**1,797 checks across 13 files**, plus 42 HTML files checked, 36 SQL tables /
61 policies checked, 39 behaviour checks on a real Postgres, and a real-browser
sweep of 17 pages at 390px and 360px.

---

## 1 · A learner can no longer apply to become a tutor

That was the ask, and it was more than one button. The route had five doors, and
all five are now shut:

| door | where it was | what it is now |
| --- | --- | --- |
| The role cards at sign-up | `signup.html` offered Student / **Tutor** / **Admin** | one card: Student. A line under it says tutoring and admin access are added by the PathFinder team after review |
| `?role=tutor` in the URL | `signup.js` read the parameter and pre-selected the card | the parameter is ignored; `suRole` is `"student"` and nothing can change it |
| "Join as a tutor" on the homepage | a card under Features | reads *"See the tutor directory"* and links to it; the copy explains that educators are onboarded by the team |
| "Become a tutor" in the learner area | a tab and a button on the tutor directory | gone. The directory has two views now: find a tutor, and your own sessions |
| The application form itself | `renderJoin()` — name, phone, subject, rate, submit | deleted. An old `?tab=join` link lands on the directory instead |

**The database agrees.** The page was never the real guard: anybody could post
`{"role":"tutor"}` to the sign-up endpoint. So the rule moved into Postgres:

* `handle_new_user()` now inserts `'student'` and reads **nothing** from the
  metadata. New file: `supabase/migrations/20261119110000_signup_creates_a_learner.sql`.
* The same file re-creates `pf_set_role(uuid, text)` — the one function that can
  grant a role — with the limits it already had: admin only, never yourself,
  never the last admin who can still sign in, and every change written into the
  trail with the admin's id on it.
* Granting `tutor` also creates the `tutor_profiles` row the directory reads,
  with all four checks `false`. **A role is not a badge.**

Two behaviour checks now try the attack on a real database — insert an auth user
whose metadata says `admin`, and one that says `tutor` — and both come out as
`student`. They run in `tools/sql_harness/run.sh`.

## 2 · An admin grants the tutor role, in one place

`admin/users.html` → Users & roles → any learner's row now has **Make tutor**
next to **Make admin**, and a tutor's row has **Remove tutor**.

The confirm sheet says what the role does and does not do:

> They can be listed in the tutor directory. The four checks are recorded
> separately on the Verification page — a role is not a badge.
>
> Granting the role does not verify anybody: identity, TSC, conduct and
> safeguarding are recorded on the Verification page before a badge appears.

The button is not offered on your own row or on another admin's. The demo
account list, the export, and the trail all carry the change (`Made a tutor ·
Wanjiku Muthoni · student → tutor`).

The old "tutor application queue" on the same page is kept, retitled **Tutor
application · recorded off-site** — applications that arrive by phone or email
still need a decision, and approving one is what tells you who to give the role
to. There is no form on the site that feeds it.

## 3 · The phone pass

Not a redesign — five specific things that were wrong at 390px, plus the audit
tool that found them.

**The bug that mattered most:** every homepage band is written
`<div class="container section-sm">`, and the rule `.section-sm { padding: 52px 0 }`
was wiping the container's side padding. On a desktop that was invisible; on a
phone the text ran to the edge of the glass. Fixed in `style.css`, 16px on a
phone like every other container.

Then:

1. **The quiz's "Change stage or subjects"** had no CSS at all — chips and a link
   in one line of text, so the link wrapped mid-sentence as a two-line underline.
   `.stage-where` is a flex row now, and on a phone the link takes its own line.
2. **Sideways tab strips cut a word in half** (the admin console's 11 tabs, the
   tutor workspace's). They scroll already; now the last 26px fades, so a cut tab
   reads as "more to the right" instead of "broken".
3. **Four stat cards were four screens.** A grid whose children are all `.kpi`
   is 2×2 on a phone now, so a tutor's numbers fit one screen.
4. **Targets a thumb can hit.** Checkboxes 24px, the logo and the console search
   44px, `chip-btn` 38px, `Safe.` links 44px. Text inputs are 16px so iOS stops
   zooming when you tap one.
5. **Small print.** The 8.5–9px chips (KENYA, DEMO, SAMPLE) are 10px on a phone.

Two smaller ones: the homepage's lone full stop after *clear path* sat on a line
of its own on a narrow screen (it is glued to the phrase now), and the two hero
buttons are equal full-width steps instead of a wide one beside a narrow one.

**`tools/phone_audit.py`** is new and re-runnable: it walks 17 pages at 390×844
and 360×740 in Chromium and reports sideways overflow, targets under 30px and
text under 11.5px. Current result: **every page fits a phone, 0 overflow, 0 small
targets**, at both sizes.

## 4 · The three step cards have colour

"Three steps, that's it" was three white cards with muted green 01/02/03.

Each step now has its own hue — **green, clay, amber** — carried in exactly three
places: a 5px edge down the left, the numeral in a filled chip, and the heading.
The card body keeps its paper, with a wash that fades into it, because a coloured
slab behind a paragraph is what makes a card look like a poster instead of a page.

At night the same three hues lift a step (`#17a276 / #e2703c / #e0ab3a`), the
numeral flips to dark text on the bright chip, and the wash becomes a 14% tint —
a pale wash on graphite is just a white rectangle. The new class is `step-tile`,
not `step-card`, because `.step-card` already meant something else in the tutor
list.

---

## The migrations question

**One command: paste `supabase/schema.sql` into the Supabase SQL editor and run
it.** It is idempotent — `create table if not exists`, `create or replace
function`, `drop policy if exists` before every `create policy` — so it brings an
old database up to date and changes nothing on one that is current. No table is
dropped, no row is touched.

If you would rather apply only what is new, `supabase/MIGRATIONS.md` lists the
ten delta files in order. Run `20261119090250_booking_status_values.sql` **on its
own** — Postgres will not add an enum value and use it in the same transaction,
and the editor sends a file as one transaction.

`supabase/verify.sql` prints one line per feature as `ok` or `MISSING`, with the
filename that fixes it. It now also reports the two new role rules:

```
 ok | roles · signing up can only create a learner
 ok | roles · only an admin can change a role (pf_set_role)
```

**If you do nothing else, run the new file.** Without
`20261119110000_signup_creates_a_learner.sql` an old database still trusts
whatever role a browser puts in the sign-up metadata — the UI no longer offers
the choice, but the endpoint would still honour it.

---

## What was checked

```
tests/app.test.js            173     tools/check_html.py      42 files
tests/admin.test.js          308     tools/check_sql.py       36 tables / 61 policies / 36 RLS
tests/ui.test.js             543     tools/sql_harness        39 behaviour checks
tests/roles.test.js           98     tools/phone_audit.py     17 pages × 2 sizes
tests/onboarding.test.js      56     tools/theme_mirror.py    97 night rules mirrored
tests/auth.test.js            34
tests/signals.test.js         22     render                  41 pages
tests/mpesa.test.js           56     clicks                  31/31 (354 controls)
tests/session.test.js         70
tests/lesson.test.js         215
tests/verification.test.js    33
tests/theme.test.js           70
tests/communication.test.js   41
```

New checks this round: 7 in `roles.test.js` (no apply button, no apply copy, no
application form, a stale `?tab=join` falls back, Make tutor exists, the sheet
says a role is not a badge, the account and the trail change), 2 in
`ui.test.js` (only a learner card, and `?role=` cannot change it), 15 in
`theme.test.js` (the three hues, the night lift, and each phone rule), and 2 in
the SQL harness (the attack, and the unverified tutor row).
