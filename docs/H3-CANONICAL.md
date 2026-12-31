# H3 — one canonical domain, absolute URLs

Branch `fix/ui-safety-claims`, one commit on top of `c4e3301` (section 4).
No database change, no deployment, no change to any page's content or markup
beyond two head tags.

## The decision

| Question | Answer |
|---|---|
| Canonical origin | **`https://pathfinder-blond-iota.vercel.app`** |
| URL form | the clean form — `vercel.json` sets `"cleanUrls": true, "trailingSlash": false` |
| Evidence | `/signin` answers **200**; `/signin.html` answers **308 → /signin**; `/index.html` answers **308 → /**; `pathfinder-two-tau.vercel.app` answers **404** |

That `/signin.html` redirects is the reason the tags use `/signin` and not
`/signin.html`: a canonical that itself redirects is a canonical a crawler has
to resolve twice. Verified live on the host for every entry in the sitemap.

## What changed

| File | Change |
|---|---|
| `package.json` | `homepage` → `https://pathfinder-blond-iota.vercel.app` (was `pathfinder-two-tau.vercel.app`) |
| 41 HTML pages | one `<link rel="canonical">` and one `<meta property="og:url">`, both the absolute clean URL, inserted directly after `og:type` |
| `sitemap.xml` | every `<loc>` absolute, clean form — same 19 entries, same order, same `changefreq`/`priority` values as before |
| `robots.txt` | `Sitemap:` is the absolute URL |
| `tests/app.test.js` | a new `H3 — one canonical host` group, 15 checks |
| `docs/GO-LIVE.md` | the Vercel row now records the live host; the dead two-tau host is named as the old one |

### The URL each page declares

| File | Canonical |
|---|---|
| `index.html` | `https://pathfinder-blond-iota.vercel.app` (the bare host — `/index` would 308 to it) |
| `signin.html`, `signup.html`, `forgot.html`, `reset.html` | `…/signin`, `…/signup`, `…/forgot`, `…/reset` |
| `legal/privacy.html`, `legal/terms.html` | `…/legal/privacy`, `…/legal/terms` |
| `tutor/signup.html`, `tutor/…`, `student/…`, `admin/…` | the clean form of the same path |

### The three pages left alone, on purpose

`404.html`, `phone-check.html` and `lesson/index.html` carry
`<meta name="robots" content="noindex">` — a canonical on a noindex page tells a
crawler to consolidate signals onto a page that then refuses to be indexed. They
keep exactly what they had. The lesson room is also opened only from a booking
link and has no stable public URL to point at.

## The check, in `tests/app.test.js`

15 assertions, run by `npm test`:

- `package.json` names the blond-iota host and no longer names two-tau;
- `robots.txt`'s `Sitemap:` is absolute;
- the sitemap has 19 entries, every `<loc>` absolute, none ending `.html`, the
  home one the bare host;
- all 44 pages on disk are considered, the 41 indexable ones all carry the tag,
  and the 3 noindex ones are the only ones without it;
- the tag on four representative pages is the right URL for its depth
  (home = bare host, top level = `/name`, nested = `/folder/name`, app page =
  clean URL);
- no canonical tag anywhere names the old host.

`node tests/app.test.js` → **✓ all 257 checks passed** (242 before + 15).
`python3 tools/check_html.py` → checked 44 HTML files, all static checks passed.

## Two things noticed and left as they were

- **`docs/DESIGN.md:105`** names `pathfinder-two-tau.vercel.app` as the address
  the daylight palette was pixel-diffed against. That is a record of a check
  that happened; rewriting the history would make the sentence false. The
  canonical host is recorded here and in `GO-LIVE.md` instead.
- **`docs/GO-LIVE.md`** previously marked the Vercel deployment "not live" on
  the strength of the two-tau host answering 404. The site answers 200 on the
  canonical host; the row now says so and still says the database migration and
  the two edge functions are **not applied / not deployed** — that is unchanged
  and was not tested here (no live database or function calls were made).

## Not done here, deliberately

- **No deploy.** The live host still serves the old sitemap and no canonical
  tags; both go out with the next `vercel --prod`. Untouched files on the
  server are the user's call, not this commit's.
- **No redirect from the old host.** `pathfinder-two-tau.vercel.app` answers
  404; retiring or redirecting it is a Vercel dashboard action, not a file in
  this repository.
