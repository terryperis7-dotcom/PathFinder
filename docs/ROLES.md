# What each role can do

Three roles, three workspaces, one codebase. Every row below is implemented,
reachable from the UI, covered by `npm test` (unit + static), `npm run test:roles`
(behaviour) or `npm run test:clicks` (nothing throws), and — where it writes —
stored in `localStorage` in demo mode and in the matching Supabase table when a
project is connected.

Legend: **✓** works in demo mode today · **‑** works when `supabase-config.js`
holds a project (the UI states this) · **✗** deliberately not built, with the
reason.

---

## Learner (`student/…`)

| Capability                                                                                                            | Where                         | Persists to                       |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------- | --------------------------------- |
| Enter grades, county, budget                                                                                          | Onboarding                    | `grades`, `profiles`              |
| Six-question career check → ranked pathways                                                                           | Career check                  | `quiz_answers`, `pathway_matches` |
| Cluster points for all 14 groups, biggest single lift                                                                 | Cluster points                | — (derived)                       |
| Search, filter, star and compare institutions                                                                         | Institutions                  | `shortlists`                      |
| Funding bands, 12 scholarships, deadline rail                                                                         | Funding                       | —                                 |
| Set a target grade per subject, log mock scores, CSV export                                                           | My progress                   | `targets`, `assessments`          |
| **Progress-over-time graph** drawn from logged scores                                                                 | Overview                      | — (derived)                       |
| Request a session, **change the slot** on an open request                                                             | Find a tutor                  | `bookings`                        |
| Moderated chat (numbers, handles, abuse blocked)                                                                      | Find a tutor → Chat           | `messages`, `safety_log`          |
| **Review a completed session** (stars + comment)                                                                      | Find a tutor → Sessions       | `reviews`                         |
| Report a tutor — goes straight to the safety queue                                                                    | Find a tutor → Report         | `reports`                         |
| **Your inbox** — every tutor conversation + PathFinder team threads, unread counts, reply to the team                 | Messages                      | `messages`, `threads`             |
| **Scheduled sessions** — confirmed and requested sessions as cards, jump to chat or report                            | Scheduled sessions            | — (derived from `bookings`)       |
| Report from the inbox row or the session card                                                                         | Messages · Scheduled sessions | `reports`                         |
| **Complain about the PathFinder team** from a team thread                                                             | Messages                      | `reports` (kind `team`)           |
| Read a thread even when your account is restricted                                                                    | Messages                      | `restricted`                      |
| **Safety check before first use** — date of birth, county, school, guardian (if under 18), the documents, a signature | Safety check                  | `onboarding`                      |
| **A picture of your own** — initials, icon, upload or the camera, kept per account                                    | My profile                    | `profiles`                        |
| Notification bell: decisions, blocked messages, reviews                                                               | Every page                    | `notifications`                   |
| Export everything, delete the account                                                                                 | My profile · Account sheet    | — (local wipe)                    |

## Tutor (`tutor/…`)

| Capability                                                                                                                     | Where                             | Persists to                        |
| ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------- | ---------------------------------- |
| Accept / decline a request (messages the learner)                                                                              | Overview · Requests               | `bookings`, `messages`             |
| See every learner and their next session                                                                                       | My students                       | `bookings`                         |
| Open / close the 35 weekly slots learners can request                                                                          | Availability                      | `availability`                     |
| **Take the session call** — the clock starts on the first join, nowhere else                                                   | The call (`lesson/?b=`)           | `bookings.started_at`              |
| **Earnings ledger**: value at the published rate, the minutes the call used, last 7 days, CSV — and one door into each session | Session log                       | `bookings`, `session_log`          |
| **Submit verification evidence** for a missing check                                                                           | Verification                      | `verify_submissions`               |
| Read the four-check state learners see                                                                                         | Verification                      | `verify_checks`                    |
| Rate estimator (rate × hours × 4)                                                                                              | Overview                          | `S.tutorRate`                      |
| **Your inbox** — each learner who booked you + PathFinder team threads                                                         | Messages                          | `messages`, `threads`              |
| **Report a learner** — from the request card, student list or inbox                                                            | Overview · My students · Messages | `reports`                          |
| Read a thread while restricted; the composer explains why it refuses                                                           | Messages                          | `restricted`                       |
| **Tutor safety check** — identity, phone, the four papers (skippable), conduct document, signature                             | Safety check                      | `onboarding`, `verify_submissions` |
| Camera or file avatar, separate from every other account                                                                       | Verification · My profile         | `profiles`                         |
| Bell: new requests, slot changes, reviews, suspensions                                                                         | Every page                        | `notifications`                    |

## Admin (`admin/…`, ten tabs)

| Capability                                                              | Where                     | Persists to                           |
| ----------------------------------------------------------------------- | ------------------------- | ------------------------------------- |
| Overview KPIs + **what needs attention** + **action trail**             | Overview                  | `admin_actions`                       |
| Approve / decline / hold / reopen a learning request                    | Requests                  | `bookings`                            |
| Masked contact, reveal per row (logged)                                 | Requests                  | `admin_actions`                       |
| Search + status filters (survive navigation)                            | Requests · Users · Safety | `S.adQ` / `S.adFilter`                |
| **Delete** an account (a dialog that says it cannot be undone, a reason, `pf_ban_user`), CSV export | Users & roles | `events.account_deleted`, `auth.users` |
| **Grant or remove admin access** — and nothing else: no Make tutor, no Remove tutor. Only the **owner account** may do this (`pf_set_role` refuses anybody else) | Users & roles | `profiles.role`, `events.role_change` |
| **Record / revoke a verification check** — written through `pf_record_check()`, so the directory agrees | Users & roles → Verify | `tutor_profiles.check_*`, `events.check_recorded` |
| Record / revoke each verification check, with submitted evidence inline | Users & roles → Verify    | `verify_checks`                       |
| Approve / reject a tutor application with a stored decision             | Users & roles             | `tutor_applications`                  |
| **Resolve a report with a written outcome** the learner receives        | Safety                    | `reports.resolution`, `notifications` |
| Suspend / reinstate a tutor, dismiss / reopen a report                  | Safety                    | `suspensions`, `reports`              |
| Blocked-message log                                                     | Safety                    | `safety_log`                          |
| Reference-data audit (86 listings, 12 scholarships, 14 clusters) + CSV  | Data audit                | — (derived)                           |
| Live build checks, path to hosted auth                                  | Deployment                | —                                     |
| Kenya DPA 2019 posture, data inventory, launch gaps                     | Data protection           | —                                     |
| Announcement to everyone / students / tutors / admins                   | Bell → Announce           | `notifications`                       |
| Action trail export                                                     | Overview                  | —                                     |

---

## The session lifecycle, and who moves it

A session is one row in `bookings`, and its `status` **is** its phase. Nothing
compares a status string anywhere else: the browser reads `pfPhase(booking)`, the
database validates every change with `pf_transition_ok` / `bookings_lifecycle`, and
the edge functions ask `canTransition()`.

```
Requested ──tutor──▶ Confirmed ──either──▶ Running ──either──▶ Ended ──payment──▶ Paid ──tutor──▶ Completed
    │                    │                     │
    ├─learner─▶ Cancelled ├─either─▶ Cancelled  ├─either─▶ Cancelled
    └─tutor──▶ Declined   └─either─▶ Ended (the session happened, billed at the agreed length)
```

| Move                            | Who                  | What it means                                         |
| ------------------------------- | -------------------- | ----------------------------------------------------- |
| `Requested → Confirmed`         | tutor                | accepted, and the length is agreed                    |
| `Requested → Declined`          | tutor                | declined, nothing is charged                          |
| `Requested → Cancelled`         | learner              | withdrawn before the tutor answered                   |
| `Confirmed → Running`           | either               | the clock starts, on both screens                     |
| `Confirmed → Ended`             | either               | finished without a clock: billed at the agreed length |
| `Running → Ended`               | either               | the clock stops; the fee follows the minutes used     |
| `Ended → Paid`                  | the payments trigger | a success settles the session, once                   |
| `Ended/Paid → Completed`        | tutor                | the lesson is closed and reviewable                   |
| `Confirmed/Running → Cancelled` | either               | nothing is charged                                    |

Every change writes a row to `session_events` (who, from, to, fee) and a
notification for the other person. A request the admin console puts "in review" is
still `Requested` — review is a flag, not a phase.

## Deliberately not built (and why)

| Not built                         | Why                                                                                                                                                                                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Payments, payouts, commissions    | A learner pays an ended session by M-Pesa (Daraja), or in the demo simulator where Daraja is not configured. The money reaches one paybill: tutors are not paid out by the app, nothing is held in escrow, and PathFinder takes no commission. Refunds are a manual M-Pesa reversal. |
| Email or SMS notifications        | A static build has no mail server. The composer says delivery is device-local. Connecting an edge function + provider is documented in `supabase/README.md`.                                                                                                                         |
| File uploads for certificates     | Evidence is a **reference** the reviewer checks; uploading ID documents without a storage bucket, retention policy and consent flow would be worse than not collecting them.                                                                                                         |
| Impersonation / "view as learner" | An admin must never read learner marks; the console head says so and no route exists.                                                                                                                                                                                                |
| Automatic bans                    | Suspension is a decision a named admin records, and it is logged.                                                                                                                                                                                                                    |
| A tutor in the directory without checks | The learner directory lists **verified** tutors only: all four checks recorded by an admin. A tutor who has signed up waits in the console's Verification tab; `v_tutor_listing` says why they are not listed yet. |
| Changing a tutor or learner role  | A tutor account exists because its owner signed up to teach (`tutor/signup.html`), and a learner account because its owner signed up to learn. Neither is a switch: the console grants and removes **admin** access only, and `pf_set_role()` refuses anything else. A suspended tutor is not demoted — their listing is suspended. |
| Bulk role changes                 | A one-tap bulk promote is how a pilot leaks admin rights.                                                                                                                                                                                                                            |

## Where the capabilities live in code

| Concern                                        | File                                              |
| ---------------------------------------------- | ------------------------------------------------- |
| Learner directory, chat, reviews, slot changes | `assets/js/pages/tutors.js` + `assets/js/chat.js` |
| Tutor workspace, ledger, evidence              | `assets/js/pages/tutor-workspace.js`              |
| Console, filters, trail, decisions             | `assets/js/pages/admin.js`                        |
| Bell, inbox, announcements                     | `assets/js/notify.js`                             |
| Charts                                         | `assets/js/charts.js`                             |
| Shared state, downloads, helpers               | `assets/js/core.js`                               |
| Schema, policies, triggers, seed               | `supabase/`                                       |
