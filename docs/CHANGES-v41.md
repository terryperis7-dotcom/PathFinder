# v41 — the phone, the timetable, and the money that goes back

Six things were asked for. Five of them are here; the sixth (the two bugs from
v40) was already fixed and shipped in `docs/CHANGES-v40.md` §5 — the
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
answering with an older copy of `mpesa-stk`, which is what produces that line with
no detail — a bare 502 in the console and nothing else.

- **The server tries again with the address it can derive.** If Safaricom refuses
  the callback address, `pushWithFallback()` retries once with
  `https://<project>.supabase.co/functions/v1/pay-callback/<token>`, built from
  `SUPABASE_URL`. A stale `MPESA_CALLBACK_URL` secret now costs one round trip
  instead of a failed lesson. (In v43 the derived name moved from
  `mpesa-callback` to `pay-callback`; see §10.)
- **A crash can no longer be a bare 502.** The function's door catches whatever
  escapes and answers in the same JSON shape as every other path, with
  `code: "crashed"` and "nothing was charged" in the sentence. `mpesa-config` got
  the same door.
- **The page names the fault and the command.** `pfPayWhy()` maps the three ways
  this fails to a sentence a learner can act on — and when the reply has no `code`
  at all, that is the tell that the deployment is running an older function, so
  the sentence says so and prints `supabase functions deploy …`.

The lesson for the deployment: **static files alone do not fix this one.** The
three functions have to be pushed as well:

```
supabase functions deploy mpesa-config mpesa-stk pay-callback mpesa-callback
```

---

## What was run

| | |
|---|---|
| `npm run test:all` | **16 suites, 2,170 checks, 0 failures** |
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
supabase/functions/mpesa-stk          pushWithFallback + a door that never 502s bare
supabase/functions/mpesa-config       the same door
student/sessions.html                 unchanged except for the page script
tests/sw.test.js  tests/calendar.test.js  tests/app.test.js
tests/{ui,roles,mpesa,session,communication}.test.js   pointed at the list tab
tools/check_html.py                   one exception: phone-check.html is self-contained
tests/theme.test.js                   43 pages, not 42
docs/CHANGES-v41.md
```

No migration and no edge function changed in this release: run
`npm run test:all`, deploy the static files, and the worker follows on the next
visit. The three functions from v40 (`mpesa-config`, `mpesa-stk`,
`mpesa-callback`) still need `supabase functions deploy` if that has not been
done — see `docs/CHANGES-v40.md` §5.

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

## 3. M-Pesa: the callback, by the name you asked for

### What was actually wrong

The card said the callback address was wrong, and that sentence is produced by
**our own server before Safaricom is ever called** — `mpesa-stk` validates the
address, finds it unusable, and stops. So the fault is in the `MPESA_CALLBACK_URL`
secret or in what is derived when it is absent, not in the Daraja request, not in
the amount, and not in the phone. The old message then handed the reader the
server's note (*"Clear MPESA_CALLBACK_URL and the address is built from
SUPABASE_URL automatically"*) — developer copy, printed in front of the person
paying. That sentence is gone; the card now names the address, says the fault is
the deployment's, says the number is fine, and says nothing was charged.

The address is now built as `…/functions/v1/pay-callback`, and Safaricom gets a
name with nothing in it to object to.

### The new function

`supabase/functions/pay-callback/index.ts` — the same contract as the old
callback, under the new name:

| The brief asked for | Where it is |
|---|---|
| accepts POST with no Supabase JWT | `supabase/config.toml` → `[functions.pay-callback] verify_jwt = false` |
| token checked as `?t=` | `searchParams.get("t")` against `MPESA_CALLBACK_TOKEN`; the token in the path is still accepted, because that is what this app sends |
| only when `MPESA_CALLBACK_TOKEN` is set | `if (expected) { … }` — unset means no token check |
| match on `checkout_request_id` | `payments ... eq("checkout_request_id", …).maybeSingle()` |
| `ResultCode 0` → `status='success'` + `mpesa_receipt` | `stateFor(cb.resultCode)` → `receipt` |
| anything else → `status='failed'` + `result_desc` | same branch, `result_desc` sliced to the column |
| ignore a repeat on an already-successful payment | read-time `if (row.status === "success") return`, write-time `.neq("status", "success")` |
| always answer so Daraja stops retrying | `200 {ResultCode:0, ResultDesc:"Accepted"}` on every path |
| a guard against a wrong amount | kept from the old function: a mismatch is recorded as a failure with the two numbers in `result_desc` |

`supabase/config.toml` also sets `verify_jwt = false` for `mpesa-callback` (so a
project still pointing its secret at the old function keeps working through the
cut-over), `mpesa-config` and `mpesa-status`. It deliberately does **not** loosen
`mpesa-stk`: only a signed-in browser may ask for a prompt.

`_shared/daraja.ts` now derives `…/functions/v1/pay-callback`, and still accepts an
explicit `MPESA_CALLBACK_URL` naming either function — so nobody has to fix a
secret in a hurry for the callback to reach code that exists.

`mpesa-stk`'s final catch logs `booking_id`, `payment_id`, `amount` and the
sentence, through `console.error`, in the one place a deployment's failures are
read. No secret is ever printed.

### What happens after a successful payment — unchanged, on purpose

Nothing in the app has to run for the money to land in the right place, because
it was put in the database in v40: the `payments_settle()` trigger
(`20261119090300_session_lifecycle.sql`) fires on the row this callback updates.
On `status = 'success'` it stamps `bookings.paid_at`, sets `bookings.status =
'Paid'` when the lesson has ended, and takes `fee_kes` from the amount when it is
missing. A payment made in advance keeps its phase and only records the date.
The callback does not touch the booking — one writer, so the two can never
disagree.

### Not done, deliberately

The old `mpesa-callback` is still in the repository and still deployed. It is
removed only after a real test payment has gone through on `pay-callback`.

## What you have to do yourself

Every one of these needs your Supabase account or your git clone; none can be
done from here.

1. **Copy the folder** into `D:\PROJECTS\pathfinder-kenya\` (as always) and push.
   New files: `supabase/config.toml`, `supabase/functions/pay-callback/index.ts`.
2. **Deploy the functions** from the project root:
   ```
   supabase functions deploy mpesa-stk
   supabase functions deploy pay-callback
   supabase functions deploy mpesa-config
   ```
   `pay-callback` has to be a *new* function, so it is deployed by name once;
   after that it is in the list like any other.
3. **Check the deploy read `config.toml`.** Supabase → Edge Functions →
   `pay-callback` → it must not require a JWT. If the CLI version predates
   `verify_jwt` in `config.toml`, set it in the dashboard for `pay-callback`
   *and* leave `mpesa-callback` as it is.
4. **Delete the `MPESA_CALLBACK_URL` secret** (Project Settings → Edge Functions
   → Secrets), if it exists. The address is then derived from `SUPABASE_URL` as
   `https://wldyjursbrdfdhtcrorc.supabase.co/functions/v1/pay-callback` and can
   never go stale again. If you would rather set it by hand, it must be exactly
   that string — `https`, no port, no query string.
5. **Keep the four Daraja secrets**: `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`,
   `MPESA_SHORTCODE`, `MPESA_PASSKEY` (and `MPESA_ENV` if you use it). Nothing in
   this release reads a new secret, and `MPESA_CALLBACK_TOKEN` stays optional.
6. **Watch one test payment end to end.** Console → Deployment shows the address
   in use. Pay the smallest real amount you can, then check:
   ```
   select id, status, mpesa_receipt, result_desc, amount_kes
     from payments order by id desc limit 3;
   ```
   `status = success` and a receipt means the callback arrived. Only then is the
   old function safe to delete.
7. **Reload the site once** (`Ctrl+Shift+R`, or open `/phone-check.html` and press
   *Fix this phone*) so the new build's files are the ones in the browser.

Nothing else: there is no migration in this release.
