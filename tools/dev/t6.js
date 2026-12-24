const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  const TUT = { id: "22222222-2222-4222-8222-222222222222", role: "tutor", name: "Terry Kimani", email: "terry@pathfinder.test" };
  await p.addInitScript((sess) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("pf-session-v1", JSON.stringify(sess));
    localStorage.setItem("pf-state-v1", JSON.stringify({ tutorApp: "approved", tutorSlots: {} }));
    localStorage.setItem("pf-accounts-v1", JSON.stringify([{ ...sess, demo: false, salt: "x", hash: "y" }]));
  }, TUT);
  await p.goto("http://localhost:8080/tutor/schedule.html");
  await p.waitForTimeout(900);
  await p.click('[data-cell="Mon|10 AM–12"]');
  await p.waitForTimeout(400);
  console.log("stored:", await p.evaluate(() => JSON.parse(localStorage.getItem("pf-state-v1")).tutorSlots));
  await p.reload();
  await p.waitForTimeout(900);
  console.log("still stored:", await p.evaluate(() => JSON.parse(localStorage.getItem("pf-state-v1")).tutorSlots));
  console.log("ls key list:", await p.evaluate(() => Object.keys(localStorage)));
  console.log("prof key:", await p.evaluate(() => localStorage.getItem("pf-prof-v1")));
  await b.close();
})();
