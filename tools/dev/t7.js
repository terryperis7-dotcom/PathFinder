const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 950 } });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  const STU = { id: "11111111-1111-4111-8111-111111111111", role: "student", name: "Achieng Otieno", email: "achieng@pathfinder.test" };
  await p.addInitScript((sess) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("pf-session-v1", JSON.stringify(sess));
    localStorage.setItem("pf-accounts-v1", JSON.stringify([{ ...sess, demo: false, salt: "x", hash: "y" }]));
    localStorage.setItem("pf-state-v1", JSON.stringify({ grades: { English: "B+", Mathematics: "C+" }, assessments: [{ subj: "Mathematics", score: 58, date: "2026-09-12" }] }));
  }, STU);
  await p.goto("http://localhost:8080/student/tracker.html");
  await p.waitForTimeout(900);
  const [popup] = await Promise.all([ctx.waitForEvent("page"), p.click("#csvExport")]);
  await popup.waitForLoadState("domcontentloaded");
  await popup.emulateMedia({ media: "print" });
  await popup.screenshot({ path: "previews/v33-pdf.png", fullPage: true });
  console.log("title:", await popup.title());
  await b.close();
})();
