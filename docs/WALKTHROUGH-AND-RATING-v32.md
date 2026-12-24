# PathFinder Kenya — the walkthrough and the rating

**Date:** 19 November 2026 · **Build:** v32 · **What this is:** I signed in as a
learner, as a tutor and as an admin, opened every page in each of their own
navigation, drove the buttons, and wrote down what works, what does not, and
what is still missing. Nothing below is from memory: every claim is a check that
ran, and the screenshots are in `previews/v32/walk/`.

---

## 1. What was actually run

| What | Result |
|---|---|
| Pages opened in a real Chromium, at phone (390×844) and laptop (1440×900), as all three roles | **58 page-openings, 29 pages, 0 errors, 0 sideways scrolls, 0 blank pages** |
| Behaviour a screenshot cannot show (profile save + reload, call shape, light mode, graph drawn, funding photos, role landing) | **12 of 12** |
| Automated checks across 13 suites | **1,663 checks, all passing** |
| Pages rendered clean in jsdom | 40 / 40 |
| Pages whose controls were clicked through | 31 / 31 · 325 controls |
| HTML / SQL static checks | 41 files clean · 36 tables, 61 policies, 36 RLS |
| The shipped SQL, applied to a real Postgres, twice | **all files apply cleanly · 35 behaviour checks** |

Run it yourself:

```
cd pathfinder && python3 -m http.server 8080        # then, in another shell
node tools/walkthrough.js        # the three-role walkthrough + screenshots
node tests/admin.test.js         # and the rest of tests/
```

---

## 2. The three walks

### As a learner (12 pages)
Overview → Career check → My progress → Funding & HELB → Institutions → Find a
tutor → Sessions & calls → Checkout → Messages → My profile → Cluster points →
Onboarding.

What works: the overview answers "where am I" in four small numbers and one
drawn graph; the career check is seven steps and refuses to punish subjects you
do not sit; the tracker only ever lists *your* subjects (8 here, not 12) and
says so in words; funding opens each card with a real photograph, credits it,
and no longer shows the five-band table; sessions show a session per state with
the money sentence that belongs to that state — **"Pay to start"** on a confirmed
call, a quote only on a request, and "sign it complete or ask for a refund" once
it has ended; the profile saves and survives a reload.

### As a tutor (6 pages)
Workspace → Requests → Sessions → Students → Availability → Messages → Profile.

What works: a request can be accepted with a length, rates are editable by the
tutor, the commission is visible, and the suspension sheet now asks *how long*
(5 options), keeps the reason, and queues an email — the card says "queued",
never "sent".

### As an admin (11 pages)
Overview → User control → Requests → Scheduled sessions → Payments → Messaging
→ Safety → Data audit → Institutions → Deployment → Data protection.

What works: any account can be made an admin (and the last admin cannot be
removed); every accounts row has **Message**, which opens WhatsApp, email or an
in-app thread by phone number; the safety queue is where suspensions happen, and
each open report carries its own **Message**; **Refunds and disputes** sits at
the top of Scheduled sessions with the learner's words, the fee, the hours left
of 72, and two buttons — *Tutor taught it* / *Refund the learner*; Payments is
numbers and rows only, as asked.

---

## 3. What changed in this round

| Ask | What was done | Where |
|---|---|---|
| Real images on the HELB and scholarship cards | Eight real photographs (Pexels / ILO / RFI, each credited on the card), assigned so two neighbours never repeat a picture; alt text says it is stock photography, not the fund | `assets/js/pages/funding.js`, `assets/img/funding/` |
| Remove the five-bands table | Gone; the bands are five small cards with their splits | `funding.js` |
| Progress tracker redesign | One page: who you are, your subjects only, best seven, target, per-subject bars against targets, and "what to do this week" | `assets/js/pages/tracker.js` |
| Not every student sits every subject | `mySubjects()` drives every list, average, count and target; KCSE = core + your options, CBC = core + pathway electives. The tracker says "Nobody sits all twelve KCSE subjects" | `stages.js`, `tracker.js`, `quiz.js`, `dashboard.js` |
| Profiles and pictures not saving | `pfSaveProfile()` returns `{ok}` or an honest failure; the key, the fallback and the picture path are fixed; a real-browser edit survives a reload | `core.js`, `profile.js`, `avatar.js` |
| Profile section redesigned | Account, sign-in, safety check, data export; the person you are signed in as is the person on the card | `profile.js` |
| Video call size | The window is 16:9 in the lobby and in the call, and the picture is `object-fit: contain` — **never cropped** | `assets/css/lesson.css` |
| Always light mode | A phone set to dark opens light; dark is one press away, opt-in | `theme.js` (55 checks) |
| 4G and 3G | The pill now reads the phone's own report and says `4G`, `3G`, `2G` or `Online` — with the 3G Lite nudge that drops the encoder to 240p | `assets/js/lesson/ui.js` |
| Colourful, compact cards app-wide | Smaller KPI cards, two-by-two on a phone, names that wrap instead of clipping; five counts on one row in the console | `assets/css/app.css` |
| Career check animations, overview graph, animated pie | Question transitions, a drawn line per subject, a donut that sweeps | `charts.js`, `quiz.js`, `app.css` |
| Career checker genuinely helpful | Scores are explainable — interest, feasibility, coverage — and a subject you do not sit is never counted against you | `recommend.js` |
| Admin sets suspension length + email | Length, reason, end date, email queued (honestly labelled) | `admin.js` |
| Admin reaches users off-site | WhatsApp / email / in-app by phone, from accounts **and** from the safety queue | `admin.js` |
| Payment at session start, sign-complete, refund in 3 days | Full lifecycle, server-side RPCs, 72-hour clock, admin console | `session.js`, `mpesa.js`, `admin.js`, **new** `supabase/migrations/20261119090800_session_refunds.sql` |

Bugs found *by* the walkthrough and fixed in the same pass:

1. the top bar was 59px wider than a phone screen — the whole page scrolled
   sideways to reach a name that was already cut off;
2. the four learner numbers were a row of four at 390px and split "Geography"
   into "Geo / grab / hy";
3. the career-check bar drew eight blocks above the words "Step 1 of 7";
4. the same photograph tinted four ways on the scholarship grid;
5. the inbox had no heading at all (screen readers had nothing to announce);
6. the splash of contradictory copy: a request said "you pay after the session
   runs" while a confirmed call said "pay now";
7. five console counts with a fixed four-column grid left the fifth stranded.

---

## 4. The rating

| Out of 10 | | Why |
|---|---|---|
| **Design** | **8** | Coherent palette, small cards, real content. Loses a point for a few dense screens on a phone and one for the absence of a proper empty-state illustration set. |
| **Engineering** | **8** | 1,663 checks, a real Postgres harness, no page errors, no console noise, idempotent SQL. Loses points because the browser still holds the only copy of some data until sync lands. |
| **Honesty** | **9** | Every claim is labelled: DEMO badges, "not a photograph of the fund", "queued" not "sent", "records the decision, the reversal follows", masked phones. |
| **Student experience** | **8** | The four numbers, the graph, the tracker and the career check now answer real questions. |
| **Tutor experience** | **7** | Editable rates, a workspace, a call that opens in the browser — but the tutor has fewer reasons to come back between lessons. |
| **Admin experience** | **8** | One console, real actions, refunds and suspensions with a clock on them. |
| **Payments** | **6** | The lifecycle is complete and the RPCs now exist — **but nothing has been deployed and no money has ever moved in this build.** |
| **Video calling** | **3** | The room is built and the shape is right; it has never carried a real call. |
| **Overall** | **7.5 / 10** | A serious product with one honest hole in the middle of it: the live call. |

---

## 5. What is still left, in the order I would do it

1. **The video call — the answer is NO, it does not work yet.** The room, the
   clock, the tiles, the settings and the 16:9 shape are all in place, but a
   call needs four things that are not in this repository: the migrations
   pushed to your Supabase project, the Agora app ID and its app certificate
   set as secrets, `agora-token` (and `mpesa-stk`, `mpesa-status`,
   `mpesa-config`) deployed, and the site served over https. Until then it
   cannot be called working, and I will not pretend otherwise.
2. **Run the new SQL** — `20261119090800_session_refunds.sql`, alone, after
   `090700_admin_roles.sql`. It adds `Refund requested` / `Refunded`, the 72-hour
   clock, `pf_request_refund()` and `pf_resolve_refund()`, and it is safe to
   paste twice. Without it the refund buttons record an intent the database
   cannot yet store.
3. **STK push** — the panel and the function call are wired; the push itself
   has never been seen to arrive on a phone. One live test with KES 1 settles it.
4. **Deploy** — `vercel --prod`, the five Supabase functions, the four secrets.
5. **Notifications** — the suspension email, refund decisions and the
   "session finished" note all go through `notify`. Deploying it turns "queued"
   into "sent".
6. **Two smaller things I would not ship without:** a receipt/report the
   learner can download after a refund, and a rerun of the walkthrough against
   the deployed build with two real accounts.

---

## 6. Where to look

- Screenshots: `previews/v32/walk/` — `{role}-{phone|laptop}-{page}.png`, 58 files.
- The walkthrough itself: `tools/walkthrough.js` (re-runnable, fails loudly).
- The refund migration: `supabase/migrations/20261119090800_session_refunds.sql`.
- Run order for SQL: `schema.sql` → `seed.sql` → `090000` → `090100` → `090200`
  → **`090250` alone** → `090300` → `090400` → `090500` → `090700` →
  **`090800` (refunds)** → `verify.sql`.
