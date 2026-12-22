# Design system

The UI is a single violet-on-cream language shared by all 25 pages. Nothing here
depends on a framework — every rule lives in `assets/css/style.css` (tokens,
layout, components) and `assets/css/app.css` (page-specific modules).

## Colour

All colour comes from custom properties declared on `:root`. Never type a hex
value into a page.

| Token                               | Value                                   | Use                                                |
| ----------------------------------- | --------------------------------------- | -------------------------------------------------- |
| `--pine`                            | `#7c5cff`                               | primary violet — buttons, active nav, focus rings  |
| `--pine2`                           | `#6d4aff`                               | pressed / hover state                              |
| `--pine3`                           | `#2e1065`                               | headings and the darkest ink                       |
| `--pine-soft`                       | `#a78bfa`                               | disabled accents, chart fills                      |
| `--accent-soft`                     | `#ede9ff`                               | tinted panels, chips, selected rows                |
| `--cream`                           | `#faf7ff`                               | page background                                    |
| `--cream2`                          | `#f3efff`                               | alternating section background                     |
| `--card`                            | `#ffffff`                               | surfaces                                           |
| `--ink` / `--muted`                 | `#2e1065` / `#7a6fa8`                   | body copy / secondary copy                         |
| `--terra`                           | `#ff7a59`                               | the one warm accent: deadlines, warnings, "SAMPLE" |
| `--amber` `--green` `--red` `--sky` | `#ffb020` `#10b981` `#e11d48` `#38bdf8` | status                                             |

`--lime` and `--lime-soft` are aliases kept for older markup; they resolve to the
violet. Do not add new colours — use a status token or a tint of `--pine`.

Two more families exist and must stay in step with the tokens above:

- `--rf-*` (fourteen values, `app.css` §Reference styling) — the console's own
  palette. It is a second set of names for the same idea, so `--rf-bg` must
  track `--cream`, `--rf-ink` must track `--ink`, and so on.
- `--bsoft` / `--bink` on `.band-card` — four tinted cards carry their hue in
  local variables; each tone has its own night translation.

## Light and dark

Every page is readable in both, and the choice belongs to the person reading:
`<html data-theme="dark|light">`, set before the first paint by
`assets/js/theme.js` (a same-origin script, because the CSP allows no inline
script and a theme applied after paint is a flash of white on every page). With
no choice the attribute is absent and `prefers-color-scheme` decides, so a phone
that switches itself at sunset takes the site with it. The answer is stored in
`localStorage["pf-theme-v1"]` and is per browser, not per account — a shared
phone must not carry one person's preference into the next person's session.

`assets/css/theme.css` holds the night values and nothing else: no sizes, no
spacing, no layout. A page built for daylight is the same page at night.

Two kinds of rule carry the night: a **token** (the colour a component already
asks for, answered differently) and a **rule** (a surface a token cannot reach —
a blurred top bar, a pastel chip whose ink has to lift). Rules are written as
`:root[data-theme="dark"] …`, and a phone that is dark with nothing saved has no
attribute at all, so every one of them is written a second time inside
`@media (prefers-color-scheme: dark)` as `:root:not([data-theme]) …`.
`tools/theme_mirror.py` builds that mirror from the rules above it, and
`tests/theme.test.js` fails if the two ever drift — one edit, not two.

**The night theme was rebuilt, not tinted.** The first night palette kept the
daylight violet in the paper itself, so the page, the cards and the chrome were
all shades of the accent, and the accent had nothing left to stand out against.
Night is graphite now, and violet is only ever an accent:

| Token           | Day       | Night     | Why                                                          |
| --------------- | --------- | --------- | ------------------------------------------------------------ |
| `--cream`       | `#faf7ff` | `#0f1013` | a neutral ground, so the accent can be the only colour        |
| `--cream2`      | `#f3efff` | `#14151a` | a recessed band: table heads, hovered rows                    |
| `--card`        | `#ffffff` | `#191a20` | cards sit a clear step above the page, not a shade of it      |
| `--surface-2`   | `#fbfaff` | `#212228` | the raised plate: search fields, chips, chart frames          |
| `--ink`         | `#2e1065` | `#eceef2` | off-white, not pure white: less glare for a long read         |
| `--muted`       | `#7a6fa8` | `#a3a8b6` | 4.8:1 on a card, so a second line of text still reads         |
| `--line`        | violet α  | white α   | a hairline is not a brand colour                              |
| `--pine`        | `#7c5cff` | `#7c5cff` | unchanged: white on it already reads 4.6:1                    |
| `--accent-deep` | `#6d4aff` | `#bda9ff` | this one is text, so it has to brighten                       |
| `--green`       | `#10b981` | `#40d39a` | signals lifted, then calmed: a page of chips should not glow  |

Four rules hold the night together:

1. **Three surfaces, three steps.** Page, card, raised. Each step is visible on
   a dim screen at half brightness, and none of them is the accent.
2. **Borders are white, not violet.** `--line` is a hairline of ink; `--line-2`
   marks the edge of something focused or selected.
3. **Shadows are near-black and tight.** No coloured glow: on ink it reads as a
   smudge rather than as depth.
4. **Text is off-white, and muted text is measured.** `#eceef2` on `#191a20` is
   not a glare; `--muted` is chosen against the card, not against the page.

Three deliberate rules:

1. **The button violet does not change.** `background: var(--pine)` is always
   paired with white lettering, and a lighter violet would drop that pair to
   2.6:1. The _text_ violet brightens instead — that is what `--accent-deep` is
   for.
2. **Photographs, charts and the whiteboard keep their own ground.** A chart is
   framed on `--surface-2`, not tinted; the lesson board stays paper in both
   themes, because a board drawn in dark ink on a dark canvas is invisible.
3. **Shadows get darker, not lighter.** On ink a soft shadow reads as a smudge.

### Daylight is the reference design

`assets/css/style.css` and `assets/css/app.css` are not a reinterpretation of the
design that is already published: they _are_ it. Every colour those two files
paint in daylight was checked against the deployed build
(`https://pathfinder-two-tau.vercel.app`) with a pixel diff, and the only
difference left on a page is the theme button itself — 0.2% of pixels on the home
page, all of them inside that button. Daylight is therefore unchanged by the
night rebuild: the palette it reads lives in `style.css`, and `theme.css` only
answers it.

Night was rebuilt deliberately (see above), so it no longer matches the previous
night build pixel for pixel. What is checked instead is that every night surface
is a token: `tests/theme.test.js` fails if a `data-theme="dark"` rule is written
without its system-dark mirror, and a screenshot pass over the dashboards, the
institutions grid, the admin console and the lesson room confirms that no card,
chip, note or table head is left as a pale block on ink.

One night-only repair came out of that check: four small pastel chips (the
activity icons on the tracker, the KPI corners, the institution progress track)
were still near-white blocks on ink, because their daylight colours were written
inline. They are washes at night now — the only night pixels that moved. The design had more tints than it
had names — nine near-white washes, five grey inks, three green/amber washes —
so each got one, with the daylight value it was already using:

| Family        | Tokens                                          | Day                    | Night                      |
| ------------- | ----------------------------------------------- | ---------------------- | -------------------------- |
| washes        | `--wash-1` … `--wash-9`                         | nine near-white tints  | one step above the ground  |
| status washes | `--green-wash*`, `--amber-wash*`, `--red-wash*` | very pale blocks       | the same hue at 15% alpha  |
| inks          | `--ink-deep`, `--ink-soft`, `--accent-ink`      | near-black, soft black | near-white, softer, bright |
| quiet greys   | `--muted-2` … `--muted-7`                       | five greys between     | `#a89ecb`                  |

Two consequences worth knowing before editing these files:

- **A light colour is never written inline.** If the reference design tints
  something and no token fits, either add a `--wash-*` with that exact value, or
  answer it in the night sheet the way the band, KPI and activity chips are
  answered. A literal hex in `app.css` is a colour that will not change at night,
  and `app.css` re-declares its own palette after `theme.css` loads — which is
  exactly why a hard-coded light value there defeats the theme.
- **Shape is per theme where it matters.** `--r` is 24px in daylight, from the
  reference design, and stays 20px in `theme.css`: the night pages were drawn at
  the tighter radius and the request was to keep them as they are. Similarly, the
  rail's role chip, the rail's footer and the empty-state panel keep their night
  ground, because those three were repainted in daylight only.

The toggle is one button — `assets/js/theme.js` builds it, `shell.js` finds it a
home in the top bar and in the public header — and it says what it will do
("Dark" with a moon in daylight, "Light" with a sun at night) rather than what is
already true.

## Type

- Display: **Manrope** 700–800 (`--font-d`) — headings, KPI numbers, buttons.
- Body: **DM Sans** 400–600 (`--font-b`) — everything else.
- Both load from Google Fonts with `display=swap`; the stack falls back to
  `system-ui` so the site is readable with no network at all.
- Numerals in KPIs and the cluster table are tabular so columns do not jiggle.

Sizes are fluid: headings use `clamp()`, so a 360 px phone and a 1440 px laptop
get the same hierarchy without a second stylesheet.

## Space, radius, depth

- 4 px spacing scale; sections breathe at 40–64 px on mobile, 72–96 px on desktop.
- `--r: 24px` for cards and panels; 12–14 px for chips, inputs and icon buttons; 999 px for pills.
- Two shadows only: `--shadow` (resting card) and `--shadow2` (raised / hover). They are violet-tinted, never grey.
- Borders are `1px solid var(--line)` — a 12 % violet hairline that reads as an edge, not a box.

## Components

| Component             | Class                                         | Notes                                                                                                                                                   |
| --------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Button                | `.btn`, `.btn.ghost`, `.btn.terra`, `.btn.sm` | 44 px minimum height, full-width under 480 px                                                                                                           |
| Card                  | `.card`                                       | white surface, `--r`, `--shadow`                                                                                                                        |
| Panel                 | `.panel`                                      | tinted section inside a card (`.panel.soft`, `.panel.warn`)                                                                                             |
| Chip / pill           | `.chip`, `.chip.demo`, `.pill`                | status and metadata                                                                                                                                     |
| KPI tile              | `.kpi`                                        | label, big tabular number, delta line                                                                                                                   |
| Field                 | `.field` + `.input` / `.select` / `.textarea` | 16 px text so iOS does not zoom on focus                                                                                                                |
| Toggle                | `.switch`                                     | 44 × 26 px, keyboard operable                                                                                                                           |
| Progress              | `.bar > i`, `.ring`                           | CSS-only, no canvas                                                                                                                                     |
| Accordion             | `.acc`                                        | `<button aria-expanded>` + region                                                                                                                       |
| Modal                 | `#modalBg` + `.modal`                         | `role="dialog"`, focus trap, Esc closes, backdrop click closes                                                                                          |
| Toast                 | `#toastWrap` → `.toast`                       | bottom-centred on mobile, bottom-right on desktop                                                                                                       |
| Avatar                | `genAvatar(name)`                             | an illustrated face (`assets/avatars/a1…a10.jpg`, 41 KB the set), or an inline SVG monogram — 14 colours × 8 backgrounds — or your own photo            |
| Avatar picker         | `openAvatarPicker()`                          | Faces / Initials / Photo · face edges plain/ring/glow · drafts repaint a live preview · an old emoji preference is mapped to a face                     |
| Camera sheet          | `pfOpenCamera({facing, square, onShot})`      | live `getUserMedia` viewfinder, flip, capture, mirror-corrected still; `false` return means "fall back to the file input"                               |
| Account isolation     | `pfSwitchAccount(prevId, acc)`                | personal slices shelved per account id; a new account gets blank defaults and demo-seeded rows are cleared                                              |
| Institution directory | `PF_INST` + `instCounts()`                    | 86 entries: 38 public + 32 private universities, 10 university colleges, 6 TVET; counts always derived from the data                                    |
| Console head          | `.ac-head`                                    | warm-to-violet panel that opens the admin console                                                                                                       |
| Tab strip             | `.ac-tabs` / `.ac-tab`                        | horizontal, scrollable, real `<a href>` links to the nine admin pages; `.on` is the filled violet state, `.n` carries a count and `.n.hot` a rose count |
| Console KPI           | `.ac-kpi`                                     | label, big tabular number, one-line note; `.warn` / `.good` tint the number                                                                             |
| Request / report card | `.ac-req`                                     | learner or tutor line, quoted reason with a warm left rule, status pill, masked contact, action row                                                     |
| Console list row      | `.ac-li` + `.ac-dot`                          | icon tile (violet / rose / amber / green / sky), title, one-line explanation, right-aligned action                                                      |
| Source row            | `.ac-src`                                     | official-link list: name, domain, what it is for                                                                                                        |
| Console head mark     | `.ac-mark`                                    | oversized translucent shield, decoration only (`aria-hidden`)                                                                                           |
| Sidebar footer row    | `.foot-link`                                  | full-width text button used by Safety centre / Sign out — two rows, not three                                                                           |
| Profile card          | `.prof-pop` + `.pp-*`                         | the floating card behind the top-bar picture: identity, three facts, inline edit, photo, safety, export, sign out                                       |
| Setup card            | `.onb-card`, `.onb-field`, `.onb-hero`        | one card per question in the sign-up flow, no sidebar on those two pages                                                                                |
| Date field            | `pfDateWire(input)`                           | a text box that formats itself as dd/mm/yyyy and hands the state an ISO date                                                                            |
| Band card             | `.band-card` + `.tone-*`                      | five vertical HEF cards, each with its own colour, a scholarship/loan bar and the one-line explanation                                                  |
| Institution card      | `.inst-card-3` (3 per row)                    | logo, type/region/field, cut-off bar out of 48, fees, funding, programme list, compare + details                                                        |
| Icon                  | `<svg><use href="#i-name"/></svg>`            | sprite injected by `icons.js`; `npm run check` rejects unknown ids                                                                                      |

## Layout

- App pages: fixed sidebar (280 px) + content column, collapsing to a bottom tab
  bar (5 items) under 980 px. `padding-bottom` always includes `--safe-b` for
  iPhone home-bar clearance.
- Public pages: centred column, max 1120 px, no sidebar, sticky header.
- Grids: `repeat(auto-fit, minmax(240px, 1fr))` — no media queries needed for most
  card walls.

## Mobile rules (non-negotiable)

1. Every tappable thing is at least **44 × 44 px**.
2. Inputs are **16 px** minimum — smaller triggers iOS zoom.
3. Nothing scrolls horizontally; long words break, tables scroll inside their card.
4. Bottom nav, sticky CTAs and modals respect `env(safe-area-inset-*)`.
5. Animations are transform/opacity only and are disabled entirely under
   `prefers-reduced-motion: reduce` (`motion.js`).
6. The app must be usable at 320 px width with the keyboard open.

## Accessibility

- Landmarks on every page: `<header>`, `<nav aria-label>`, `<main id="main">`, `<footer>`.
- A skip link is the first focusable element.
- Focus is always visible (`:focus-visible` violet ring, 3 px offset).
- Colour is never the only signal — status chips carry text, grades carry letters.
- Dialogs move focus in, trap it, and return it to the trigger on close.
- Every icon-only control has an `aria-label`; decorative SVGs are `aria-hidden`.

## Copy

Sentence case, British/Kenyan English (organisation, programme, county), numbers
as digits. Say what the user can do next, not what the system did. Never promise
placement: every score screen carries "Guidance only — official decisions come
from KUCCPS, HEF and HELB."

### Notifications (bell + panel)

| Part         | Class                          | Notes                                                                                                                                  |
| ------------ | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Bell button  | `.notif-btn`                   | 40 px circle in the top bar, 19 px bell glyph, `aria-expanded` on the trigger                                                          |
| Unread badge | `.notif-badge`                 | Brand terra, tabular figures, `9+` cap, `[hidden]` when the count is zero, gentle tap animation only while unread                      |
| Panel        | `.notif-pop`                   | 380 px card anchored right; becomes a full-width sheet under 640 px                                                                    |
| Row          | `.nitem` / `.ntile` / `.nmain` | 34 px tinted icon tile per kind (`lav`, `sky`, `rose`, `vio`, `peach`, `mint`), two-line clamp on the body, `DEMO` chip on seeded rows |
| Footer       | `.np-foot`                     | Storage mode on the left, _Announce_ (admins) and _Mark all read_ on the right                                                         |

Rules: one accent (violet) for state, terra only for the badge and the target
rule, nothing blinks. The panel is a popover, not a modal — it never traps focus
and closes on outside click or `Escape`.

### Charts

`assets/js/charts.js` renders SVG only — no canvas, no library, no chart
framework to keep in sync.

| Piece   | Class                   | Notes                                                                                                   |
| ------- | ----------------------- | ------------------------------------------------------------------------------------------------------- |
| Wrapper | `.gchart`               | `viewBox` 640 × 190, `width:100%`, so it is fluid down to 320 px                                        |
| Grid    | `.gc-grid` / `.gc-ax`   | Three dashed rules at 0 / 50 / 100 with unit labels                                                     |
| Series  | `.gc-line` / `.gc-area` | 2.5 px violet stroke over a gradient fill (`stop-opacity` .38 → 0)                                      |
| Points  | `.gc-dot`               | White fill, violet ring; each carries a `<title>` with the real value so hover and screen readers agree |
| Target  | `.gc-tgt`               | Dashed terra rule plus a small "target 88%" label                                                       |
| Legend  | `.gc-legend`            | Series key, target key, and the sample size on the right                                                |

`pfBarChart()` stays for subject-by-subject comparison; the line chart is for
anything that moves over time. An empty series draws nothing at all — the caller
shows an empty state and says why.

### Console filters and outcome notes

| Part         | Class              | Notes                                                                                             |
| ------------ | ------------------ | ------------------------------------------------------------------------------------------------- |
| Filter row   | `.ac-filter`       | Search field plus status chips, wrapping to two rows on a phone                                   |
| Search       | `.ac-search`       | 42 px shell with a leading icon; focus ring uses the violet accent                                |
| Chips        | `.ac-chip` / `.on` | Pill buttons; the active one takes the violet tint, never a solid fill                            |
| Outcome note | `.ac-note`         | Mint card with a check glyph, used for a report's outcome and the decision text on an application |

Filters live in state (`S.adQ`, `S.adFilter`) so a re-render or a page change does
not lose them, and the same component is used on Requests, Users and Safety.

### The reference finish

The layout is unchanged — the rail stays a rail, the console tabs stay where
they are. What the stylesheet does is finish the surfaces the way the reference
screens do.

| Piece        | Class               | Notes                                                                                     |
| ------------ | ------------------- | ----------------------------------------------------------------------------------------- |
| Rail row     | `.snav a` / `.on`   | 36 px rows; the active one is a solid violet pill with a soft shadow, white glyph         |
| Rail card    | `.side-role`        | White card, hairline border, the workspace name and its cloud dot                         |
| Rail foot    | `.side-foot`        | The same card treatment, stacked — safety centre, sign out                                |
| Key figure   | `.kpi` / `.ac-kpi`  | Label first (uppercase, 9.5 px, tracked), then the number at 30 px, then the note         |
| Corner chip  | `.kpi-ic`           | 28 px tinted tile, top right; **decoration only** — chosen from the label, no text inside |
| Section head | `.sec-head .sec-ic` | 26 px tile beside the title, same icon map                                                |
| Table        | `.tbl`              | Lavender head (`#f6f4fd`), 9.5 px tracked labels, hairline rows, tint on hover            |
| Chips        | `.chip` / variants  | Pastel fills, no hard borders, 10.5 px weight 800                                         |
| Hero panel   | `.page-head`        | White card behind every page title, chips and actions                                     |

`pfDecorate()` in `shell.js` adds the two kinds of tile. It is driven by a
`MutationObserver` on the page's own content box, because twenty templates
re-render themselves on every filter — decorating once at boot would leave the
second render bare. The observer is debounced (80 ms) and idempotent (a tile is
never added twice), so it cannot loop.

Two rules keep the decoration honest: an icon carries **no text** (it is
`aria-hidden` and a test asserts `textContent === ""`), and if a label matches
nothing in the icon map the row falls back to a small ordered set, so a row of
four figures never shows one lone chip or four identical ones.

## The booking surfaces

Three new screens and one rewritten tab share a single visual grammar, so a
learner moving from the list to checkout to the agreed slot never re-learns the
page.

| Part            | Class           | Contract                                                                                             |
| --------------- | --------------- | ---------------------------------------------------------------------------------------------------- |
| Quote row       | `.sum-row`      | Label left at 11 px muted, value right; `.total` is the bold one with a hairline above it            |
| Quote card      | `.quote`        | White card, `Quoted total` in the display face at 26 px, a note under it saying nothing is charged   |
| Consent line    | `.checkline`    | One tick, one sentence; the send button is `disabled` until it is on                                 |
| Disabled button | `.btn:disabled` | 45 % opacity, no shadow, `cursor: not-allowed` — never a colour change that reads as a second style  |
| Week grid       | `.avail-grid`   | `82px + 7 × 1fr` by five bands, 6 px gaps, horizontally scrollable inside its card                   |
| Window cell     | `.avail-cell`   | Three states only: closed (dashed, muted), `.open` (lilac fill), `.booked` (violet fill, white text) |
| Cell state      | `.avail-tag`    | Uppercase 9 px inside the booked cell — the status, then the name, then the paper                    |
| Legend          | `.avail-legend` | `.lg` dots in the same three colours as the cells                                                    |
| Recurring rule  | `.rule-row`     | Title + cadence + a switch; a rule writes a block, it does not lock it                               |
| Step band       | `.step-card`    | Numbered circle, bold title, one sentence — three of them under the tutor list                       |

Two behaviours are part of the look, not just the wiring. A cell has no fourth
state: booked cells _navigate_ instead of toggling, so the tutor cannot take a
window back from under a confirmed learner with one tap. And the phone layout
does not shrink the grid into unreadable slivers — it keeps the seven days at a
64 px minimum and tells the reader to swipe, with a violet sentence that only
appears under 760 px.

## Conversations, and the one room

The messages page is two columns on a laptop and one column on a phone. The left
column is people, not bookings: `.ms-row` carries the person's name, the session
on the table and its chip, the last line they wrote, and every session behind the
thread as one `N sessions` chip.

The right column is the conversation, in the order a person reads it:

| Part          | Class                       | Contract                                                                                |
| ------------- | --------------------------- | --------------------------------------------------------------------------------------- |
| Header        | `.ms-head`                  | Who, what the session is, its phase pill, and **one** door: join, return, or settle     |
| Session strip | `.sess-strip`               | A sentence, not a toolbar: the clock or the agreed length, then the rule that applies   |
| History       | `.ms-history` (`<details>`) | "N earlier sessions with this tutor", one line each; nothing is deleted, nothing shouts |
| Safety line   | `.ms-safety`                | One short sentence — what is filtered and that the attempt is logged                    |
| Stream        | `.chat-msgs`                | Bubbles: mine right and violet, theirs left and paper; documents and links as cards     |
| Composer      | `.chat-compose`             | Text, one paperclip, one send button. Nothing else lives here                           |

A strip is a statement wherever a header already offers the door:
`pfSessStripHTML(b, { door: false })`. A card shows the door once, in
`.tutor-actions`. That is the rule that stops a screen from offering the same
thing three times.

The call (`lesson/`) keeps its own palette (`--lsn-*`) and is the only place a
clock runs. `student/room.html` no longer has a design: it forwards.

## The tracker, the calculator, the locker

| Part             | Class                        | Contract                                                                                                   |
| ---------------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Identity strip   | `.tr-strip` / `.tr-stat`     | Avatar and name left, four small figures right; on a phone the figures go two-up, then the strip stacks    |
| Trajectory KPI   | `.tr-kpis .kpi`              | Label, big number, one sentence; a sparkline sits bottom-right and disappears under 560 px                 |
| Mock chips       | `.tr-mock`                   | Grade on top, percentage under it, one chip per round — the last three, oldest first                       |
| Trend            | `.tr-trend.up/.down`         | An arrow and the point difference; no colour when nothing moved                                            |
| Action row       | `.act-row` / `.act-ic`       | Icon tile, title, one sentence, one button — never a paragraph                                             |
| Labelled control | `.range-row` / `.inst-range` | Label, the range, the value; the value is a monospaced figure so it does not jitter while dragging         |
| Best seven       | `.cp-row`                    | Rank, subject, grade picker, points out of 12; the three always-counted rows are tinted                    |
| Score ring       | `.cp-ring`                   | One arc, the figure in the middle, the percentage underneath; no legend                                    |
| Locker card      | `.doc-card`                  | Dashed while missing, solid tint when held; status chip top-right, note in the middle, actions at the foot |
| Question         | `.faq-item`                  | `<details>` with a chevron that turns; the first one is open so the pattern is obvious                     |
| Dossier          | `.dossier-card`              | Who, what was asked, focus coverage bar, and the link into the call                                        |

Two rules carried over from the rest of the build: a figure is either computed
from something the learner entered or it is not shown at all, and a switch must
change something visible — the sharing centre's three switches each alter the
session pack you download, which is why they exist.

## The completion card — first layout (superseded, see below)

| Part      | Class             | Contract                                                                                                                       |
| --------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Card      | `.cc`             | A gradient built from three variables (`--cc-a`, `--cc-b`, `--cc-c`) that the `tone-<pathway>` class sets; one card, six moods |
| Kicker    | `.cc-kick`        | Glass pill, uppercase, arrives first                                                                                           |
| Highlight | `.cc-h em`        | The pathway name, clipped to a gradient that slides on a 7 s loop                                                              |
| Ring      | `.cc-ring`        | Track, glow and arc are three circles; the arc draws itself and settles at the real fraction                                   |
| Row       | `.cc-fact`        | Eyebrow, value, badge — a right-hand figure or an icon, never both                                                             |
| Chip      | `.cc-chips .chip` | Glass, popped in with a 50 ms stagger                                                                                          |
| Primary   | `.cc-btn-primary` | White on the palette, lifts 2 px on hover                                                                                      |

The order of arrival is the reading order, and `prefers-reduced-motion` removes
all of it without breaking the ring.

## The completion card — the layout in use

| Part      | Class             | Contract                                                                                                      |
| --------- | ----------------- | ------------------------------------------------------------------------------------------------------------- |
| Card      | `.cc`             | White shell, 28 px radius, hairline green-tinted border, one soft shadow                                      |
| Hero      | `.cc-hero`        | Peach → warm white → mint wash; two columns (text, ring); decorative sun and bowl behind                      |
| Kicker    | `.cc-kick`        | White pill, green hairline, tick in a mint disc                                                               |
| Verdict   | `.cc-h` / `em`    | Ink for the sentence, orange-to-green gradient clipped to the pathway name                                    |
| Ring      | `.cc-ring`        | Track is 10% ink, arc is the three-stop tone gradient, caption sits under it                                  |
| Read-out  | `.cc-fact`        | White card, 3 px left edge (orange / green / orange-to-green), eyebrow in green, value in ink, badge under it |
| Footer    | `.cc-foot`        | Chips left, buttons right, dashed rule above; stacks in reverse on a phone                                    |
| Primary   | `.cc-btn-primary` | Green gradient, lifts 2 px                                                                                    |
| Secondary | `.cc-btn-ghost`   | White with an orange hairline and orange text                                                                 |

Six tones vary only the arc's two ends, which keeps every pathway inside the
orange/green family while still telling two results apart.

## Messages as a page

Two panels of one surface, not cards inside cards. The rail is a list of people;
the pane is the thread, the session clock and the composer.

| Part          | Class                  | Contract                                                                                                                                                      |
| ------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two panes     | `.ms-wrap`             | 300 px rail + fluid thread, 16 px radius each, one height for both                                                                                            |
| Rail header   | `.ms-list-head`        | "Messages", then `N unread · N conversations` in one muted line                                                                                               |
| Search        | `.ms-search`           | Flat field, focus ring, filters rows as you type                                                                                                              |
| Thread row    | `.ms-row`              | 36 px avatar (filled when unread, `.ms-dot` when unread), name + time, subject, one-line preview, session chip, report on hover. `.sel` marks the open thread |
| Conversation  | `.ms-convo`            | Header (avatar, name, subject, Room, report), session strip, filter note, stream, composer                                                                    |
| Session strip | `.sess-strip`          | Start / countdown / Extend / Finish, and the ended state with the fee                                                                                         |
| Stream        | `.chat-msgs.ms-stream` | Same bubbles as everywhere; `max-height` is the column's, never 40vh                                                                                          |
| Document      | `.msg-file`            | Icon tile, file name, "PDF · 240 KB", download or "Sent"                                                                                                      |
| Link          | `.msg-link`            | Icon tile, label, host, open arrow; internal links navigate in-app                                                                                            |
| Composer      | `.chat-compose`        | One `.cmp-btn` (paperclip), auto-growing textarea, send                                                                                                       |
| Phone         | `.ms-wrap.open`        | Rail and thread take turns; `.ms-reading` hides the page heading; the report chip stays visible                                                               |

## The session timer

| Part      | Class         | Contract                                                                                                       |
| --------- | ------------- | -------------------------------------------------------------------------------------------------------------- |
| Room card | `.run-card`   | Idle (the agreed length + Start), running (clock, bar, minutes used, fee so far), ended (minutes billed + fee) |
| Clock     | `.run-time`   | Tabular numerals, `clamp(30px, 5vw, 42px)`; amber once the slot is used up                                     |
| Progress  | `.run-bar`    | Minutes used / minutes allowed; terra→amber past the end                                                       |
| Strip     | `.sess-strip` | The same states in one row, on a session card or under a thread header                                         |
| Chip      | `.sess-chip`  | `37:12 left` / `Time up` / `Ended · KES 250`, tabular so the digits do not jump                                |

## The live lesson room — a second, darker system

The lesson page (`lesson/index.html`, `assets/css/lesson.css`) is the one screen
that does **not** use the violet app shell. Video is the subject, so the chrome
goes quiet and green, and the whole viewport belongs to the room. The tokens are
fixed and local to `lesson.css`:

| Token      | Value     | Used for                                               |
| ---------- | --------- | ------------------------------------------------------ |
| `--forest` | `#0d3b2c` | the lesson-ended backdrop, a video tile with no camera |
| `--green`  | `#17714f` | primary buttons, the mark, the active tool             |
| `--mint`   | `#e2efe7` | pills, active tab, the learner's own chat bubble       |
| `--paper`  | `#f4f7f5` | the room's background                                  |
| `--ink`    | `#0c1b14` | text, the ink pen                                      |
| `--muted`  | `#5b6b63` | timestamps, meta, secondary text                       |
| `--line`   | `#d6e0da` | every border, 1 px                                     |
| `--sun`    | `#f4b223` | a raised hand, and the 3G Lite switch                  |
| `--red`    | `#c9382c` | **Leave, and nothing else**                            |

Layout rules, from the design:

| Screen        | Desktop (≥ 1024 px)                                                                                                                                                                | Phone (< 1024 px)                                                                                                                                                   |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Camera check  | Preview 4:3 on the left (mic + camera buttons and the level meter inside it, "You" bottom-left, three checks beneath); the lesson title, name field, Join and 3G Lite on the right | One column: preview 4:3 (≤ 32vh), checks, then title, name, Join, 3G Lite                                                                                           |
| In the lesson | Board fills the left; the right rail is the tutor's video, the other tiles, then Chat / Notes / People; the bar is Mute · Camera · Raise hand · Share screen · Leave               | Video across the top with the small self-view in its corner; the board or one panel below; Board / Chat / Notes; the same bar with short labels, Leave pinned right |
| Session ended | Centred card on forest: time, people, fee, and the way back                                                                                                                        | The same card, full width                                                                                                                                           |

Details that are deliberate:

- **Sentence case everywhere**, including the bar labels. No all-caps.
- **44 px minimum** for every control (the phone bar's are 50 px tall).
- **Red is Leave.** It never marks an error, an eraser, or a warning — the
  warning colour is `--sun`.
- **The board is dotted paper** (`radial-gradient`, 22 px grid), so it reads as a
  board before the first line is drawn.
- **The mic meter sits with the buttons**, as in the design, not in a corner.
- **Icons are 2 px-stroke line icons**, drawn in the page's own sprite
  (`#li-…`), so the lesson is one file plus its CSS and modules.
- **Phone safe areas**: the top bar and the control bar pad themselves with
  `env(safe-area-inset-*)`, so a notched phone does not eat the Leave button.
- Long titles truncate with an ellipsis rather than pushing the connection pill
  off the screen — that was a real 36 px overflow before it was fixed.

## Heading scale

| Element                           | Size                                |
| --------------------------------- | ----------------------------------- |
| `.page-title`, `.page-head h1/h2` | `clamp(17px, 1.55vw, 20px)`         |
| `.ac-head h1`                     | `clamp(18px, 2.1vw, 22px)`          |
| `.eyebrow`                        | 8.5 px, 0.15em tracking             |
| `.page-sub`                       | 11.5 px                             |
| `.page-head`                      | 13 px / 16 px padding, 15 px radius |
