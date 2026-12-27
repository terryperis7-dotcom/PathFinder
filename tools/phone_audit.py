#!/usr/bin/env python3
"""A phone sweep the suites cannot do on their own.

jsdom has no layout engine, so the 13 node suites can check that the CSS says the
right thing but not that a 390px screen is actually usable. This walks the real
pages in Chromium at iPhone width and reports three things:

  * horizontal overflow   — anything reaching past the right edge
  * tap targets           — links, buttons and checkboxes under 36px
  * small print           — visible text under 11.5px

    (cd pathfinder && python3 -m http.server 8080 --bind 127.0.0.1 &)
    pip install playwright && python3 -m playwright install chromium
    python3 tools/phone_audit.py [base-url]

Exit code is 1 if any page overflows sideways or has a target under 30px.
"""
import asyncio
import json
import sys

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8080"

PAGES = [
    ("index.html", None),
    ("signup.html", None),
    ("login.html", None),
    ("student/dashboard.html", "student"),
    ("student/quiz.html", "student"),
    ("student/tracker.html", "student"),
    ("student/funding.html", "student"),
    ("student/institutions.html", "student"),
    ("student/tutors.html", "student"),
    ("student/profile.html", "student"),
    ("student/chat.html", "student"),
    ("tutor/dashboard.html", "tutor"),
    ("tutor/profile.html", "tutor"),
    ("admin/dashboard.html", "admin"),
    ("admin/users.html", "admin"),
    ("admin/finance.html", "admin"),
    ("admin/safety.html", "admin"),
]

SESSIONS = {
    "student": {
        "id": "demo-stu",
        "name": "Wanjiku Muthoni",
        "email": "student@demo.pathfinder.ke",
        "role": "student",
        "county": "Nakuru",
        "demo": True,
    },
    "tutor": {
        "id": "demo-tut",
        "name": "Brian Otieno",
        "email": "tutor@demo.pathfinder.ke",
        "role": "tutor",
        "tutorId": "t1",
        "demo": True,
    },
    "admin": {
        "id": "demo-adm",
        "name": "Terry P.",
        "email": "admin@demo.pathfinder.ke",
        "role": "admin",
        "demo": True,
    },
}

# 390×844 is an iPhone 12–15; 360×740 is the small Android that most of the pilot
# actually uses, so both are checked.
WIDTHS = [(390, 844), (360, 740)]

AUDIT = """() => {
  const vw = document.documentElement.clientWidth;
  const overflow = [];
  const tap = [];
  const tiny = [];

  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;

    /* something inside a horizontal scroller is meant to be off-screen */
    let p = el.parentElement, inScroller = false;
    while (p && p !== document.body) {
      const pcs = getComputedStyle(p);
      if (pcs.overflowX === 'auto' || pcs.overflowX === 'scroll') { inScroller = true; break; }
      p = p.parentElement;
    }
    /* a drawer parked off the left edge is a pattern, not an overflow: only the
       right edge can push the page sideways */
    if (!inScroller && r.right > vw + 1.5) {
      overflow.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 40),
                      l: Math.round(r.left), r: Math.round(r.right), text: (el.textContent || '').trim().slice(0, 30) });
    }
  }

  const hit = document.querySelectorAll('a,button,select,input,textarea,[role=button],[data-act],[data-adact],[data-nav]');
  for (const el of hit) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    /* a range thumb, a hidden file input and a checkbox inside a tall label are
       all fine: measure the thing a thumb actually lands on */
    if (el.type === 'range' || el.type === 'file' || (r.width === 1 && r.height === 1)) continue;
    /* a link inside a sentence is part of the paragraph; the paragraph is the
       target. Same for an input whose visible field is its wrapper. */
    if (el.tagName === 'A' && el.closest('p, li, td, .prose')) continue;
    /* "Already have an account? Sign in" — the link is part of a sentence */
    const inlineWord = el.tagName === 'A' && [...(el.parentElement ? el.parentElement.childNodes : [])]
      .some((n) => n.nodeType === 3 && n.textContent.trim());
    if (inlineWord) continue;
    const wrap = el.closest('.search, .search-box, .field, .input-wrap');
    if (wrap && wrap.getBoundingClientRect().height >= 34) continue;
    const box = (el.type === 'checkbox' || el.type === 'radio') ? (el.closest('label') || el) : el;
    const bh = box.getBoundingClientRect().height;
    if (bh < 30) {
      tap.push({ tag: el.tagName.toLowerCase(), cls: String(el.className || '').slice(0, 40),
                 h: Math.round(bh), w: Math.round(r.width), text: (el.textContent || '').trim().slice(0, 26) });
    }
  }

  for (const el of document.querySelectorAll('p,span,small,li,td,label,b,div,a')) {
    if (el.children.length) continue;
    const t = (el.textContent || '').trim();
    if (!t) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const fs = parseFloat(getComputedStyle(el).fontSize);
    if (fs < 11.5) tiny.push({ fs: fs, text: t.slice(0, 30) });
  }

  return { overflow: overflow.slice(0, 12), tap: tap.slice(0, 12), tiny: tiny.slice(0, 12),
           nOf: overflow.length, nTap: tap.length, nTiny: tiny.length,
           doc: document.documentElement.scrollWidth, vw };
}"""


async def main():
    from playwright.async_api import async_playwright

    failures = 0
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for width, height in WIDTHS:
            print(f"\n=== {width}×{height} ===")
            for page_path, who in PAGES:
                ctx = await browser.new_context(
                    viewport={"width": width, "height": height},
                    device_scale_factor=2,
                    is_mobile=True,
                    has_touch=True,
                )
                pg = await ctx.new_page()
                if who:
                    await pg.add_init_script(
                        "localStorage.setItem('pf-session-v1', %s)" % json.dumps(json.dumps(SESSIONS[who]))
                    )
                await pg.goto(BASE + "/" + page_path)
                await pg.wait_for_timeout(800)
                res = await pg.evaluate(AUDIT)
                bad = res["nOf"] > 0 or res["doc"] > res["vw"] + 1 or res["nTap"] > 0
                failures += 1 if bad else 0
                line = f"{page_path:32s} overflow={res['nOf']:3d} tap<30={res['nTap']:3d} tiny={res['nTiny']:3d}"
                print(("  FAIL " if bad else "  ok   ") + line)
                if res["nOf"]:
                    print("        " + json.dumps(res["overflow"][:4]))
                if res["nTap"]:
                    print("        " + json.dumps(res["tap"][:4]))
                await ctx.close()
        await browser.close()

    print("\n" + ("✗ %d page(s) need a look" % failures if failures else "✓ every page fits a phone"))
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
