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
  await p.waitForTimeout(1500);
  const join = await p.$("#joinBtn"); if (join) { await join.click(); await p.waitForTimeout(1200); }
  console.log(JSON.stringify(await p.evaluate(() => {
    const c = document.querySelector("#liveCanvas"), s = getComputedStyle(c);
    const st = document.querySelector(".lsn-stage");
    return {
      canvas: { w: s.width, maxW: s.maxWidth, height: s.height, justifySelf: s.justifySelf, justifyItems: s.justifyItems, placeSelf: s.placeSelf, gridCols: s.gridTemplateColumns, box: c.getBoundingClientRect().width },
      stage: { gridCols: getComputedStyle(st).gridTemplateColumns, justify: getComputedStyle(st).justifyContent, gap: getComputedStyle(st).columnGap },
      html: st.className
    };
  }), null, 1));
  await b.close();
})();
