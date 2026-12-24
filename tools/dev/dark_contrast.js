const { chromium } = require("playwright");
const PAGES = process.argv.slice(2);
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
  /* ROLE=tutor|admin signs in as that role: a page you are locked out of has no
     text to measure, so the sweep would pass without testing anything */
  const ROLE = process.env.ROLE || "student";
  const SESS = {
    student: { id: "demo-stu", name: "Wanjiku Muthoni", role: "student", county: "Nakuru", demo: true },
    tutor: { id: "demo-tut", name: "Brian Otieno", role: "tutor", county: "Nairobi", demo: true },
    admin: { id: "demo-adm", name: "Achieng Odhiambo", role: "admin", demo: true }
  }[ROLE];
  await p.addInitScript((sess) => {
    if (sessionStorage.getItem("s")) return;
    sessionStorage.setItem("s", "1");
    localStorage.setItem("pf-theme-v1", "dark");
    localStorage.setItem("pf-session-v1", JSON.stringify(sess));
    localStorage.setItem("pf-state-v1", JSON.stringify({
      onboarding: { [sess.id]: { done: true, completed: true, signed: { name: "W", ts: 1, version: 1 }, docsRead: ["a","b","c"], dob: "2009-04-02" } },
      grades: { English: "B+" }
    }));
  }, SESS);
  for (const url of PAGES) {
    await p.goto("http://localhost:8080/" + url);
    await p.waitForTimeout(1200);
    const bad = await p.evaluate(() => {
      /* Chrome serialises a color-mix() as color(srgb 0.1 0.2 0.3 / a), with
         0–1 channels. Read that form as 0–255 so it is measured, not skipped. */
      const units = (c) => {
        if (/^color\(/i.test(c)) {
          const m = c.match(/[\d.]+/g);
          if (!m) return null;
          const v = m.slice(0, 4).map(Number);
          return [Math.round(v[0] * 255), Math.round(v[1] * 255), Math.round(v[2] * 255), m[3] === undefined ? 1 : v[3]];
        }
        const m = c.match(/[\d.]+/g);
        if (!m) return null;
        return [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]];
      };
      const lum = (c) => {
        const m = units(c);
        if (!m) return null;
        const [r, g, b, a] = m;
        if (a === 0) return null;
        const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const parse = units;
      const over = (top, bot) => {
        const a = top[3];
        return [ Math.round(top[0]*a + bot[0]*(1-a)), Math.round(top[1]*a + bot[1]*(1-a)), Math.round(top[2]*a + bot[2]*(1-a)), 1 ];
      };
      const bgOf = (el) => {
        const layers = [];
        let n = el;
        while (n && n !== document.documentElement) {
          const st2 = getComputedStyle(n);
          if (/gradient|url\(/.test(st2.backgroundImage || "")) return null;
          const c = parse(st2.backgroundColor);
          if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; }
          n = n.parentElement;
        }
        let base = [15, 16, 19, 1];
        const b = parse(getComputedStyle(document.body).backgroundColor);
        if (b && b[3] > 0) base = b;
        let out = base;
        for (let i = layers.length - 1; i >= 0; i--) out = over(layers[i], out);
        const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(out[0]) + 0.7152 * f(out[1]) + 0.0722 * f(out[2]);
      };
      const out = [];
      const walk = document.querySelectorAll("body *");
      for (const el of walk) {
        if (el.children.length && el.textContent.trim().length > 60) continue;
        const own = Array.from(el.childNodes)
          .filter((n) => n.nodeType === 3)
          .map((n) => n.textContent.trim())
          .filter(Boolean)
          .join(" ");
        if (!own || own.length < 2) continue;
        const st = getComputedStyle(el);
        if (st.visibility === "hidden" || st.display === "none" || +st.opacity < 0.35) continue;
        /* a gradient or an image behind the text: the colour we can read is not
           the colour the reader sees, so skip rather than report a false alarm */
        let g = false;
        for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
          const s2 = getComputedStyle(n);
          if (/gradient|url\(/.test(s2.backgroundImage || "")) { g = true; break; }
          const l2 = s2.backgroundColor.match(/[\d.]+/g);
          if (l2 && l2[3] !== undefined && Number(l2[3]) > 0) break;
        }
        if (g) continue;
        if (!document.querySelector(".x-only")) {}
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const fg = lum(st.color);
        const bg = bgOf(el);
        /* an unmeasurable plate (a gradient or a photograph behind the text)
           cannot be judged, so it is skipped rather than reported with a
           ratio computed against nothing */
        if (fg === null || bg === null) continue;
        const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
        if (ratio < 3) out.push({ t: own.slice(0, 40), c: st.color, bg: st.backgroundColor, r: Math.round(ratio * 10) / 10, cls: (el.className || "").toString().slice(0, 40) });
      }
      /* a second, blunter check: at night there should be no large solid plate
         that is still nearly white. This catches the hero banners and money
         tiles whose text colour is a token and whose background was a literal,
         which the ratio walk skips whenever a gradient is involved. */
      const plates = [];
      for (const el of document.querySelectorAll("body *")) {
        const st3 = getComputedStyle(el);
        const u = units(st3.backgroundColor);
        if (!u || u[3] < 0.5) continue;
        if ((u[0] + u[1] + u[2]) / 3 < 190) continue;
        const r3 = el.getBoundingClientRect();
        if (r3.width < 80 || r3.height < 22) continue;
        plates.push({
          cls: (el.className || "").toString().slice(0, 48),
          tag: el.tagName,
          bg: st3.backgroundColor,
          w: Math.round(r3.width),
          h: Math.round(r3.height)
        });
        if (plates.length >= 10) break;
      }
      return { bad: out.slice(0, 12), plates };
    });
    const clean = !bad.bad.length && !bad.plates.length;
    console.log(url, clean ? "ok" : JSON.stringify(bad.bad.length ? bad : { plates: bad.plates }, null, 1));
  }
  await b.close();
})();
