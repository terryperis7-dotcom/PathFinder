const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 950 } });
  const errs = [];
  p.on("pageerror", (e) => errs.push(e.message));
  const STU = { id: "11111111-1111-4111-8111-111111111111", role: "student", name: "Achieng O.", email: "a@x.test" };
  await p.addInitScript((sess) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("pf-session-v1", JSON.stringify(sess));
    localStorage.setItem("pf-accounts-v1", JSON.stringify([{ ...sess, demo: false, salt: "x", hash: "y" }]));
    localStorage.setItem("pf-state-v1", JSON.stringify({ showDemoDirectory: true }));
  }, STU);
  await p.goto("http://localhost:8080/student/checkout.html");
  await p.waitForTimeout(1100);
  console.log("test card:", await p.isVisible("#payTestCard"));
  await p.fill("#payTestPhone", "0712345678");
  await p.click("#payTestGo");
  await p.waitForTimeout(1600);
  console.log("out:", (await p.textContent("#payTestOut")).slice(0, 120));
  console.log("errors:", errs);
  await b.close();
})();
