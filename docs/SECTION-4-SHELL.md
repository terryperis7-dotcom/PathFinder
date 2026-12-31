# Section 4 — the responsive shell and the public header

Branch `fix/ui-safety-claims`. One commit on top of `1e130da` (sections 2–3).
No database change, no new file in `supabase/`, no framework, no inline script.

## What was wrong, measured before anything changed

Headless Chromium, 360×740 and 1280×900, every public page:

| Where | Was | Now |
|---|---|---|
| `.pnav-in` at 360 px | `padding: 10px 0` — the page's 16 px gutters, gone | `padding: 10px 16px` |
| `.brand` at 360 px | x=0, width 229 (legal pages) | x=16, width 134 |
| `.pnav-right` at 360 px | x=239, right=**383** — clipped 23 px past a 360 phone | right=344 (360 − 16) |
| Sign in, 360 px | cut off at the screen edge | fully inside the gutter |
| `.pnav-right` below 900 px | left margin 0 — it sat beside the brand | `margin-left: auto`, on the right edge |
| Signed-in bar, 360 px | search squeezed to 83 px shell / **29 px input** | search off below 641 px |
| Crumb, 360 px | `Student` (the actor — the page title was the hidden half) | `Overview` — the page title |
| Crumb, 641–820 px | crushed to 0–39 px by the search's zero basis | 98–122 px, one line |

The cause of the watertight fit was two rules fighting: `.container` gave 16 px
gutters at ≤640 px, and the later mobile `.pnav-in { padding: 10px 0 }` wiped
them. With the gutters gone, a 229 px brand and a 144 px action group (theme +
bell + Sign in) needed 383 px in a 360 px viewport, and `html, body { overflow-x: clip }`
hid the overflow rather than fixing it — so the document reported 360 px while
Sign in was demonstrably cut off.

## What changed

**`assets/css/app.css`**

- `.pnav-in` at ≤640 px keeps `padding: 10px 16px` — the 16 px gutters the
  design system asks for, at every size.
- `.pnav .brand small` (the KENYA chip) is hidden at ≤420 px. It was 57 px of
  decoration; the wordmark is the name a visitor reads. `min-width: 0` and a
  slightly smaller brand keep the mark and word on one line.
- `.pnav-links + .pnav-right { margin-left: auto }` at ≤1024 px, in the same
  place as the `.pnav-links + .pnav-right { margin-left: 0 }` reset and with
  the same specificity, later in the file. With the links hidden the reset no
  longer had anything to cancel, so the actions drifted beside the brand.
- `.search` is off by default and `.search.is-on` shows it **only from 641 px
  up** (`@media (min-width: 641px)`). Below that the bar keeps the crumb's room.
  `.search` also gained `flex: 1 1 120px; min-width: 0` so that, when it is on,
  it is the thing that gives — the comment said so, the numbers did not.
- The crumb is now three pieces with real class names:
  `.cr-role` (who), `.cr-sep` (the slash, `aria-hidden`), `.cr-page` (where).
  At ≤620 px the role and the slash are hidden and the page title stays.

**`assets/js/shell.js`**

- `renderShell()` toggles `#topSearch.is-on` instead of writing
  `style.display` inline. The inline value had been defeating the stylesheet's
  own `.search { display: none }` rule at ≤640 px since v46 — a sheet value
  cannot beat an inline one.
- `#crumb` is built as `<span class="cr-role">…</span><span class="cr-sep"
  aria-hidden="true">/</span><span class="cr-page">…</span>`, so the phone rule
  can hide the half that is not the page title.

**All 30 signed-in pages** that carry `#topSearch`

- `style="display: none"` removed from the element; the class does that job now.
  No other markup changed.

## Contracts kept

| Contract | Where | Still true |
|---|---|---|
| the account chip sits outside `.pnav-links` | `tests/ui.test.js` | yes — markup untouched |
| a dedicated `<div class="pnav-right" id="pubRight">` | `tests/ui.test.js` | yes |
| `.pnav-right { flex: 0 0 auto }` | `tests/ui.test.js` | yes — the new rule only sets `margin-left` |
| the bell hides at ≤1024 px on public pages | `tests/ui.test.js` | yes |
| the signed-in chip opens the profile card | `tests/ui.test.js` | yes — `#pubUser` untouched |
| role-specific five-item bottom navigation | `tests/roles.test.js` | yes — Workspace · Requests · Students · Sessions · Messages for a tutor; Home · My path · Schools · Funding · Tutors for a learner; Console · Users · Requests · Payments · Safety for an admin |

## What was deliberately not changed

- **The tutor reference image** (`/home/user/uploads/image-30.png`) shows an
  overview with the learner bar (Home · Workspace · Schools · Funding · Tutors).
  `tests/roles.test.js` asserts the tutor's own bar and the role-aware builder in
  `shell.js` is the intentional v46 shape. The image is not a brief to undo it;
  nothing here touches the bottom navigation. This mismatch stays open until
  someone reconciles the two deliberately.
- **Desktop layout.** At 1280 px `.pnav-in` is still x=80–1200 (1120 px max,
  centred), brand at 80, links at 765–1007, actions ending exactly at 1200.
- **Fonts and colours.** Only layout.

## How it was checked

| Check | Result |
|---|---|
| public header sweep, 8 pages × 13 widths (320→1280) | 0 rows with `scrollWidth > innerWidth`; brand at 16 px and actions flush to the right edge at ≤640 px; unchanged at 1280 |
| signed-in topbar sweep, `student/dashboard.html`, 13 widths | crumb 138 px at 360 px, one line at every width; search absent ≤640 px and 118–400 px above |
| `tests/ui.test.js` | 567 of 569 — the 2 failures are **pre-existing on the baseline** (checkout payment wording from Section 1) |
| `tests/roles.test.js` | 183 of 185 — the 2 failures are **pre-existing on the baseline** (calendar tests drift with the sandbox clock) |
| `tests/theme.test.js` | ✓ all 87 |
| `tests/admin.test.js` | ✓ all 353 |
| `tests/lesson.test.js` | ✓ all 305 |
| `tests/onboarding.test.js` | ✓ all 56 |
| `tests/app.test.js` | ✓ all 242 |
| `python3 tools/check_html.py` | 44 files, all static checks passed |

Screenshots in `/home/user/shots/`: `s4-before-top-360.png` (the 360 px topbar
before), `s4-after-360.png`, `s4-after-1280.png`, `s4-pub-signed-360.png`
(signed-in public header), `s4-top-360/640/700/768.png` (topbar strips),
`s4-tutor-360.png` (tutor shell — its own five-item bar), `s4-privacy-320.png`
(320 px legal page), `s4-inst-360.png`, `s4-admin-360.png`, `s4-msg-360.png`.
