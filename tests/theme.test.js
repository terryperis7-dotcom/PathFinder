#!/usr/bin/env node
/* Light and dark across the whole site.

   The theme is a small contract and it is easy to break one clause of it:
   forget the script on a new page, ship the palette twice, let the toggle
   forget the choice, or let a light literal survive on a dark page. This file
   checks the clauses that a person would notice.

     • every page loads the theme stylesheet and the boot script, in the head,
       before its body is painted (no flash of white)
     • nothing is inline: the script is same-origin, so CSP script-src 'self'
       still holds
     • the script runs before the rest of the page's scripts
     • one storage key, and it is the documented one
     • every token used in the dark block is a real token
     • the room's own palette does not collide with the site palette
     • a person's choice wins over the phone's setting, and the phone's setting
       wins when nobody has chosen
   Requires jsdom: npm install --no-save jsdom

   Run: node tests/theme.test.js
*/
const { JSDOM } = require("jsdom");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra || "" });

function pages() {
  const out = [];
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      /* 404.html is served at whatever path was asked for and carries its own
         inline styles on purpose: it has to render when assets do not. */
      else if (entry.name.endsWith(".html") && entry.name !== "404.html") out.push(full);
    }
  })(ROOT);
  return out.sort();
}

const read = (p) => fs.readFileSync(p, "utf8");
const themeCss = read(path.join(ROOT, "assets/css/theme.css"));
const themeJs = read(path.join(ROOT, "assets/js/theme.js"));
const sw = read(path.join(ROOT, "sw.js"));

/* ---------- 1. every page ---------- */
{
  const all = pages();
  check("pages: the site still has all 43", all.length === 43, String(all.length));

  const missingLink = all.filter((p) => !/assets\/css\/theme\.css/.test(read(p)));
  check("pages: every page loads the theme stylesheet", missingLink.length === 0, missingLink.join(", "));

  const missingScript = all.filter((p) => !/<script src="[^"]*assets\/js\/theme\.js"><\/script>/.test(read(p)));
  check("pages: every page loads the theme script", missingScript.length === 0, missingScript.join(", "));

  const missingMeta = all.filter((p) => !/<meta name="color-scheme" content="light dark"/.test(read(p)));
  check("pages: every page declares color-scheme", missingMeta.length === 0, missingMeta.join(", "));

  /* the script has to be in the head and before the closing tag, or the page
     paints light first and blinks */
  const notInHead = all.filter((p) => {
    const html = read(p);
    const head = html.slice(0, html.indexOf("</head>"));
    return !/assets\/js\/theme\.js/.test(head);
  });
  check("pages: the theme script is in the head, not the body", notInHead.length === 0, notInHead.join(", "));

  /* nothing may set the theme later than the first paint */
  const bodyFirst = all.filter((p) => {
    const html = read(p);
    const link = html.indexOf("assets/css/theme.css");
    const script = html.indexOf("assets/js/theme.js");
    return link < 0 || script < link;
  });
  check("pages: the stylesheet is linked before the script reads it", bodyFirst.length === 0, bodyFirst.join(", "));

  const inline = all.filter((p) => /<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?\S[\s\S]*?<\/script>/.test(read(p)));
  check("csp: no page carries an inline script", inline.length === 0, inline.join(", "));

  const handlers = all.filter((p) => /\son[a-z]+\s*=\s*["']/.test(read(p)));
  check("csp: no page carries an inline event handler", handlers.length === 0, handlers.join(", "));
}

/* ---------- 2. the boot script ---------- */
{
  check("boot: it is a same-origin file, not a url", !/https?:/.test(themeJs.slice(0, 400)));
  check("boot: one storage key, and it is documented", /var KEY = "pf-theme-v1"/.test(themeJs));
  check("boot: the key is not stolen from another feature", !/pf-session-v1|pf-lesson-lite/.test(themeJs));
  check("boot: it writes the theme on the root element", /root\.setAttribute\("data-theme"/.test(themeJs));
  check("boot: no decision still writes an attribute, so nothing is guessed", /root\.setAttribute\("data-theme", now\)/.test(themeJs));
  check("boot: the site opens light and never asks the phone", /return choice === "dark" \? "dark" : "light"/.test(themeJs) && !/matchMedia\("\(prefers-color-scheme: dark\)"\)\.matches/.test(themeJs));
  check("boot: it also repaints the browser's own bar", /theme-color/.test(themeJs));
  check("boot: a broken localStorage does not break the page", /try\s*\{[\s\S]{0,80}localStorage/.test(themeJs));
  check("boot: the toggle is one delegated listener", /addEventListener\("click"/.test(themeJs));
  check("boot: the button is built once, for every header", /button: function/.test(themeJs));
  check("boot: it is small enough to block the first paint", themeJs.length < 8000, String(themeJs.length));
  check("shell: the app top bar mounts the toggle", /mountThemeBtn/.test(read(path.join(ROOT, "assets/js/shell.js"))));
  check("shell: so does the public header", /pubRight/.test(read(path.join(ROOT, "assets/js/shell.js"))));
  check(
    "icons: the sun and the moon exist in the sprite",
    /id="i-sun"/.test(read(path.join(ROOT, "assets/js/icons.js"))) &&
      /id="i-moon"/.test(read(path.join(ROOT, "assets/js/icons.js")))
  );
  check(
    "sw: the stylesheet and the script are precached",
    /"assets\/css\/theme\.css"/.test(sw) && /"assets\/js\/theme\.js"/.test(sw)
  );
}

/* ---------- 3. the dark palette is complete ---------- */
{
  const darkBlock = themeCss.slice(themeCss.indexOf(':root[data-theme="dark"]'));
  const used = new Set((darkBlock.match(/var\((--[a-z0-9-]+)\)/g) || []).map((v) => v.slice(4, -1)));
  const declared = new Set((themeCss.match(/^\s*(--[a-z0-9-]+):/gm) || []).map((v) => v.trim().slice(0, -1)));
  const base = new Set(
    (read(path.join(ROOT, "assets/css/style.css")).match(/^\s*(--[a-z0-9-]+):/gm) || []).map((v) =>
      v.trim().slice(0, -1)
    )
  );
  const missing = [...used].filter((t) => !declared.has(t) && !base.has(t));
  check("palette: every token the dark block uses exists", missing.length === 0, missing.join(", "));

  for (const token of ["--cream", "--cream2", "--card", "--ink", "--muted", "--line", "--accent-soft", "--pine3"]) {
    const inDark = new RegExp(':root\\[data-theme="dark"\\][\\s\\S]{0,4000}?' + token + ":\\s*(#|rgba?\\()").test(
      themeCss
    );
    check("palette: " + token + " has a night value", inDark);
  }
  check(
    "palette: the second console palette has night values too",
    /--rf-bg:\s*#[0-9a-f]{6}/.test(themeCss) && /--rf-ink:/.test(themeCss)
  );
  check(
    "palette: the phone-setting copy is there for a browser without scripts",
    /:root:not\(\[data-theme\]\)/.test(themeCss)
  );
  check("palette: nothing important is left transparent", !/--card:\s*transparent/.test(themeCss));
}

/* ---------- 4. the room keeps its own palette ---------- */
{
  const lesson = read(path.join(ROOT, "assets/css/lesson.css"));
  const lessonTokens = new Set((lesson.match(/^\s*(--[a-z0-9-]+):/gm) || []).map((v) => v.trim().slice(0, -1)));
  const shared = [...lessonTokens].filter((t) => !t.startsWith("--lsn-"));
  check("room: no lesson token shares a name with the site palette", shared.length === 0, shared.join(", "));
  check("room: so a dark site cannot repaint the video", !/--ink:/.test(lesson));
  check(
    "room: the whiteboard stays paper at night",
    /:root\[data-theme="dark"\]\s*\.lsn-board-wrap[\s\S]{0,200}background:\s*#fff/.test(lesson)
  );
  check(
    "room: the room has its own night values",
    /:root\[data-theme="dark"\]\s*\{[\s\S]{0,400}--lsn-paper:/.test(lesson)
  );
}

/* ---------- 5. the toggle actually toggles ---------- */
(async () => {
  const file = path.join(ROOT, "student/dashboard.html");
  const html = fs
    .readFileSync(file, "utf8")
    .replace(/<script src="[^"]*"><\/script>/g, "")
    .replace(/<link[^>]*>/g, "");

  function open(choice) {
    const dom = new JSDOM(html, {
      url: "http://localhost/student/dashboard.html",
      runScripts: "outside-only",
      pretendToBeVisual: true
    });
    const w = dom.window;
    if (choice) w.localStorage.setItem("pf-theme-v1", choice);
    /* a phone that is in dark mode, so "follow the phone" is observable */
    w.matchMedia = (q) => ({
      matches: /dark/.test(q),
      media: q,
      addEventListener() {},
      removeEventListener() {}
    });
    w.eval(themeJs);
    return w;
  }

  {
    const w = open("dark");
    check("toggle: a stored dark choice is on the document", w.document.documentElement.dataset.theme === "dark");
    check(
      "toggle: and it is marked in color-scheme for the browser",
      /dark/.test(w.document.documentElement.style.colorScheme)
    );
    w.document.body.innerHTML =
      '<button data-theme-btn aria-pressed="false"><svg><use href="#i-moon" /></svg></button>';
    w.eval("window.pfTheme.paint()");
    const b = w.document.querySelector("[data-theme-btn]");
    check(
      "toggle: the button says what it will do",
      /light/i.test(b.getAttribute("aria-label")),
      b.getAttribute("aria-label") || ""
    );
    check("toggle: pressed means dark is on", b.getAttribute("aria-pressed") === "true");
    b.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    check("toggle: a press switches to light", w.document.documentElement.dataset.theme === "light");
    check("toggle: and the choice is remembered", w.localStorage.getItem("pf-theme-v1") === "light");
    check("toggle: the phone setting cannot override a choice", w.document.documentElement.dataset.theme === "light");
  }

  {
    /* the whole point of this build: a dark phone must not produce a dark site */
    const w = open(null);
    check(
      "toggle: with no choice the page is light, even on a dark phone",
      w.document.documentElement.getAttribute("data-theme") === "light" &&
        !/dark/.test(w.document.documentElement.style.colorScheme)
    );
    check("toggle: and says so on the root element", w.document.documentElement.dataset.theme === "light");
    w.document.body.innerHTML = '<button data-theme-btn aria-pressed="false"></button>';
    w.eval("window.pfTheme.paint()");
    w.document.querySelector("[data-theme-btn]").dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
    check("toggle: the first press is a real choice", w.localStorage.getItem("pf-theme-v1") === "dark");
    check("toggle: and it holds against the phone", w.document.documentElement.dataset.theme === "dark");
    w.eval("window.pfTheme.set('light')");
    check("toggle: light is remembered too", w.localStorage.getItem("pf-theme-v1") === "light");
    w.eval("window.pfTheme.set('system')");
    check(
      "toggle: asking for the phone is treated as light, not as a guess",
      w.document.documentElement.dataset.theme === "light" &&
        w.localStorage.getItem("pf-theme-v1") === "system"
    );
  }

  /* a phone that is dark and has saved no choice has no data-theme attribute,
     so every night rule is written twice: once for the attribute, once inside
     the media query. tools/theme_mirror.py builds the second copy. */
  const themeCss = fs.readFileSync(path.join(ROOT, "assets/css/theme.css"), "utf8");
  const attrRules = (themeCss.match(/:root\[data-theme="dark"\]/g) || []).length;
  const mirrorStart = themeCss.indexOf("/* ===== system-dark mirror (generated) =====");
  const mirror = mirrorStart === -1 ? "" : themeCss.slice(mirrorStart);
  const mirroredRules = (mirror.match(/:root:not\(\[data-theme\]\)/g) || []).length;
  check("system dark: the mirror block exists", mirrorStart !== -1);
  check(
    "system dark: every night rule is mirrored for a phone with no choice saved",
    mirroredRules >= attrRules,
    `${attrRules} attribute rules, ${mirroredRules} mirrored`
  );
  let mirrorFresh = true;
  try {
    require("child_process").execFileSync("python3", [path.join(ROOT, "tools/theme_mirror.py"), "--check"], {
      stdio: "pipe"
    });
  } catch (e) {
    mirrorFresh = false;
  }
  check("system dark: the mirror is in step with the rules above it", mirrorFresh, "run python3 tools/theme_mirror.py");

  /* ---------- v35: the three step cards carry three colours ---------- */
  {
    const appCss = fs.readFileSync(path.join(ROOT, "assets/css/app.css"), "utf8");
    const indexHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    check(
      "steps: the homepage three steps use the coloured tiles",
      (indexHtml.match(/class="card step-tile step-tile-\d rv"/g) || []).length === 3,
      String((indexHtml.match(/step-tile-/g) || []).length)
    );
    const colours = ["#0e7357", "#c2410c", "#a86a09"].map((c) => appCss.indexOf("--step-c: " + c) > 0);
    check("steps: each tile declares its own hue", colours.every(Boolean), JSON.stringify(colours));
    check(
      "steps: the hue is carried by the edge, the numeral and the heading — not a slab behind the copy",
      appCss.indexOf(".step-tile::before") > 0 &&
        appCss.indexOf(".step-tile .stepnum") > 0 &&
        appCss.indexOf(".step-tile h3") > 0
    );
    /* the card still paints paper behind body copy, or the text loses contrast */
    const i = appCss.indexOf(".card.step-tile {");
    const block = appCss.slice(i, appCss.indexOf("}", i));
    check(
      "steps: the tint is a wash toward the card, so the paragraph keeps its contrast",
      /linear-gradient/.test(block) && /var\(--card\)/.test(block),
      block.slice(0, 120)
    );
    /* night: the same three hues, lifted, so the numeral is not a dark chip on a dark card */
    const dark = themeCss.slice(themeCss.indexOf(':root[data-theme="dark"] .card.step-tile'));
    check(
      "steps: night lifts all three hues",
      ["#17a276", "#e2703c", "#e0ab3a"].every((c) => dark.indexOf(c) > 0 && dark.indexOf(c) < 900),
      dark.slice(0, 200)
    );
  }

  /* ---------- v35: the phone pass ---------- */
  {
    const appCss = fs.readFileSync(path.join(ROOT, "assets/css/app.css"), "utf8");
    const phone = appCss.slice(appCss.indexOf("The phone pass"));
    check("phone: the pass is the last block in the stylesheet, so it wins", appCss.lastIndexOf("The phone pass") > appCss.length - 8000);
    check(
      "phone: the quiz stage row finally has a layout",
      /\.stage-where \{[^}]*display: flex/.test(appCss),
      "no .stage-where rule"
    );
    check(
      "phone: a single role card takes the whole row",
      /#suRoles \.role-card:only-child/.test(phone)
    );
    check(
      "phone: stat cards are two-up instead of one per screen",
      /\.g4:has\(> \.kpi\)/.test(phone)
    );
    check(
      "phone: a long sideways tab strip fades instead of cutting a word in half",
      /mask-image: linear-gradient/.test(phone) && /\.ac-tabs,/.test(phone)
    );
    check(
      "phone: the tutor strip is a two-column grid, so no section hides behind a swipe",
      /\.ts-tabs \{\s*\n\s*display: grid;\s*\n\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/.test(appCss),
      "the sixth section was cut off the right edge"
    );
    check(
      "phone: and the fade does not dim a wrapped pill",
      !/\.ts-tabs,\s*\n\s*\.tabs\.scroll-x/.test(appCss)
    );
    check(
      "phone: a checkbox is a thumb wide",
      /input\[type="checkbox"\]/.test(phone) && /width: 24px/.test(phone)
    );
    check(
      "phone: inputs are 16px, so iOS does not zoom the page on focus",
      /input\.input,\s*select\.input,\s*textarea\.input \{\s*font-size: 16px/.test(phone)
    );
    /* the flush-to-the-glass bug: `container section-sm` had lost its side padding */
    const styleCss = fs.readFileSync(path.join(ROOT, "assets/css/style.css"), "utf8");
    check(
      "phone: a band that is both a container and a section keeps its side padding",
      /\.container\.section-sm,\s*\.container\.section \{/.test(styleCss)
    );
    check(
      "phone: and on a phone that padding is the same 16px as everywhere else",
      /\.container\.section-sm,\s*\.container\.section \{\s*padding-left: 16px/.test(phone)
    );
    check(
      "phone: the hero headline keeps its full stop with the phrase",
      /class="nowrap"><em>clear path<\/em>\./.test(fs.readFileSync(path.join(ROOT, "index.html"), "utf8"))
    );
  }

  /* ---------- v43: a page that has to move under a finger ---------- */
  {
    const appCss = fs.readFileSync(path.join(ROOT, "assets/css/app.css"), "utf8");
    const styleCss = fs.readFileSync(path.join(ROOT, "assets/css/style.css"), "utf8");
    const phone = appCss.slice(appCss.indexOf("@media (max-width: 720px)"));
    check(
      "phone: the page is never turned into a scroll box by clipping its width",
      !/html,\s*\n\s*body\s*\{\s*\n\s*overflow-x:\s*hidden/.test(appCss),
      "overflow-x: hidden on html/body stops a phone scrolling"
    );
    check(
      "phone: sideways overflow is cut with `clip`, which makes no scroll box",
      /html,\s*\n\s*body\s*\{\s*\n(?:[^}]*\n)?\s*overflow-x:\s*clip;/.test(phone),
      phone.slice(0, 120)
    );
    check(
      "phone: and an older browser is left scrolling rather than stuck",
      /@supports not \(overflow-x: clip\)\s*\{[^}]*overflow-x:\s*visible/.test(phone),
      "no @supports fallback"
    );
    /* the pull-to-refresh suppressor belongs on the root, where it cannot eat a
       gesture aimed at the page */
    check(
      "phone: overscroll is still tamed, but not by a box the swipe dies in",
      /body \{[^}]*overscroll-behavior-y: none/.test(styleCss) && !/html \{[^}]*overscroll-behavior/.test(styleCss)
    );
  }


  /* ---------- v35: what the screenshots said ---------- */
  {
    const appCss = fs.readFileSync(path.join(ROOT, "assets/css/app.css"), "utf8");
    const lessonCss = fs.readFileSync(path.join(ROOT, "assets/css/lesson.css"), "utf8");
    const liveui = fs.readFileSync(path.join(ROOT, "assets/js/lesson/liveui.js"), "utf8");

    /* the self view is a child of the canvas, so the canvas is what it must be
       positioned against: the panel column used to be relative instead, and the
       tile landed on top of the chat tabs */
    check(
      "room: the self view is anchored to the canvas, not the chat panel",
      /\.lsn-live\[data-view="split"\] \.lsn-rail,[\s\S]{0,120}position: static;/.test(lessonCss) &&
        !/\.lsn-live\[data-view="split"\] \.lsn-rail,[\s\S]{0,200}position: relative;/.test(lessonCss)
    );

    /* on a phone the three tabs are the only layout control, so they have to win */
    check(
      "room: the phone's Board tab shows the board",
      /\.lsn-live\.is-board\[data-view="gallery"\] \.lsn-canvas > \.lsn-board-wrap \{[^}]*display: flex/.test(lessonCss),
      "is-board had no rule, so the gallery hid the board"
    );
    check(
      "room: and it keeps the picture as a strip instead of a second face",
      /\.lsn-live\.is-board[^{]*#mainVideoBox \{[^}]*grid-row: 1/.test(lessonCss && lessonCss.slice(-9000))
    );
    check(
      "room: the phone's Chat and Notes tabs take the stage",
      /\.lsn-live\.is-chat \.lsn-canvas,\s*\n\s*\.lsn-live\.is-notes \.lsn-canvas \{\s*\n\s*display: none;/.test(lessonCss) &&
        /\.lsn-live\.is-chat \.lsn-rail,[\s\S]{0,160}grid-row: 1 \/ -1/.test(lessonCss)
    );

    /* the room can ask the browser to drop its own bars, on the one screen where
       they cost a third of the height */
    check(
      "room: full screen asks the browser, and degrades when it says no",
      /function roomFullscreen\(want\)/.test(liveui) && /requestFullscreen/.test(liveui) && /catch/.test(liveui)
    );
    check("room: the full screen state keeps the room at the window's height", /\.lsn-live:fullscreen/.test(lessonCss));

    /* messages, then the faces, then the composer — in that order, because the
       pane is a column now and not a block box that ignored margin-top: auto */
    check(
      "room: the chat pane orders messages, faces, composer",
      /#paneChat\.is-on \{[^}]*flex-direction: column/.test(lessonCss) &&
        /#chatList \{[^}]*flex: 1 1 auto/.test(lessonCss) &&
        /\.lsn-live \.lsn-railvideo \{[^}]*position: static/.test(lessonCss)
    );

    /* the app shell */
    const navRules = appCss.match(/\.bottom-nav \{[^}]*\}/g) || [];
    check(
      "phone: the bottom nav is opaque, so the page cannot read as a second nav",
      navRules.length > 0 &&
        navRules.some((r) => /background: var\(--card\)/.test(r)) &&
        !navRules.some((r) => /rgba\(255, 255, 255, 0\.9/.test(r)),
      navRules.join(" ")
    );
    /* the drawer owns the whole screen above the nav, and the Safety centre /
       Sign out block is the last row on the bottom edge — not a card floating
       in a gap with its right-hand text clipped */
    check(
      "phone: the drawer sits above the nav and its account block owns the bottom edge",
      /z-index: 80;/.test(appCss) &&
        /\.side-foot \{[^}]*margin-top: auto/.test(appCss) &&
        /padding-bottom: calc\(10px \+ var\(--safe-b\)\)/.test(appCss),
      "no reserved strip under the drawer, foot pinned"
    );

    /* installable: the only honest way to lose a phone browser's bars */
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
    check("install: the manifest opens without browser chrome", /standalone|fullscreen|minimal-ui/.test(manifest.display));
    const missing = pages().filter((p) => {
      const html = fs.readFileSync(p, "utf8");
      return !/name="mobile-web-app-capable"/.test(html) || !/rel="manifest"/.test(html);
    });
    check("install: every page can be added to a home screen", missing.length === 0, missing.join(", "));
  }


  const failed = results.filter((r) => !r.ok);
  results.forEach((r) =>
    console.log((r.ok ? "  ok   " : "  FAIL ") + r.name + (r.ok || !r.extra ? "" : "  →  " + r.extra))
  );
  console.log(
    "\n" +
      (failed.length ? `✗ ${failed.length} failed of ${results.length}` : `✓ all ${results.length} theme checks passed`)
  );
  process.exit(failed.length ? 1 : 0);
})();
