const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: Number(process.env.W) || 1546, height: Number(process.env.H) || 643 } });
  await p.addInitScript(() => {
    if (sessionStorage.getItem("s")) return;
    sessionStorage.setItem("s", "1");
    localStorage.setItem("pf-session-v1", JSON.stringify({ id: "demo-stu", name: "Wanjiku", role: "student", county: "Nakuru", demo: true }));
    localStorage.setItem("pf-state-v1", JSON.stringify({ bookings: [{ id: 7, tutorId: "t1", subject: "Chemistry", slot: "Sat 9–11", status: "Confirmed", ts: Date.now(), learner: "Wanjiku", mine: true }], onboarding: { "demo-stu": { done: true, completed: true, signed: { name: "W", ts: 1, version: 1 }, docsRead: ["a"] } } }));
  });
  await p.goto("http://localhost:8080/lesson/index.html?b=7");
  await p.waitForTimeout(1400);
  const join = await p.$("#joinBtn"); if (join) { await join.click(); await p.waitForTimeout(1200); }
  console.log(JSON.stringify(await p.evaluate(() => {
    const d = document.querySelector(".lsn-dock");
    const s = getComputedStyle(d);
    return {
      dock: [d.getBoundingClientRect().y, d.getBoundingClientRect().height],
      pad: s.padding, align: s.alignItems, gap: s.gap, dir: s.flexDirection, wrap: s.flexWrap,
      kids: [...d.children].map((n) => ({ cls: n.className.toString().slice(0, 26), yy: Math.round(n.getBoundingClientRect().y), hh: Math.round(n.getBoundingClientRect().height), mt: getComputedStyle(n).marginTop, mb: getComputedStyle(n).marginBottom }))
    };
  }), null, 1));
  await b.close();
})();
