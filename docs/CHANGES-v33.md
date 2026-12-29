# What changed in this round (v33)

Written for whoever picks this up next, in the order the work was done. Every
item below has a test behind it or a probe on record; nothing here says "done"
because it looked finished.

## Fixed

**Edit profile is not a dead button any more.** The button worked. The card it
lives in re-rendered itself on click, which detached the node under the pointer,
after which the document-level outside-click handler matched nothing and closed
the popover. `assets/js/profcard.js` now ignores a click whose target has left the
document and stops the card's own clicks from bubbling.

**A tutor's photo now shows up.** `tutorAvatar()` drew initials and a gradient for
every tutor, every time — including the tutor's own card. The picture was being
saved correctly and never read. It is read now.

**Availability.** Publishing a window on `tutor/schedule.html` writes
`S.tutorSlots[<tutor>]`, persists to `pf-state-v1`, repaints the cell as open, and
survives a reload. The earlier probe that said otherwise was resetting state on
every navigation. What was genuinely missing is the other half: checkout and the
request sheet read a fixed list on the tutor record, so a published window could
never be booked. `pfTutorSlots(t)` is now the one function both sides read.

**The funding page's trailing "What this page cannot do" block is gone.**

## Changed

**Funding covers are drawn, not photographed.** The stock photographs were the
wrong picture on every card, and a fund's real logo is not ours to use. Each cover
is now an SVG drawn in the fund's own tone: initials on a chip, a motif for what
the money buys (a book for a loan, a cap for a scholarship, a gear for TVET), and
the line "Drawn mark, not the fund's logo". Nothing to credit because nothing is
borrowed.

**The donut was rebuilt.** Round caps made small slices look like beads and closed
the gaps; a 100% ring looked like a mistake. Butt caps, a measured gap, a legend
with counts *and* percentages, and the animation finally matches the arc it grows.

**Exports are PDFs.** `assets/js/pdf.js` builds a self-contained print document and
hands it to the browser's print engine, which writes the PDF. No library, no
bundle, and the reader's own fonts and paper size. Layout follows the content:
figures first for a summary, a ruled table with a repeating header for a ledger,
label/value rows for one record, prose for a report, a signature block for
anything somebody signs. The admin console's eight exports, the learner's academic
record and subject-access export, and the tutor's session ledger all use it.

**The admin overview was rebuilt** so it answers the three questions it is opened
for: what needs a decision (refunds, requests, reports, applications, documents,
in that order), where the money is (collected, owed, commission, rate), and the
settings that change everything (commission input with a save, the rate range,
suspension lengths, the refund window). The action trail moved back onto it.

**Commission is editable in two places** — the overview's Platform rules panel and
the Payments tab — both through `pfSetCommission()`, which clamps to the allowed
range and tells tutors the new figure.

**A tutor can set the fee for one session.** Published hourly rate stays the
default; the Fee button on the session row opens a sheet with a live preview of
what the learner pays, what PathFinder keeps, and what the tutor receives. It is
clamped to KES 100–20,000, stored on the booking as `sessionFee`, and read by
`pfSessFee()` ahead of the clock arithmetic. Demos and real builds behave the same
way.

**Cluster points page: content and colour.** Each of the fourteen clusters now
carries a card that says what you would actually study, where graduates end up,
and the thing that surprises people — plus a coloured strength band and its score.
The required-subject honesty line stays.

**Subject picker, alt email, phone, stage.** The learner's subject set is chosen
(`pfSubjectCardHTML`), the stage is taken from sign-up (`doSignUp` now stores it),
the quiz no longer asks for it again, and the profile editor owns both afterwards.

**Demo M-Pesa can be tested without a session.** the payment function accepts
`{ test: true }` and sends a fixed KES 1 prompt, recording it as a payment with no
booking — it can never mark a session paid. In demo mode the whole round trip is
simulated and labelled "simulated". The panel for it sits on the checkout page.

## Verified in this round

```
admin 308 · app 173 · auth 34 · communication 41 · lesson 210 · mpesa 56
onboarding 56 · roles 88 · session 70 · signals 22 · theme 55 · ui 522
verification 33
render_check 40/40 · click_check 31/31 pages, 353 controls
check_html 41 files · check_sql 36 tables / 61 policies / 36 RLS
sql_harness: every file applies cleanly, 35 behaviour checks
```

## Still open, stated plainly

- **Video calling does not work end to end.** The room, the layout and the
  device checks are there; without `agora-token` deployed and an App ID in the
  environment there is no call to join. The verdict from the walkthrough stands.
- **Real accounts see an empty tutor directory**, by design until real tutors
  join. There is a labelled switch to preview the samples.
- **Payouts are recorded, not sent.** No B2C integration exists.
- The availability grid still lives on one page only; the tutor overview counts
  open windows but does not draw the grid.
