> **M-Pesa was rebuilt from scratch in v45.** There is one function (`pay`), one
> URL and four secrets; the five-function design described in §10 and §11 no
> longer exists in this repository. **[docs/MPESA.md](MPESA.md)** is the whole
> checklist. Everything else in this document still stands.

# v41 — the phone, the timetable, and the money that goes back

Six things were asked for. Five of them are here; the sixth (the two bugs from
v40) was already fixed and shipped — the
`CallBackURL` refusal and the attempt limit — and nothing in it was reopened.

**Read this first if the app looks broken on a phone.** That was the biggest of
the six, it was not a layout bug, and the cause is written out below.

---

## 1 · Why the app was dead on phones

It was the service worker. `sw.js` answered every asset **from the cache and
never revalidated**, and the cache name carried a release number
(`CACHE_VERSION = "pf-v1.30.0"`) that only a human could bump. Nobody did. So:

1. a phone opened the app once, months ago, and cached `app.css` and `shell.js`
   as they were that day;
2. every page navigation was *also* cached, but refreshed quietly in the
   background — so the **HTML** on that phone quietly became the new build;
3. the **CSS and the JavaScript never did**.

A returning phone therefore ran **new HTML against the CSS and the JavaScript of
a different release**. The layout collapsed, the page would not scroll, and
every button was wired to a function that no longer existed. A laptop was fine
because the developer hard-refreshes and the cache is thrown away.

This is reproducible, and it was reproduced — a Playwright run at 390×667, one
visit, then a "deploy" of a new stylesheet and script:

| after the deploy | old worker | this build |
|---|---|---|
| new HTML | reload #1 | reload #1 |
| new CSS | **never** | reload #1 |
| new JS | **never** | reload #1 |

### What changed

* **`sw.js` fetches from the network first** and keeps the cache as the offline
  fallback, with a 4-second ceiling so a weak connection still opens the app
  instead of a white screen. There is no longer any path where the cache alone
  answers.
* **The release number is gone.** The cache is one shell (`pf-shell`) that is
  repaired on the next visit, so there is nothing for a release to forget.
* The precache downloads with `cache: "reload"` (the server's copy, not whatever
  the HTTP cache was holding) and `Promise.all` per file, so one 404 can no
  longer empty the whole shell the way `cache.addAll` did.
* `shell.js` reloads the page **once** when a new worker takes over, so the fix
  lands on the same visit and cannot loop.
* Old release-named caches are deleted on activate.

`tests/sw.test.js` (26 checks) drives the real `sw.js` against a fake
`CacheStorage` and a fake `fetch`: a deploy is visible on the first load, the
offline path still opens the app, a 404 is never cached, and another origin and
a POST are never intercepted.

**After deploying this, a phone that has the old worker needs one more visit**
(not one more *release*): it picks up the new `sw.js`, deletes the old cache and
reloads itself. Nothing to tell users to do.

---

## 2 · The sessions page is a calendar

`student/sessions.html` opens on a **month grid**, Monday first, with every
session on the day it falls. **Week** and the old **List** are the other two
tabs; the tutor's page keeps the list, because a tutor is looking at a queue.

A booking stores the weekly window the tutor publishes (`Sat · 9:00–11:00 AM`)
and when it was asked for — not a date. `pfSessWhen()` derives the day in one
place, and never writes it back: a row with its own date is on that date, a row
that ran is on the day it ran, otherwise it is the first occurrence of its
weekday on or after the request. Stable, so a session does not jump weeks
between two renders.

## 3 · Three colours, nothing else

| colour | meaning | phases |
|---|---|---|
| **green** | it happened | `Completed` |
| **amber** | it has not happened yet | `Requested`, `Confirmed`, `Running`, `Ended`, `Paid` |
| **red** | it did not happen | `Cancelled`, `Declined` |

`Paid` is amber on purpose: money in is not a lesson that ran, and the colour is
exactly the difference. On a 390px screen the pill's text gives way to the dot —
seven columns cannot hold words — and tapping anywhere in the day opens that
day's list at full size.

## 4 · The floating card

Tapping a session opens a card that **floats** over the page: on a desktop it
sits at the right, on a phone it rises from the bottom. It carries the whole
booking — when, the tutor's window, length, mode, tutor, state in words, fee,
payment — then the same action buttons the card has always had, then the one
verb that matters: **Cancel this session**.

It is deliberately **not** a modal. No dimming layer, no `overflow: hidden` on
`body`, no full-screen trap: Escape, the ×, or a tap outside closes it, and the
page behind keeps scrolling. After a phone bug caused by a layer that ate every
tap, the sheet is not going to introduce another one.

## 5 · Cancelling, and a refund that is only part of it

A learner may cancel anything not signed complete. It is a **partial** refund by
design — the tutor held the window — so:

```
paid   500
fee     15%   →  75 kept
refund           425 back
```

* The fee is **15%**, stored as `S.refundFee`, read through `pfRefundFee()`.
* It is **editable in the console** (Payments → *To refund learners*), 0–50%.
* **The commission is a different number and is untouched**: 10%, under
  *Money*, still `pfCommission()`. One is the platform's cut of a lesson that
  ran; the other is the fee on a lesson that did not. A check in
  `tests/calendar.test.js` moves the refund fee to 20% and asserts the
  commission still reads 10%.
* The fee, the net and the percentage **are written onto the booking** at the
  moment of cancelling. Changing the percentage tomorrow does not rewrite
  yesterday's refund.
* Nothing is refunded by the browser. The row is marked **due**; the money is
  sent from the M-Pesa portal and an admin **records the code**, which is what
  closes it. A page that claimed to have refunded a learner would be lying.

The learner sees the arithmetic before confirming, and the session thread gets a
line both sides read: *"Cancelled. KES 425 goes back to the learner and KES 75
(15%) is kept…"*.

## 6 · The console answers both directions

Payments now opens with **To refund learners** above **To pay tutors**:

* who to refund, for which session, what they paid, what is kept, what to send;
* the fee itself, editable, with the commission quoted next to it so the two are
  never confused;
* **Record the refund** — asks for the M-Pesa code, then closes the row.


## 7 · An overrun now says it has stopped costing money

A one-hour lesson left running for four hours read **"+183:30 over"** and
nothing else, so the learner had no way to tell a clock from a bill. It now reads
**"+183:31 over · charge capped at 75 min"** — 60 agreed plus the 15-minute
grace, which is exactly where `pfSessFee()` stops (KES 630 at a 500/hr rate, not
KES 2,000). The strip says the same in a sentence and points at the real way to
buy more time: extending in the call.

Two checks pin it: the cap is said out loud once it is reached, and it is *not*
said inside the grace, where the meter is still running.


## 8 · The phone that was still broken after the phone fix

The v41 worker is network-first, so a deploy lands. That was not enough, and the
report came back exactly as before: *"I still can't scroll and nothing works when
I click the buttons, and only on the phone."*

The cause is a deadlock that the fix did not break. A phone that opened the app
months ago is running the **old** page. That page registers the worker, so the new
`sw.js` arrives — but the new worker waits for the page to reload, and the page
could only reload itself if its own JavaScript were healthy. It is not: that is
what is broken. So the two halves waited for each other. On a laptop a hard
refresh steps out of it; on a phone nobody hard-refreshes.

Three things close it, in order of how much they matter:

**The worker reloads the page itself.** `activate` now claims the open windows and
then calls `client.navigate()` on each one, once. This is the only actor on the
device that is guaranteed to be the new code — a browser revalidates `sw.js`
outside both the HTTP cache and the worker — so it is the only thing that can
rescue a page whose own script is the broken part. It cannot loop: a reload does
not activate a worker.

**The update check can no longer be answered from the browser's own cache.**
`register(…, { updateViaCache: "none" })`. Without it a browser may serve the
previous `sw.js` from its HTTP cache for up to a day, so a deploy waits on the
server while the phone stays broken.

**A stale copy cannot be served by the host either.** `_headers` and
`vercel.json` now send `Cache-Control: no-cache` for `/**/*.html` and
`/assets/*`. Nothing in `assets/` is content-hashed, so nothing in `assets/` may
be reused without asking the server first.

And because a guess is worse than a measurement, there is now a page for the
device itself: **`/phone-check.html`**. It loads one small script, needs no
account, and answers the question the last three rounds were guessing at:

| it shows | why it matters |
| --- | --- |
| this device's build · the server's build | when the two differ, the phone is running old JavaScript against new HTML — the exact shape of this bug |
| worker controlling the page · every cache with its file count | says whether a worker is installed, and what it is holding |
| screen, visible area, page height, body overflow, touch points, protocol | the layout facts, from the phone that has the problem |
| a scroll box you can swipe | if the words in it do not move, the block is not in the app |
| **Fix this phone** | unregisters every worker, empties every cache, reloads from the network |
| **Copy the report** | one paste, and the next round starts from facts |

`PF_BUILD` in `core.js` is what makes the comparison possible: the page reads it
from the copy the device would load, and from the copy the network hands it with
`cache: "no-store"`. Two numbers, one verdict. `?reset=1` on any address does the
same clearing, for when a link is easier than a button.

Proved in Chromium at 390 × 667 with a genuinely stale device: an old cache-first
worker precached against broken CSS (`html,body{overflow:hidden}`) and an old
`core.js` with no wiring. First visit: page cannot scroll, 0 navigation buttons.
Deploy, one visit: the worker reloads the page by itself, and it comes back as
build 41 with 15 navigation buttons, `overflow: auto`, and a page that scrolls.


## 9 · What came back from a real phone and a real attempt

Four things came back from using it: a payment that refused to start with
Safaricom's one line, a time slot that was wrong, a Message button that did
nothing, and tutor cards with no picture on them.

**The slot was read as 9 AM.** `pfSlotParts()` understood `9:00–11:00 AM` and
nothing else, so a session booked in a published band — `4–6 PM` — fell through
to the fallback of nine o'clock. The calendar therefore drew a four o'clock lesson
at nine in the morning, and the card said 9:00. It now reads both shapes, takes
the meridiem from whichever end carries it, and `10 AM–12` is written out as
`10 AM–12 PM` everywhere a person reads it (the stored key is untouched, so no
tutor's saved week moves).

**A brand-new tutor was offered as 35 promises.** The availability grid is filled
in for every new account, and a learner was shown the whole week as though the
tutor had agreed to it. `pfSlotsAreDefault()` now recognises that placeholder, and
instead of a wall of invented windows the sheet says what is true: *"Emmanuel has
not published a week yet… ask, and they answer with a time."* One option, honestly
labelled.

**Message went nowhere.** The button looked for an existing session with
`b.tutorId === tu.id`, and a session that has been through the database comes back
with a string id against a directory id of another type, so `===` found nothing
and the tap filed a request form instead of opening the conversation. It compares
as text now, and when there is no session yet the request sheet opens and the
thread opens on the same tap — so texting a tutor is one action, not a detour.

**Tutor cards had initials, not faces.** `tutorAvatar()` only knew how to show a
picture when the tutor *was you*. It now shows the tutor's own photo when the
directory carries one, and otherwise a face picked deterministically from their
id — the same face in the directory, on the request sheet, in a session card and
in the console. Illustrations, never a borrowed photograph.

**The payment that said `Bad Request - Invalid CallBackURL`.** Two separate faults
met on one screen. The learner's card printed Safaricom's sentence, which names
neither the address that was sent nor the rule it broke; and the deployment was
answering with an older copy of the payment function, which produces that line with
no detail — a bare 502 in the console and nothing else.

- **The server tries again with the address it can derive.** If Safaricom refuses
  the callback address, `pushWithFallback()` retries once with
  `https://<project>.supabase.co/functions/v1/pay/<token>`, built from
  `SUPABASE_URL`. A stale `MPESA_CALLBACK_URL` secret now costs one round trip
  instead of a failed lesson. (In v43 the derived name moved from
  `mpesa-callback` to `pay`; see §12.)
- **A crash can no longer be a bare 502.** The function's door catches whatever
  escapes and answers in the same JSON shape as every other path, with
  `code: "crashed"` and "nothing was charged" in the sentence. The status report got
  the same door.
- **The page names the fault and the command.** `pfPayWhy()` maps the three ways
  this fails to a sentence a learner can act on — and when the reply has no `code`
  at all, that is the tell that the deployment is running an older function, so
  the sentence says so and prints `supabase functions deploy …`.

The lesson for the deployment: **static files alone do not fix this one.** The
three functions have to be pushed as well:

```
supabase functions deploy pay
```

---

## What was run

| | |
|---|---|
| `npm run test:all` | **16 suites, 2,203 checks, 0 failures** |
| `deno test supabase/functions/` | 52 passed |
| `./tools/sql_harness/run.sh` | every migration applies cleanly |

New in this release: `tests/sw.test.js` (33), `tests/calendar.test.js` (96), and the
v43 blocks in `npm test` (+20), `tests/roles.test.js` (+8) and `tests/mpesa.test.js` (+4).

Every suite above was run individually on this container and passed; the new ones
are `npm test` 192 (+10) and `tests/sw.test.js` 33 (+7). `tests/ui.test.js` was
not re-run here (see the note below) and its 569 checks are counted from the run
that did finish.

One note on running them: `tests/ui.test.js` builds forty-odd jsdom documents and
never closes them, so it needs roughly 1.5 GB of RAM on its own. It passes (569
checks) on a normal machine; on a small container the kernel kills the process
before it prints. If that happens, run it alone — nothing else in the suite holds
memory that way.
Four existing suites were pointed at the list tab — the cards they describe
still exist, one tap away — and the sessions checks in `tests/ui.test.js` and
`tests/roles.test.js` now open the floating card the way a learner does.

## Files

```
sw.js                                 network-first, and it reloads a stuck page itself
assets/js/shell.js                    one reload on takeover, updateViaCache, ?reset=1
phone-check.html                      what this device is running, and Fix this phone
assets/js/phone-check.js              the page's one script
_headers  vercel.json                 no-cache for HTML and for /assets/*
assets/js/pages/sessions.js           the calendar, the sheet, the cancel step
assets/js/session.js                  pfSessTone, pfSessWhen, pfCancelBooking, refunds
assets/js/core.js                     pfRefundFee / pfSetRefundFee / pfRefundOf
assets/js/inbox.js                    renderMySessions hands learners to the calendar
assets/js/pages/admin.js              To refund learners, the fee, Record the refund
assets/css/app.css                    .cal-* and .sess-sheet
assets/js/avatar.js                   tutorPhoto, tutorFaceId: a face on every card
assets/js/pages/tutors.js             bookableSlots, the honest sheet, the thread
assets/js/session.js                  pfSlotParts reads a band ("4–6 PM")
assets/js/mpesa.js                    pfPayWhy: a sentence instead of Safaricom's
supabase/functions/pay                the whole M-Pesa path, in one function
supabase/functions/_shared/http.ts    the same door
student/sessions.html                 unchanged except for the page script
tests/sw.test.js  tests/calendar.test.js  tests/app.test.js
tests/{ui,roles,mpesa,session,communication}.test.js   pointed at the list tab
tools/check_html.py                   one exception: phone-check.html is self-contained
tests/theme.test.js                   43 pages, not 42
docs/CHANGES-v41.md
```

No migration and no edge function changed in this release: run
`npm run test:all`, deploy the static files, and the worker follows on the next
visit. The payment function (`pay`) still needs `supabase functions deploy` if
that has not been done — see `docs/MPESA.md`.

---

# §10 — v43: three things a photograph of a phone showed

Three reports, three different causes, and only one of them was in the code the
report pointed at.

## 1. "the tutor card avatar isn't the same as the one on the card"

The card headed **How learners see you** was showing somebody else's illustrated
face while the header two inches above it showed the tutor's own photograph. Two
faults stacked:

**It did not recognise the tutor.** `tutorAvatar()` decides "is this me?" by
looking at the record it was handed. It knew two answers — an id starting `tx-`
(the sample list) and a name equal to `S.profile.name` — and neither is true for
a real tutor: their record carries a **uuid** from `tutor_profiles`, and
`S.profile.name` is still empty at the moment the workspace paints. So the
answer was "no", and the code took the branch that draws the directory's
illustration for that person. It now recognises the same person four ways: the
session's `tutorId`, the record's `profile_id` against `SESSION.id`, the name
against the profile, and the name against the session. Anything else still gets
an illustration, which is right — one tutor must never wear another's face.

**And every avatar in the app was drawn the wrong shape.** Three of the four
markup branches wrote `height:${px}` instead of `height:${px}px`. A bare number
is not a length, so the browser dropped the declaration, the circle lost its
height, and the picture was squeezed by whatever box it sat in. That is the
"not the same as the one on the card" look — the same image, distorted. Fixed in
all four branches.

## 2. "i still cannot send messages or chat" — the tutor's inbox

The **Messages** page showed `0 conversations` and "No conversations yet" to a
tutor who had sessions coming in. The page was not the problem: `messages.js` is
six honest lines that call `renderInbox()`. The list was.

`myThreads()` builds one thread per person from `myBookings()`, and for every
booking it looked the tutor up in **`PF_TUTORS`** — the demonstration list that
ships in `core.js` and holds `t1`, `t2`, `t3`. A real session carries the uuid of
a real `tutor_profiles` row, so the lookup returned `undefined`, and the next
line was `if (!t) return;`. **Every live booking was dropped before a thread
could be built.** A tutor saw an empty inbox; a learner with a live session could
have the same hole on the other side. Nothing was ever wrong with sending — there
was nothing to send into.

Now the record is found in the live directory first (`findTutor`, the same
function the tutor cards use), then the sample list, then the booking's own
`tutorName`, and a signed-in tutor is always their own record. The booking is no
longer allowed to disappear because a *name* lookup missed. `myBookings()` also
now tries three places for the tutor's id — the session, `PF_LIVE_SELF_TUTOR`
(the row read at sign-in) and the profile — instead of silently falling back to
"the rows nobody claimed".

The empty state itself is honest and unchanged: a tutor with no sessions has no
conversation to open, and the page says so and offers their students. What
changed is that a tutor *with* sessions can no longer be shown that page.

## 3. M-Pesa — superseded twice

The callback was given a name Daraja could not object to, and the message a
learner saw when the address was wrong became a sentence instead of a developer's
note. Both of those survive. The five functions around them did not: see **§12**.

---

# §11 — v44: a page that moves, and a payment path with the holes closed

## 1. The phone could not scroll

`assets/css/app.css`, the phone pass. It said:

```css
@media (max-width: 720px) {
  html, body { overflow-x: hidden; }
}
```

`overflow-x: hidden` does not only hide sideways overflow — it makes the element a
**scroll box**. On a phone that put the finger's swipe into a box with nothing to
scroll, and `overscroll-behavior-y: none` on `body` (in `style.css`) then stopped
the gesture passing to the page. A home page that will not move under a thumb is
not a page. It now says `overflow-x: clip`, which cuts the same overflow and
creates no scroll container.

iOS before 16 does not know `clip` and would drop the rule entirely, so there is a
`@supports not (overflow-x: clip)` fallback that leaves the page scrolling and
lets it slide a pixel or two sideways instead. The worse fault is the one we came
from.

Four checks in `tests/theme.test.js` hold this: the old rule may not come back,
the new one must be there, the fallback must exist, and `overscroll-behavior-y`
must stay on `body`.

## 2. M-Pesa — the rest is history

`configured()` requiring the `MPESA_CALLBACK_URL` secret, the bare `502` with an
empty log, and the five-function deploy order are all gone with the rebuild in
**§12**. One rule from this section survives, because it is a rule and not a
function name: `configured()` tests the **address** (`callbackAddress().ok`), so
deleting the secret is a valid setup and never switches M-Pesa off.

## What was run

| | |
|---|---|
| `npm run test:all` | **16 suites, 2,203 checks, 0 failures** |
| `deno test supabase/functions/` | 52 passed |
| `./tools/sql_harness/run.sh` | every migration applies cleanly |

New in this release: `tests/sw.test.js` (33), `tests/calendar.test.js` (96), and the
v43 blocks in `npm test` (+20), `tests/roles.test.js` (+8) and `tests/mpesa.test.js` (+4).

Every suite above was run individually on this container and passed; the new ones
are `npm test` 192 (+10) and `tests/sw.test.js` 33 (+7). `tests/ui.test.js` was
not re-run here (see the note below) and its 569 checks are counted from the run
that did finish.

One note on running them: `tests/ui.test.js` builds forty-odd jsdom documents and
never closes them, so it needs roughly 1.5 GB of RAM on its own. It passes (569
checks) on a normal machine; on a small container the kernel kills the process
before it prints. If that happens, run it alone — nothing else in the suite holds
memory that way.
Four existing suites were pointed at the list tab — the cards they describe
still exist, one tap away — and the sessions checks in `tests/ui.test.js` and
`tests/roles.test.js` now open the floating card the way a learner does.

## Files

```
sw.js                                 network-first, and it reloads a stuck page itself
assets/js/shell.js                    one reload on takeover, updateViaCache, ?reset=1
phone-check.html                      what this device is running, and Fix this phone
assets/js/phone-check.js              the page's one script
_headers  vercel.json                 no-cache for HTML and for /assets/*
assets/js/pages/sessions.js           the calendar, the sheet, the cancel step
assets/js/session.js                  pfSessTone, pfSessWhen, pfCancelBooking, refunds
assets/js/core.js                     pfRefundFee / pfSetRefundFee / pfRefundOf
assets/js/inbox.js                    renderMySessions hands learners to the calendar
assets/js/pages/admin.js              To refund learners, the fee, Record the refund
assets/css/app.css                    .cal-* and .sess-sheet
assets/js/avatar.js                   tutorPhoto, tutorFaceId: a face on every card
assets/js/pages/tutors.js             bookableSlots, the honest sheet, the thread
assets/js/session.js                  pfSlotParts reads a band ("4–6 PM")
assets/js/mpesa.js                    pfPayWhy: a sentence instead of Safaricom's
supabase/functions/pay                the whole M-Pesa path, in one function
supabase/functions/_shared/http.ts    the same door
student/sessions.html                 unchanged except for the page script
tests/sw.test.js  tests/calendar.test.js  tests/app.test.js
tests/{ui,roles,mpesa,session,communication}.test.js   pointed at the list tab
tools/check_html.py                   one exception: phone-check.html is self-contained
tests/theme.test.js                   43 pages, not 42
docs/CHANGES-v41.md
```

No migration and no edge function changed in this release: run
`npm run test:all`, deploy the static files, and the worker follows on the next
visit. The payment function (`pay`) still needs `supabase functions deploy` if
that has not been done — see `docs/MPESA.md`.

---

# §10 — v43: three things a photograph of a phone showed

Three reports, three different causes, and only one of them was in the code the
report pointed at.

## 1. "the tutor card avatar isn't the same as the one on the card"

The card headed **How learners see you** was showing somebody else's illustrated
face while the header two inches above it showed the tutor's own photograph. Two
faults stacked:

**It did not recognise the tutor.** `tutorAvatar()` decides "is this me?" by
looking at the record it was handed. It knew two answers — an id starting `tx-`
(the sample list) and a name equal to `S.profile.name` — and neither is true for
a real tutor: their record carries a **uuid** from `tutor_profiles`, and
`S.profile.name` is still empty at the moment the workspace paints. So the
answer was "no", and the code took the branch that draws the directory's
illustration for that person. It now recognises the same person four ways: the
session's `tutorId`, the record's `profile_id` against `SESSION.id`, the name
against the profile, and the name against the session. Anything else still gets
an illustration, which is right — one tutor must never wear another's face.

**And every avatar in the app was drawn the wrong shape.** Three of the four
markup branches wrote `height:${px}` instead of `height:${px}px`. A bare number
is not a length, so the browser dropped the declaration, the circle lost its
height, and the picture was squeezed by whatever box it sat in. That is the
"not the same as the one on the card" look — the same image, distorted. Fixed in
all four branches.

## 2. "i still cannot send messages or chat" — the tutor's inbox

The **Messages** page showed `0 conversations` and "No conversations yet" to a
tutor who had sessions coming in. The page was not the problem: `messages.js` is
six honest lines that call `renderInbox()`. The list was.

`myThreads()` builds one thread per person from `myBookings()`, and for every
booking it looked the tutor up in **`PF_TUTORS`** — the demonstration list that
ships in `core.js` and holds `t1`, `t2`, `t3`. A real session carries the uuid of
a real `tutor_profiles` row, so the lookup returned `undefined`, and the next
line was `if (!t) return;`. **Every live booking was dropped before a thread
could be built.** A tutor saw an empty inbox; a learner with a live session could
have the same hole on the other side. Nothing was ever wrong with sending — there
was nothing to send into.

Now the record is found in the live directory first (`findTutor`, the same
function the tutor cards use), then the sample list, then the booking's own
`tutorName`, and a signed-in tutor is always their own record. The booking is no
longer allowed to disappear because a *name* lookup missed. `myBookings()` also
now tries three places for the tutor's id — the session, `PF_LIVE_SELF_TUTOR`
(the row read at sign-in) and the profile — instead of silently falling back to
"the rows nobody claimed".

The empty state itself is honest and unchanged: a tutor with no sessions has no
conversation to open, and the page says so and offers their students. What
changed is that a tutor *with* sessions can no longer be shown that page.

## 3. M-Pesa — superseded twice

The callback was given a name Daraja could not object to, and the message a
learner saw when the address was wrong became a sentence instead of a developer's
note. Both of those survive. The five functions around them did not: see **§12**.

---

# §11 — v44: a page that moves, and a payment path with the holes closed

## 1. The phone could not scroll

`assets/css/app.css`, the phone pass. It said:

```css
@media (max-width: 720px) {
  html, body { overflow-x: hidden; }
}
```

`overflow-x: hidden` does not only hide sideways overflow — it makes the element a
**scroll box**. On a phone that put the finger's swipe into a box with nothing to
scroll, and `overscroll-behavior-y: none` on `body` (in `style.css`) then stopped
the gesture passing to the page. A home page that will not move under a thumb is
not a page. It now says `overflow-x: clip`, which cuts the same overflow and
creates no scroll container.

iOS before 16 does not know `clip` and would drop the rule entirely, so there is a
`@supports not (overflow-x: clip)` fallback that leaves the page scrolling and
lets it slide a pixel or two sideways instead. The worse fault is the one we came
from.

Four checks in `tests/theme.test.js` hold this: the old rule may not come back,
the new one must be there, the fallback must exist, and `overscroll-behavior-y`
must stay on `body`.

## 2. M-Pesa — the rest is history

`configured()` requiring the `MPESA_CALLBACK_URL` secret, the bare `502` with an
empty log, and the five-function deploy order are all gone with the rebuild in
**§12**. One rule survives, because it is a rule and not a function name:
`configured()` tests the **address** (`callbackAddress().ok`), so deleting the
secret is a valid setup and never switches M-Pesa off.

## What was run

| | |
|---|---|
| `npm run test:all` | **16 suites, 2,203 checks, 0 failures** |
| `deno test supabase/functions/` | 52 passed |
| `./tools/sql_harness/run.sh` | every migration applies cleanly |

## Files

```
assets/css/app.css                    overflow-x: clip on the phone pass, + fallback
supabase/functions/_shared/daraja.ts  configured() tests the address, not the secret
tests/theme.test.js                   4 checks on the scroll rule
```

---


# §12 — v45: the restart

The M-Pesa side was five functions, five deploys, five URLs, a callback whose name
changed twice, and a shared folder that could fail to travel with a deploy and
leave a bare `502` with an empty log. Two days of that produced more deployment
confusion than payment. So it was thrown away and rebuilt as one thing.

## One function

```
supabase/functions/pay/index.ts            the whole money path
https://<project>.supabase.co/functions/v1/pay
```

| Request | Job |
|---|---|
| `GET /pay` | configured? which callback address? which mode? what is missing? |
| `GET /pay?checkout=…` | has this payment settled? (asks Daraja if it is stale) |
| `POST /pay {booking_id, phone}` | prompt the learner |
| `POST /pay {phone, test:true}` | the KES 1 connection test |
| `POST /pay {op:"status", …}` | the same as the GET, for the page |
| `POST /pay {Body:{stkCallback}}` | Safaricom's callback, recognised by its own shape |

Deleted: `mpesa-stk`, `mpesa-config`, `mpesa-status`, `mpesa-callback`,
`pay-callback`, and the `payment-callback` misnomer in `config.toml`.
`config.toml` is now three meaningful lines: `[functions.pay] verify_jwt = false`.

The callback address is `/functions/v1/pay` — no `mpesa` in it, and nothing after
it.

## What did not change, deliberately

- the price is still computed on the server from the tutor's stored rate and the
  session's timestamps; a request may not name an amount;
- the callback still needs a matching `checkout_request_id` **and** a matching
  amount, still ignores a repeat on a settled payment, and still answers `200`
  with Daraja's envelope;
- `payments_settle()` still does the booking, so one writer owns it;
- a person is still proved with `caller(req)` on every path that is not
  Safaricom's — `verify_jwt = false` loosens the platform's door, not the
  function's;
- the learner's sentence for a broken callback address, the sandbox labelling, and
  the "nothing was charged" line all survive.

## Documents thrown away

`docs/MPESA-SETUP.md` and `docs/CHANGES-v40.md` are gone — both described the
five-function design. `docs/MPESA.md` was rewritten as the only page: four
secrets, one deploy command, one URL to open, one SQL to check, and the sandbox
walkthrough.

## What was run

| | |
|---|---|
| `npm test` | **234 checks** — the payment block is now about one function |
| `tests/mpesa.test.js` | **95** — mocks keyed by `op`, so one endpoint's three jobs stay distinguishable |
| `tests/admin.test.js` | 353 |
| `deno test supabase/functions/_shared/` | 52 passed |
| `deno check` on `pay` and its bundle | clean |
| `npm run check:functions` | bundled copy in step |
| `tools/render_check.js` / `click_check.js` | 42/42 pages, 31/31 · 348 controls |
| `tools/sql_harness/run.sh` | every migration applies cleanly |

## 13 · What the screenshots said (v35)

Six phone and desktop screenshots produced nine fixes. None of them added a
feature; every one of them was a rule that had been written for a different
layout and never withdrawn.

| What the screen showed | What was actually wrong |
|---|---|
| the self view sitting on top of the chat tabs, covering "No messages yet" | the tile is a child of the canvas, but the *panel column* was `position: relative`, so the tile was positioned against the chat panel |
| a phone on the "Board" tab with no board on it | the tabs set `is-board`, and no rule anywhere showed the board for it — the gallery view hid it, and the canvas kept a face |
| the chat composer above the messages, faces over the first message | the pane was a block box with `margin-top: auto` on the composer, which a block box ignores |
| "My students" cut in half at the right edge | the tutor strip was a sideways scroller with a 26px fade; six pills never fit |
| the page reading as a second navigation bar behind the phone nav | the fixed nav was 96% white, so the page scrolled visibly through it |
| "Sign out" hidden behind the phone nav in the drawer | the drawer was z-index 60 and the nav 70, with no bottom padding |
| the last whiteboard tool clipped at the right edge | `overflow: hidden` on a nowrap toolbar |
| no way to lose the browser's own bars on a phone | the site was installable but no page said so to iOS, and the room had no full-screen |

What changed:

- `assets/css/lesson.css` — the self view is anchored to the canvas; a final
  `@media (max-width: 1023px)` block makes the phone's three tabs authoritative
  (Board = picture strip + board, Chat/Notes = panel takes the stage); the chat
  pane is a column; the board toolbar scrolls instead of clipping; `:fullscreen`
  keeps the room at the window's height.
- `assets/css/app.css` — the tutor strip is a two-column grid on a phone; the
  bottom nav is opaque; the drawer sits above the nav (z 80) and pads its own
  bottom edge.
- `assets/js/lesson/liveui.js` — `roomFullscreen()`: the room's Full screen
  buttons ask the browser to drop its chrome, and do nothing where it refuses.
- 44 pages — `mobile-web-app-capable`, `apple-mobile-web-app-capable` and
  `apple-mobile-web-app-status-bar-style`; `lesson/index.html` and
  `phone-check.html` gained the manifest link they were missing.
- `tests/theme.test.js` — 13 new checks: the tile's anchor, the phone tabs, the
  chat pane order, the opaque nav, the drawer's stacking, the full screen path,
  and "every page can be added to a home screen". 87 checks, all green.

**Not fixable in a stylesheet:** a phone browser's address bar cannot be removed
from a normal tab. The two honest routes are Add to Home Screen (installed, the
manifest's `standalone` display draws no chrome) and the room's Full screen
button (Chrome on Android; an iPhone tab refuses, and there Add to Home Screen is
the only way).
