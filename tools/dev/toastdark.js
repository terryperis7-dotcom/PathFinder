const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 800 } });
  const STU = { id: "demo-stu", name: "Wanjiku Muthoni", role: "student", county: "Nakuru", demo: true };
  await p.addInitScript((sess) => {
    if (sessionStorage.getItem("s")) return;
    sessionStorage.setItem("s", "1");
    localStorage.setItem("pf-theme-v1", "dark");
    localStorage.setItem("pf-session-v1", JSON.stringify(sess));
    localStorage.setItem("pf-state-v1", JSON.stringify({ onboarding: { "demo-stu": { done: true, completed: true, signed: { name: "W", ts: 1, version: 1 }, docsRead: ["a","b","c"], dob: "2009-04-02" } } }));
  }, STU);
  await p.goto("http://localhost:8080/student/dashboard.html");
  await p.waitForTimeout(900);
  await p.evaluate(() => toast("Signed in as Brian Otieno (DEMO tutor)", "i-check"));
  await p.waitForTimeout(400);
  const t = await p.evaluate(() => {
    const el = document.querySelector(".toast");
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { color: cs.color, bg: cs.backgroundColor, text: el.textContent.trim().slice(0, 40) };
  });
  console.log("toast:", t);
  await p.screenshot({ path: "previews/dark-toast.png", clip: { x: 250, y: 600, width: 700, height: 160 } });
  await b.close();
})();
