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

---

## What was run

| | |
|---|---|
| `npm run test:all` | **16 suites, 2,096 checks, 0 failures** |
| `deno test supabase/functions/` | 52 passed |
| `./tools/sql_harness/run.sh` | every migration applies cleanly |

New in this release: `tests/sw.test.js` (26) and `tests/calendar.test.js` (90).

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
sw.js                                 the network-first worker
assets/js/shell.js                    one reload when a new worker takes over
assets/js/pages/sessions.js           the calendar, the sheet, the cancel step
assets/js/session.js                  pfSessTone, pfSessWhen, pfCancelBooking, refunds
assets/js/core.js                     pfRefundFee / pfSetRefundFee / pfRefundOf
assets/js/inbox.js                    renderMySessions hands learners to the calendar
assets/js/pages/admin.js              To refund learners, the fee, Record the refund
assets/css/app.css                    .cal-* and .sess-sheet
student/sessions.html                 unchanged except for the page script
tests/sw.test.js  tests/calendar.test.js
tests/{ui,roles,mpesa,session,communication}.test.js   pointed at the list tab
tools/check_html.py                   (unchanged contract: no new shared module)
docs/CHANGES-v41.md
```

No migration and no edge function changed in this release: run
`npm run test:all`, deploy the static files, and the worker follows on the next
visit. The three functions from v40 (`mpesa-config`, `mpesa-stk`,
`mpesa-callback`) still need `supabase functions deploy` if that has not been
done — see `docs/CHANGES-v40.md` §5.
