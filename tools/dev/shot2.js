const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 950 } });
  p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  const STU = { id: "11111111-1111-4111-8111-111111111111", role: "student", name: "Achieng Otieno", email: "achieng@pathfinder.test" };
  await p.addInitScript((sess) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("pf-session-v1", JSON.stringify(sess));
    localStorage.setItem("pf-accounts-v1", JSON.stringify([{ ...sess, demo: false, salt: "x", hash: "y" }]));
  }, STU);
  await p.goto("http://localhost:8080/student/funding.html");
  await p.waitForTimeout(1200);
  await p.evaluate(() => document.querySelector("#loanList").scrollIntoView({ block: "center" }));
  await p.waitForTimeout(500);
  await p.screenshot({ path: "previews/v33-funding-cards.png" });
  await b.close();
})();
