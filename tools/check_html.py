#!/usr/bin/env python3
"""Static checks for every page in the site.

    python3 tools/check_html.py        (or: npm run check)

Verifies that each HTML file:
  * has a doctype, lang, charset, viewport, theme-color, title and description
  * only links local CSS/JS that actually exists
  * only links local pages that actually exist
  * has no duplicate element ids
  * uses only icon ids that are defined in assets/js/icons.js
  * declares a known data-page and the expected script order — or, for a page
    that is its own shell (data-standalone="1"), brings its own modules in order
  * ships no inline event handlers and no inline <script> blocks
Exits non-zero on the first category of failure.
"""
import pathlib, re, sys, json

ROOT = pathlib.Path(__file__).resolve().parent.parent
ICONS = (ROOT / "assets/js/icons.js").read_text(encoding="utf-8")
SPRITE_IDS = set(re.findall(r'<symbol id=\\?"([^"\\]+)', ICONS)) or set(re.findall(r'id=\\"(i-[a-z0-9-]+)\\"', ICONS))
SHELL = (ROOT / "assets/js/shell.js").read_text(encoding="utf-8")
KNOWN_PAGES = set(re.findall(r'"?([a-z-]+)"?:\s*"[a-z0-9/.\-]+\.html"', SHELL))
# Pages that have to work when the app's own JavaScript is the broken part.
# They carry one tiny local script and nothing from the shared shell, so the
# order rules below cannot apply to them.
SELF_CONTAINED = {"phone-check.html"}
CORE_ORDER = ["theme", "icons", "supabase-config", "data", "stages", "core", "camera", "charts", "pdf", "notify", "avatar", "supabase", "safety",
              "chat", "session",
    "inbox", "onboarding", "cluster", "recommend", "motion", "locked", "shell", "auth", "profcard", "mpesa"]

pages = sorted(p for p in ROOT.rglob("*.html") if "node_modules" not in p.parts)
problems, checked = [], 0

for page in pages:
    rel = page.relative_to(ROOT).as_posix()
    html = page.read_text(encoding="utf-8")
    checked += 1
    def bad(msg):
        problems.append(f"{rel}: {msg}")

    # --- head basics
    if not html.lstrip().lower().startswith("<!doctype html>"): bad("missing <!DOCTYPE html>")
    if '<html lang="en"' not in html: bad("<html> needs lang")
    # self-closing tags are equally valid, so match the attribute, not the slash
    for frag, label in [(r'<meta charset="UTF-8"\s*/?>', "charset"),
                        ("width=device-width", "viewport"),
                        ('name="theme-color"', "theme-color"),
                        ('name="description"', "meta description")]:
        if not re.search(frag, html): bad(f"missing {label}")
    if "<title>" not in html or "<title></title>" in html: bad("missing title")

    # --- local assets exist
    base = page.parent
    for attr, pattern in [("href", r'<link[^>]+href="([^"]+)"'), ("src", r'<script[^>]+src="([^"]+)"')]:
        for target in re.findall(pattern, html):
            if target.startswith(("http", "data:", "#")): continue
            if not (base / target).exists(): bad(f"{attr} points at a missing file: {target}")

    # --- local page links exist. A 404 page is served at whatever path was asked
    #     for, so its links are root-relative and are resolved against the root.
    is404 = page.name == "404.html"
    for target in re.findall(r'href="([^"#][^"]*\.html)(?:#[^"]*)?"', html):
        if target.startswith(("http", "data:")): continue
        here = ROOT if (is404 or target.startswith("/")) else base
        if not (here / target.lstrip("/")).exists(): bad(f"link to a missing page: {target}")

    # --- unique ids
    ids = re.findall(r'\sid="([^"]+)"', html)
    dupes = {i for i in ids if ids.count(i) > 1}
    if dupes: bad(f"duplicate ids: {sorted(dupes)}")

    # --- icons used are defined
    used = set(re.findall(r'<use href="#(i-[a-z0-9-]+)"', html))
    missing = sorted(u for u in used if u not in SPRITE_IDS)
    if missing: bad(f"undefined icons: {missing}")

    # --- data-page + script order (the 404 page is deliberately self-contained:
    #     it is served at whatever path was asked for, so it carries no shell)
    if rel in SELF_CONTAINED:
        local_scripts = [t for t in re.findall(r'<script[^>]+src="([^"]+)"', html) if not t.startswith(("http", "data:", "#"))]
        # the theme boot is shared and harmless; everything else is its own,
        # and nothing from the app shell may be there — the whole point is that
        # this page works when the shell is the broken part
        shared_ok = {"assets/js/theme.js"}
        extra = [t for t in local_scripts if t.lstrip("./") not in shared_ok and t not in shared_ok]
        if len(extra) != 1:
            bad("a self-contained page loads one script of its own, plus the theme boot")
        if not all(t.startswith("assets/js/") for t in local_scripts):
            bad("its scripts have to be local and in assets/js")
        if any(re.search(r"assets/js/(core|shell|inbox|session|mpesa|data|auth|supabase)\.js", t) for t in local_scripts):
            bad("it must not depend on the app shell")
    elif is404:
        if re.search(r'\son(click|load|error|change|submit|input)=', html): bad("inline event handler")
    else:
        standalone = bool(re.search(r'<body[^>]*data-standalone="1"', html))
        m = re.search(r'<body[^>]*data-page="([^"]+)"', html)
        if not m: bad("missing data-page on <body>")
        elif m.group(1) not in KNOWN_PAGES: bad(f'data-page "{m.group(1)}" is not in shell.js URLS')
        scripts = re.findall(r'assets/js/(?:pages/)?([a-z\-]+)\.js', html)
        local_scripts = [t for t in re.findall(r'<script[^>]+src="([^"]+)"', html) if not t.startswith(("http", "data:", "#"))]

        if standalone:
            # Its own shell: the shared core is not loaded, but the page still has to
            # bring its modules, and it still has to be in the service worker.
            if len(local_scripts) < 3:
                bad("a standalone page needs its own module scripts")
            if not any("supabase-config.js" in t for t in local_scripts):
                bad("a standalone page that talks to Supabase must load supabase-config.js first")
        else:
            if scripts[:len(CORE_ORDER)] != CORE_ORDER:
                bad(f"shared script order wrong: {scripts[:len(CORE_ORDER)]}")
            if len(scripts) <= len(CORE_ORDER): bad("no page script")

    # --- no inline handlers or inline scripts
    if re.search(r'\son(click|load|error|change|submit|input)=', html): bad("inline event handler")
    if re.search(r'<script(?![^>]*\bsrc=)[^>]*>', html): bad("inline <script> block")

    # --- a11y spot-checks
    if "<html lang=" not in html: bad("missing lang on <html>")
    for img in re.findall(r'<img\b[^>]*>', html):
        if "alt=" not in img: bad("image without alt")

# --- the service worker must precache every page and every asset it loads,
# --- or an installed copy serves a page with a missing module.
sw = (ROOT / "sw.js").read_text(encoding="utf-8")
m = re.search(r"const PRECACHE = \[(.*?)\];", sw, re.S)
if not m:
    bad_global = "sw.js has no PRECACHE list"
    problems.append(bad_global)
else:
    listed = set(re.findall(r'"([^"]+)"', m.group(1)))
    actual = {
        str(p.relative_to(ROOT)).replace("\\", "/")
        for p in ROOT.rglob("*.html")
        if "node_modules" not in p.parts
    }
    actual |= {str(p.relative_to(ROOT)).replace("\\", "/") for p in (ROOT / "assets/js").rglob("*.js")}
    actual |= {str(p.relative_to(ROOT)).replace("\\", "/") for p in (ROOT / "assets/css").glob("*.css")}
    missing = sorted(actual - listed)
    ghosts = sorted(x for x in listed if not (ROOT / x).exists())
    if missing:
        problems.append("sw.js precache is missing: " + ", ".join(missing))
    if ghosts:
        problems.append("sw.js precaches files that do not exist: " + ", ".join(ghosts))

print(f"checked {checked} HTML files")
if problems:
    print("\n".join("  ✗ " + p for p in problems))
    print(f"\n{len(problems)} problem(s) found")
    sys.exit(1)
print("all static checks passed")
