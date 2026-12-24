const { chromium } = require("playwright");
const W = Number(process.env.W) || 1546, H = Number(process.env.H) || 643;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: W, height: H } });
  await p.addInitScript(() => {
    if (sessionStorage.getItem("s")) return;
    sessionStorage.setItem("s", "1");
    localStorage.setItem("pf-session-v1", JSON.stringify({ id: "demo-stu", name: "Wanjiku", role: "student", county: "Nakuru", demo: true }));
    localStorage.setItem("pf-state-v1", JSON.stringify({ bookings: [{ id: 7, tutorId: "t1", subject: "Chemistry", slot: "Sat 9–11", status: "Confirmed", ts: Date.now(), learner: "Wanjiku", mine: true }], onboarding: { "demo-stu": { done: true, completed: true, signed: { name: "W", ts: 1, version: 1 }, docsRead: ["a"] } } }));
  });
  await p.goto("http://localhost:8080/lesson/index.html?b=7");
  await p.waitForTimeout(1500);
  const join = await p.$("#joinBtn"); if (join) { await join.click(); await p.waitForTimeout(1200); }
  const out = await p.evaluate(() => {
    const pick = [".lsn-live", ".lsn-stage", "#liveCanvas", ".lsn-rail", ".lsn-panel", ".lsn-dock", ".lsn-notice", ".lsn-video-main", "#mainVideoBox", ".lsn-gallery"];
    const res = {};
    for (const sel of pick) {
      const el = document.querySelector(sel);
      if (!el) { res[sel] = null; continue; }
      const s = getComputedStyle(el), r = el.getBoundingClientRect();
      res[sel] = { box: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)], pad: s.padding, mar: s.margin, minH: s.minHeight, maxH: s.maxHeight, gap: s.gap, rows: s.gridTemplateRows, cols: s.gridTemplateColumns, display: s.display, alignContent: s.alignContent, overflow: s.overflow };
    }
    return res;
  });
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})();
