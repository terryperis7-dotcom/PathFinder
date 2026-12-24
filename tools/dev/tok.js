const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.addInitScript(() => { if (!sessionStorage.getItem("s")) { sessionStorage.setItem("s","1"); localStorage.setItem("pf-theme-v1","dark"); } });
  await p.goto("http://localhost:8080/student/dashboard.html");
  await p.waitForTimeout(800);
  console.log(await p.evaluate(() => {
    const h = document.querySelector(".snav h5");
    const cs = getComputedStyle(h);
    const root = getComputedStyle(document.documentElement);
    return {
      theme: document.documentElement.getAttribute("data-theme"),
      color: cs.color,
      token: root.getPropertyValue("--muted-5").trim(),
      themeTok: root.getPropertyValue("--muted").trim(),
      sheetCount: document.styleSheets.length
    };
  }));
  await b.close();
})();
