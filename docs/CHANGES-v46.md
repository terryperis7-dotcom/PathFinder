# v46 · the six things that were broken

Build 46. One pass over the six defects that were reported against the phone build,
each traced to its cause rather than patched at the surface.

---

## 1 · Safety centre / Sign out sat in a floating card, clipped

**What was wrong.** `.side-foot` had three competing rule sets — a wrapping row, a
fixed row, and a column — and the drawer reserved 92px under it for a navigation bar
that no longer floats over it. The account block therefore hung above the bottom edge
with its right-hand word cut to `#A…`.

**What it is now.** The drawer owns the whole screen above the bottom nav (z 80) and
reserves no strip of its own (10px + the safe area). The account block is the **last
row of the drawer** — `margin-top: auto` — with two full-width rows inside it, and no
text is ever ellipsised on a 390px phone.

`assets/css/app.css` · `tests/theme.test.js` (assertion rewritten to the new intent)

---

## 2 · A tutor had the learner's navigation

**What was wrong.** The phone bottom bar (`#bottomNav`) was one hardcoded list —
Home / My path / Schools / Funding / Tutors — for every role. The sidebar branched on
role; the bar did not. A tutor's phone offered a shopfront: a list of tutors to hire.

**What it is now.** One list per job, built by `renderShell()` from the session role:

| role | the five |
|---|---|
| learner | Home · My path · Schools · Funding · Tutors |
| tutor | Workspace · Requests · Students · Sessions · Messages |
| admin | Console · Users · Requests · Payments · Safety |

Requests carries the tutor's live count of unasked requests; Messages carries the
unread count; Requests opens the workspace on its `?tab=requests` pane. The bar and the
sidebar now use the same words, order and destinations.

`assets/js/shell.js` · `tests/roles.test.js` (6 new checks, one per role + the negative)

---

## 3 · Messaging stopped working

Three separate faults, all silent:

1. **The id.** `push("message", …)` was handed the booking's *local* id. A booking made
   on this device is `b1699…` until it syncs, `Number("b1699…")` is `NaN`, and
   `SB_MAP.message` refuses it — so the row was dropped with no word. It now resolves
   `serverId || id` before queueing.
2. **The flush.** `flushSync()` ran once, at `DOMContentLoaded`. A message typed after
   the page had loaded waited for the *next* page load, which for a phone that stays
   open is never. `chatSendText()` flushes on the keystroke.
3. **The reload.** A thread asked the database for messages once, when it opened. The
   other person's replies never arrived until the page was reloaded. The open thread now
   re-reads every 8s while it is visible, and on `focus`.

And nothing fails silently any more:

* a message the browser could not queue is marked **"Not sent — this device only"**, in
  the thread, under the text;
* a message the server refused (a 4xx) or held back (the safety filter) is marked the
  same way, with the reason;
* a 404 on `send_message` now says *"The send_message function is not installed on this
  database — apply supabase/migrations/20261119090000_moderation_and_telemetry.sql"*;
* a 404 on the `session_messages` view says so once, instead of looking like a thread
  where nobody has written to you.

`assets/js/chat.js` · `assets/js/supabase.js` · `assets/css/app.css` ·
`tests/roles.test.js` (6 new checks: the live send, the database id, the empty queue,
the refused row)

---

## 4 · Profile pictures did not save

**What was wrong.** A save meant "the call did not throw". A browser that keeps nothing
— private mode, a sandboxed frame, an origin that is full — returns happily and keeps
the picture nowhere, and the page said "Picture updated".

**What it is now.**

* `pfSaveProfile()` **reads the shelf back** and compares; `ok` is only true when the
  data on the device is the data that was written.
* A photo that fails is retried once at 96px (a few kilobytes), which is what actually
  fits when a 160px one does not.
* The page says what happened: "Picture saved", or "This browser will not store a
  picture that size — your initials were kept".
* A picture picked **before** signing in now follows the account in, instead of
  vanishing at the moment sign-up succeeds.

`assets/js/core.js` · `assets/js/avatar.js` · `assets/js/profcard.js` ·
`tests/roles.test.js` (5 new checks: the read-back, the shelf, the re-read, the
rendered `<img>`, the guest picture)

Still device-local by design: the picture lives in this browser's profile key. Across
devices it needs a storage bucket and a column on `profiles`, which is a schema change
and was not made in this pass.

---

## 5 · The time slot list is a calendar

**What was wrong.** One flat list — "Mon 8–10 AM, Mon 2–4 PM, Tue 8–10 AM …" — which is
not how anybody thinks about a week.

**What it is now.** A month calendar, Monday first, with the days the tutor keeps open
lit in green and a count of the bands on each; pick a day, and **that day's** bands
appear underneath, each naming its own date ("Thursday 20 Nov"). The window is eight
weeks: far enough to plan a mock, near enough that the promise means something. The
first open day is selected by default, so the sheet is never a dead end. Arrow past a
month with nothing open and it steps to one that has something.

One component, `pfCalendarHTML` / `pfCalTimesHTML` / `pfCalendarWire` in `core.js`,
used by **both** the request sheet and the safeguarded checkout, so the two doors to a
session cannot drift apart. A tutor who has published no week still gets the single
honest "Ask for a time" — nothing pretends to be a promise on their behalf. The request
carries the day and the band that were chosen.

`assets/js/core.js` · `assets/js/pages/tutors.js` · `assets/js/pages/checkout.js` ·
`assets/css/app.css` · `tests/roles.test.js` (6 new checks)

---

## 6 · The demo prompt came back on a real M-Pesa deployment

**What was wrong.** `pfPayConfig()` caught a failed health call and filed it as
`{configured: false}`. `pfPayMode()` read "not configured" as `demo`, and the card
offered **"Pay KES 500 · demo"** on a deployment wired to real Daraja — one cold start,
one page opened before the network came back, and the real prompt became a simulator.
Pressed, it wrote a `DEMO…` receipt for a real booking.

**What it is now.**

* `pfPayMode()` has its own answer for a check that did not arrive: **`unreachable`**.
  It is not demo, and it never becomes demo.
* The card says *"The payment service did not answer, so nothing is being offered until
  it does — this is not a demo build"*, and offers **Retry**, which forces a fresh
  health call and repaints.
* The session card on the inbox follows the same rule: simulator only when the
  deployment **says** it is a simulator.
* The simulator itself is unchanged, and still only exists for a build with no Daraja
  keys.

`assets/js/mpesa.js` · `assets/js/inbox.js` · `tests/mpesa.test.js` (5 new checks: the
unanswered check, the sentence, the retry, no prompt sent, and a genuinely keyless
deployment still allowed to say so)

---

## Test totals

| suite | before | after |
|---|---|---|
| app | 242 | 242 |
| roles | 161 | **185** |
| M-Pesa | 95 | **100** |
| theme | 87 | 87 |
| admin / lesson / calendar / session / others | — | unchanged, all green |

`npm test` 242 · static 44 HTML · SQL 36 tables / 61 policies / 36 RLS · render 42 pages
clean · click 31/31 pages, **379** controls · roles 185 · mpesa 100 · theme 87 ·
lesson 282 · admin 353 · session 83 · calendar 96 · communication 41 · live 37 · auth 34 ·
signals 22 · onboarding 56 · verification 33 · sw 33.

`PF_BUILD = "46"`.

## Files touched

```
assets/js/core.js              calendar component, profile read-back, guest picture
assets/js/shell.js             one bottom bar per role
assets/js/chat.js              instant send, server id, live thread, unsent marks
assets/js/supabase.js          actionable 404s, a flush that tells the truth
assets/js/avatar.js            verified save, smaller second attempt
assets/js/profcard.js          the same wording for a refused picture
assets/js/mpesa.js             unreachable is not demo; Retry
assets/js/inbox.js             the same rule on the session card
assets/js/pages/tutors.js      the request sheet: calendar, then bands
assets/js/pages/checkout.js    the same calendar on the safeguarded checkout
assets/css/app.css             drawer foot, the calendar, the unsent mark
tests/roles.test.js            +24 checks
tests/mpesa.test.js            +5 checks
tests/theme.test.js            drawer assertion rewritten
tests/app.test.js              build 46
docs/CHANGES-v46.md            this file
```
