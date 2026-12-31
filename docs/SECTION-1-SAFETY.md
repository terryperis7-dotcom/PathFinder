# Section 1 — the untrue safety claims

Branch `fix/ui-safety-claims`, one commit on `fix/ui-safety-claims` (on top of `6069512`, phase 1).
Delivered as `/home/user/section-1-safety.patch` (31 KB). Nothing was pushed — this
workspace has no credentials for the repository (apply with `git am`).

No database change, no new file in `supabase/`, no framework, no inline script, no
change to `agora-token`'s `verify_jwt`.

## What the user asked for, and what happened

| ID | What it claimed | Status | Files |
|---|---|---|---|
| **New-1** | The room shares a guardian summary with "the guardian on record" | **Fixed — removed, not replaced** | `lesson/index.html` (734-746), `assets/js/lesson/liveui.js` (88-101) |
| **New-2** | "A lesson cannot be booked for a learner without them" | **Fixed — rewritten to the truth** | `assets/js/lesson/liveui.js` (safety sheet) |
| **All-26** | Guardians are told / can view progress / can end a session | **Fixed** (5 sites) | `index.html`, `assets/js/onboarding.js`, `assets/js/pages/tutor-workspace.js`, `assets/js/shell.js`, `assets/js/pages/tutors.js` |
| **All-30** | "Text room … no audio or video is transmitted or stored" | **Fixed, after confirming no recording exists** | `assets/js/pages/tutors.js`, `student/room.html` (two metas) |
| **All-25** | "no payment is taken inside PathFinder" / "No payment taken" | **Fixed** (4 sites) | `legal/terms.html`, `assets/js/pages/checkout.js`, `assets/js/pages/admin.js`, `assets/js/onboarding.js` |
| **All-24** | Three labels for the same tutor: "samples", "verified tutor", "Waiting on verification" | **Fixed — one function, one label** | `assets/js/core.js` (`tutorStatus`, `tutorStatusChip`, `vBadges`), `assets/js/pages/tutors.js`, `assets/js/pages/checkout.js` |

## The evidence behind each one

**New-1.** `guardian_name` appeared exactly once in the entire repository —
`liveui.js:99`, reading it off the brief. No table, view or edge function ever set
it, so the branch that named a guardian could not fire, and the fallback sentence
("Guardian summary shared with the guardian on record") was the one a learner
actually read. The strip now reads: *Kenya Children Act 2022. · How this room is
protected · Download session summary* — a rule, and two things that exist.

**New-2.** The booking row is held by the account that booked it; there is no
guardian login and no notification. The sheet now says so:

> **Who holds the booking** — The learner who booked it sees the booking, the
> receipt and the notes on their own account, on their own page. A guardian can
> see any of it by being shown the screen — there is no guardian login yet, and
> nothing is sent to one.

**All-26.** Removed:

| Where | Was | Now |
|---|---|---|
| `index.html:202` | "… and guardians can view progress safely" | "… Your data is never sold and there are no ads." |
| `onboarding.js:56` | "A guardian is told which tutor is booked, the weekly time slot…" | "A learner under 18 names a guardian at sign-up. Nothing is sent to that guardian: there is no message and no guardian login yet." |
| `onboarding.js:57` | "A guardian can end a session or ask for a different tutor at any time" | "A guardian who wants a session stopped asks the learner to end it, or reports the tutor — the report reaches a person." |
| `tutor-workspace.js:266` | "every start and completion is notified to the registered guardian" | "Stay inside PathFinder: … every session is logged with its start and end time, and a report reaches a person. No guardian is notified — plan the lesson as if only the two of you are in it." |
| `shell.js:561` | "Guardian awareness — Under-18 learners need a guardian to know about the session" | "Tell a guardian yourself — … PathFinder does not contact one." |
| `tutors.js:141,157` | "Guardian co-access & safety protocol" / "Guardian awareness" | "Safety protocol" / "Tell a guardian — PathFinder sends them nothing." |

Kept, because it is the only "coming soon" and it is true: `index.html:282`
"Guardian co-viewing of progress is coming soon." `profile.js` already said "No
message is ever sent to them from here" and `legal/privacy.html:89` is already
conditional ("may request"), so both were left alone.

**All-30 — the confirmation the brief asked for.** No `MediaRecorder`, no
`getDisplayMedia`, no `captureStream`, no upload of media anywhere under
`assets/js/lesson/`; the room renders Agora streams to canvas and stores nothing.
So "PathFinder does not record it" is safe. New sentence, used in the tutors
"how it works" step and in both `student/room.html` metas:

> The agreed slot opens a video call with chat and a whiteboard. PathFinder does
> not record it.

**All-25.** The live flow charges by M-Pesa **before** the lesson opens.

| Where | Was | Now |
|---|---|---|
| `legal/terms.html:85` | "no payment is taken inside PathFinder" | "Each lesson is paid by M-Pesa before the lesson opens, and the fee is held by PathFinder until the session is complete." |
| `checkout.js:57` chip | "No payment taken" | "Fee by M-Pesa after the tutor confirms" |
| `checkout.js:4` comment | "No payment is taken here and none is held" | "Sending the request takes no money … the fee is paid by M-Pesa once the tutor has confirmed the slot." |
| `admin.js:2285` | "No payments, no ID uploads" | "M-Pesa only, no card details" |
| `onboarding.js:35` | "Sessions are paid through the platform only, **after the session**" | "A session is paid for by M-Pesa **before it opens**, through the platform only." |
| `tutors.js:124` step 2 | "…and nothing is charged." | "…nothing is charged — the fee is paid by M-Pesa once the tutor confirms the slot." |

"Nothing is charged" survives only where it is literally true: the request step
(`checkout.js:60`), which takes no money, in demo mode, and at the reviewer.

**All-24.** One function in `core.js`:

```js
tutorStatus(t) -> { k: "sample" | "pending" | "verified", label, tone, n }
```

- demonstration row → **Sample** (and `vBadges()` returns `""`, so no per-check
  badges on a fiction)
- real row with all four checks → **Verified**
- real row short of four → **Awaiting verification**, with "n of 4 recorded"

The tutor card, the card's action row, the directory count chip and the checkout
line all read it. The duplicate label "Waiting on verification" is gone.

## How it was checked

| Check | Result |
|---|---|
| `npm test` | 242 app / 44 HTML / 36 tables · 60 policies · 36 RLS — all pass |
| `node tools/render_check.js` | **42 pages clean** |
| `node tools/click_check.js` | **31/31 pages, 379 controls** |
| individual suites (test:render OOMs here — see below) | admin 353, roles 185, onboarding 56, auth 34, signals 22, mpesa 100, session 83, lesson **286**, verification **39**, theme 87, communication 41, live 37, sw 33, calendar 96 — all pass |
| browser, headless Chromium | 1366×768, 768×1024, 360×740, 844×390; light and dark via the app's own `[data-theme-btn]` |

`npm run test:render` as a single command still dies of OOM in this sandbox
(`tests/ui.test.js` at 3 GB); the same is true on the baseline, so it was run
suite by suite. `tests/ui.test.js` remains unverified here.

New tests, both asserting the *absence* of a promise rather than its presence:

- `tests/lesson.test.js` — the strip names the law and promises no guardian
  anything; `#guardText` no longer exists; the safety sheet says who holds the
  booking and contains no "is told"/"notified".
- `tests/verification.test.js` — six checks on `tutorStatus()`: sample → Sample,
  sample → no check badges, four checks → Verified, two checks → Awaiting
  verification, `n === 2`, and "Waiting on verification" no longer in `core.js`.

## Screenshots

`/home/user/shots/`

| File | What it shows |
|---|---|
| `tutors-1366-light.png` | one chip per card — "Sample" — and the header reads "8 samples", not "8 verified tutors" |
| `tutors-1366-dark.png`, `tutors-360-dark.png`, `tutors-768-light.png` | same label at the other sizes, dark via the app's control |
| `checkout-1366-light.png` | "Fee by M-Pesa after the tutor confirms" + "nothing is charged here" in the one place it is true |
| `lesson-1366-light-sheet.png`, `lesson-sheet-360-dark.png` | the safety sheet, "Who holds the booking", no guardian promise |
| `index-360-dark.png`, `onboarding-1366-light.png` | the hero paragraph and the onboarding sentence without the guardian claim |

Two things noticed while shooting and **not** touched, because they belong to
later sections: the 844×390 pre-join screen puts a small camera tile with control
buttons on top of its own text (Section 2, Lobby-1/2), and the tutor directory's
demo banner sits above the same "Sample" claim (harmless duplication — one
statement about the directory, one about each row).
