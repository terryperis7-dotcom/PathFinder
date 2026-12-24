# What changed in this round (v34)

Written for whoever picks this up next, in the order the work was done. Every
item below has a test, a probe or a saved screenshot behind it.

## The room has one layout now

The live room was three layouts wearing one name. In the gallery view the stage
was a centred column; in split view the canvas kept the column it was born in and
the board floated; in board view the board was measured at 57px tall, which is
why it looked blank. The chat/notes/people panel was a fixed-width child of a
flex row, so in side-by-side it landed in the middle of the screen with a stubby
height.

- `assets/css/lesson.css` — new **v34** block at the end of the file (wins by
  source order). `.lsn-canvas` is a one-column grid that fills the stage;
  `.lsn-rail`/`.lsn-panel` are a full-height right column of the shell rather
  than a sibling of the video; `.lsn-board-wrap`/`.lsn-board` flex to fill their
  cell and `canvas { width:100%; height:100% }`.
  - gallery: one centred 16:9 tile
  - split: `minmax(0,1.15fr) minmax(0,1fr)`, two full-height cells
  - board: the board takes the whole stage, `#mainVideoBox` is an absolutely
    positioned tile in the bottom-right (`clamp(160px, 22vw, 260px)`, 16:10), the
    session clock moves to the top-left
  - under 1024px the panel becomes a 62vh bottom sheet instead of a column
- `assets/js/lesson/liveui.js` — the view switch and the rail toggle were only
  flipping classes. The board canvas is sized from `getBoundingClientRect()` at
  init, so it kept the size of the view it was born in. Both handlers now call
  `boardResize()` and `boardRepaint()` 60ms after the flip.
- Room toasts were landing on the video tile. A room toast now sits bottom-left
  above the controls, the one strip nothing else owns (the person tile owns the
  bottom-right, the toolbar the top, the legal notice the very bottom).

Measured, 1568×900, panel open: stage `[194,62,1180,702]`, panel
`[1012,74,348,690]`, gallery tile `[208,196,792,446]`, split video
`[208,74,417,690]` + board `[637,74,363,690]`, board view board `[208,74,792,690]`
with the call tile at `[720,582,260,163]`.

## Text you can read at night

The complaint was a toast with pale mint text on a near-white plate. The cause
was one token doing two jobs: `--pine3` is deep green in daylight and near-white
at night, and it was being used as a background under white text.

- `assets/css/theme.css` — new `--inverse-bg` / `--inverse-ink` /
  `--inverse-muted` / `--inverse-line` tokens, applied to `.toast`,
  `.toast.warn`, `.compare-bar` and `.chip.demo`.
- `tools/dev/dark_contrast.js` — a walker that opens any page in dark mode,
  composites every alpha layer it can resolve and reports text under 3:1. It
  also reports large solid plates that are still nearly white, which is how the
  rest of this list was found.

Plates that were literals in a light theme, fixed in the dark one:

| Where | What was wrong |
| --- | --- |
| `.doc-card.on` (document locker) | `#f7fdfa` paper with near-white ink — a signed document read as an empty one |
| `.ac-head` (admin console banner) | cream-to-white gradient with a light heading |
| `.ac-today` (admin "signed in as" strip) | `background:#fff` |
| `.ac-money > div` (the four money tiles) | `--sunk`, a token with no night value, so `#ecebe4` |
| `.avail-day` (week grid headers) | lilac-white pill, near-white text: seven anonymous columns |
| `.cp-study` / `.cp-lead` / `.cp-watch` | `#3f4c46` body ink, `#6b5a2a` notices, on a now-dark card |
| `.cp-card.sf-*` washes | pale pastel washes; now each hue at low opacity |
| `.pf-sub-why(.good)` | pastel notice with a token ink |
| `.stage-note` | `#0b4b38` ink over a wash that turns to ink |
| `.vbadge` `.vbadge.pending` | `#1e6b2e` on a dark-green wash |
| `.chip.role-admin` | light ink on solid green |
| `.fund-mark` | the fund's initials used `--pine3` on a **white** plate — invisible at night |

**Dark-mode sweep:** all 31 measured pages pass at ≥3:1 and report no light
plate. Run it yourself:
`ROLE=admin node tools/dev/dark_contrast.js admin/dashboard.html`.

## Edit profile is a page

"Edit profile" in the top-bar card now leaves the card and opens the record:

- learner → `student/profile.html` (name, phone, alternative email, county,
  stage, school, subjects with a save button)
- tutor → **`tutor/details.html`**, new page: how learners see you, full name,
  phone for calls and WhatsApp, alternative email, teaching area, rate per hour
  with the commission split spelled out, short bio, and **the subjects they
  teach** as a chip list with a live count and one save button that writes the
  profile, the rate table and the directory row
- admin → the inline sheet stays; an administrator has no page of its own

`assets/js/profcard.js` records the chosen target in `window.PF_LAST_NAV` before
navigating, so the door is testable. `tutor/details.html` is in `sw.js`, in the
sidebar under TRUST, and in `shell.js` routes as `tutor-details`.

## The funding cards have photographs now

The drawn covers were honest but said nothing about what the money is for.

- eight photographs in `assets/img/funding/`, chosen for the thing the card is
  about: a graduation gate, a graduate, a campus, a classroom, a library, a study
  pair, a bench, a workshop
- **the fund's logo is still never copied** — the mark on every card remains the
  drawn emblem plus the fund's initials, over the picture
- every photo carries its credit **on the cover** in its own plate
  (`Photo: JEIMEDIA / Pexels · not the fund`) and an alt that says in words that
  it is a stock photograph, not the fund, and not connected to it
- the Meru University picture is framed to keep the gate sign in shot, because
  that sign is the only honest proof of which campus a photograph shows

Sources are all Pexels (free licence), files local, no request to any fund's
server.

## Tests

Suites: app 173, admin 308, ui 541, roles 88, onboarding 56, auth 34, signals 22,
M-Pesa 56, session 70, lesson 215, verification 33, theme 55, communication 41 —
all green. `render_check` 41/41 pages clean, `click_check` 31/31 pages with 353
controls exercised, `check_html` clean, `check_sql` clean (36 tables, 61
policies), SQL harness applies every file cleanly.

New checks in `tests/ui.test.js`: Edit profile goes to the learner's own page and
the popover closes behind it; a tutor's Edit profile goes to My details; the
details page carries every field, offers the subject list, and a subject picked
there lands on the tutor's record. The funding checks were rewritten for the new
rule: a photo on every cover, from this repo, credited on its face, with an alt
saying it is not the fund, and the mark beside it still drawn.


## The room fills the window (v34b)

The layout above was correct inside its column and wrong at the edges: the stage
was a 1180px column centred in the window with 183px of empty black either side,
the canvas inside it capped at 1120px, the dock floating in 14px gutters, and the
legal notice carrying a 12px bottom margin — so on every screen the last strip
was dead space, and at 643px tall the notice ate a quarter of the stage.

- stage and canvas: `margin: 0`, `padding: 0`, `max-width: none`, `gap: 0`
- the picture cell fills its half of the split and the whole stage in gallery;
  `object-fit: contain`, so the window runs edge to edge and the camera keeps its
  own proportions inside it — nothing cropped, nothing stretched
- the panel is a column of the window with a hairline on its left edge, not a
  floating card; the dock sits on the bottom edge; the notice is flush
- split view keeps one hairline between the halves and nothing else
- under 1024px: the same edge-to-edge rule, and the toast gained a width cap so
  it wraps instead of running off the right of a phone screen
- under 720px tall: the notice is dropped rather than pushing the dock off the
  screen

Measured after: 1366×768 stage `[0,62,1366,584]`, picture `[0,62,1018,584]`,
panel `[1019,62,347,584]`, dock `[0,646,1366,73]` — no slack at any edge.
390×844: picture `[0,62,390,611]`, tab bar, dock `[0,718,390,67]`, notice to the
bottom of the window.

`tests/lesson.test.js` gained five checks for this (the last word on the stage,
the canvas, the notice, and `object-fit: contain`), because jsdom has no layout
and the stylesheet is the only thing that can be asserted there. 215 lesson
checks now.

## Images, all of them

- **Funding:** eight local photographs, credited on the card and in
  `assets/img/funding/CREDITS.md`, which also records the rule that the Meru
  photograph is framed to keep the campus sign in shot — a building we cannot
  name is a building we do not show.
- **Campuses:** the photographs already in `assets/img/inst/` keep their
  Wikimedia credits in `assets/img/inst/CREDITS.md`; a listing with no photo of
  its own campus still draws an illustration and says so.
- **Orphans removed:** eight unused photographs (the old stock funding set) were
  deleted rather than shipped, so nothing in the archive is a picture of
  something we cannot describe.
- `manifest.json` background colour corrected from `#faf7ff` to the real paper
  `#f6f5f1`.
- `tools/dev/img_audit.js` walks every `src=`, `url()` and JS image literal, and
  reports anything missing or unreferenced. It is how the orphan list above was
  produced; run it after touching imagery.

## Still open

Video calling does not work end to end without a deployed `agora-token`
function and a real App ID. Nothing in this round changed that.
