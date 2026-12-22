/* Funding hub: HEF bands 1–5, a fee simulator, an application checklist, HELB
   loans, scholarships and the questions people actually ask.

   The simulator is arithmetic on the published band split, nothing more: it
   multiplies the tuition you type by the share the band publishes, and shows
   the upkeep as a separate loan line. It never pretends to be an award letter,
   and it says so under the result. */
const BAND_TONE = ["rose", "peach", "amber", "sky", "lav"];
function bandSplitPct(split) {
  const m = String(split || "").match(/(\d+)\s*%?\s*scholarship/i);
  if (m) return Math.max(0, Math.min(100, Number(m[1])));
  const l = String(split || "").match(/(\d+)\s*%\s*loan/i);
  return l ? Math.max(0, Math.min(100, 100 - Number(l[1]))) : 0;
}
const kes = (n) => "KES " + Math.round(n).toLocaleString("en-KE");

function bandCardHTML(b, i) {
  const pct = bandSplitPct(b.split);
  const tone = BAND_TONE[i % BAND_TONE.length];
  return `<article class="band-card tone-${tone}">
    <div class="band-top"><span class="band-n">B${i + 1}</span><span class="band-tag">${esc(b.tag)}</span></div>
    <h3 class="band-title">${esc(b.b)}</h3>
    <div class="band-bar" role="img" aria-label="${pct}% scholarship, ${100 - pct}% loan">
      <i class="s" style="width:${pct}%"></i><i class="l" style="width:${100 - pct}%"></i>
    </div>
    <div class="band-legend"><span><i class="s"></i>${pct}% scholarship</span><span><i class="l"></i>${100 - pct}% loan</span></div>
    <p class="band-d">${esc(b.d)}</p>
    <a class="band-go" href="https://www.hef.co.ke" target="_blank" rel="noopener">Apply on hef.co.ke ${ic("i-ext", "sm")}</a>
  </article>`;
}

/* ---------- the five bands as one comparison ---------- */
function fundTableHTML() {
  return `<div class="table-scroll"><table class="tbl" style="min-width:620px">
    <thead><tr><th>Band</th><th>Who it is for</th><th>Scholarship</th><th>Loan</th><th>What it means</th></tr></thead>
    <tbody>${PF_FUNDS.map((b, i) => {
      const pct = bandSplitPct(b.split);
      return `<tr>
        <td><b style="font-family:var(--font-d);color:var(--pine3)">B${i + 1}</b></td>
        <td>${esc(b.tag)}</td>
        <td><span class="chip ${pct >= 50 ? "green" : ""}">${pct}%</span></td>
        <td><span class="chip ${100 - pct >= 50 ? "amber" : ""}">${100 - pct}%</span></td>
        <td class="small muted">${esc(b.d)}</td>
      </tr>`;
    }).join("")}</tbody></table></div>
    <p class="tiny muted" style="margin-top:10px">The band is set by HEF from the household data you submit, not chosen by you. The percentages are indicative and the actual split is published each cycle.</p>`;
}

/* ---------- the fee and upkeep simulator ---------- */
function fundCalcHTML() {
  const band = S.hefBand || 3;
  return `<div class="grid g2" style="align-items:start">
    <div>
      <label class="flab" for="fcTuition">Tuition for one year (KES)</label>
      <input class="input" id="fcTuition" type="number" min="0" step="1000" inputmode="numeric" value="${S.hefTuition || 60000}">
      <label class="flab" for="fcUpkeep" style="margin-top:12px">Upkeep for one year (KES)</label>
      <input class="input" id="fcUpkeep" type="number" min="0" step="1000" inputmode="numeric" value="${S.hefUpkeep || 60000}">
      <label class="flab" for="fcBand" style="margin-top:12px">Band</label>
      <select class="input" id="fcBand">
        ${PF_FUNDS.map((b, i) => `<option value="${i + 1}"${band === i + 1 ? " selected" : ""}>B${i + 1} · ${esc(b.tag)}</option>`).join("")}
      </select>
      <p class="tiny muted" style="margin-top:10px">Type the figures from your admission letter. Nothing is sent anywhere.</p>
    </div>
    <div class="fc-out" id="fcOut"></div>
  </div>`;
}

function fundPaint() {
  const out = $("#fcOut");
  if (!out) return;
  const band = S.hefBand || 3;
  const f = PF_FUNDS[band - 1] || PF_FUNDS[2];
  const pct = bandSplitPct(f.split);
  const tuition = Math.max(0, +S.hefTuition || 0);
  const upkeep = Math.max(0, +S.hefUpkeep || 0);
  const scholarship = (tuition * pct) / 100;
  const tuitionLoan = tuition - scholarship;
  out.innerHTML = `
    <div class="fc-head"><span class="chip lav">B${band} · ${esc(f.tag)}</span><span class="tiny muted">${pct}% scholarship</span></div>
    <div class="fc-line"><span>Government scholarship covers</span><b>${kes(scholarship)}</b></div>
    <div class="fc-line"><span>Loan for the balance of tuition</span><b>${kes(tuitionLoan)}</b></div>
    <div class="fc-line"><span>Loan for upkeep</span><b>${kes(upkeep)}</b></div>
    <div class="fc-line total"><span>You would repay</span><b>${kes(tuitionLoan + upkeep)}</b></div>
    <p class="tiny muted" style="margin-top:10px">Straight arithmetic on the band's published split: scholarship = tuition × ${pct}%, and the upkeep is shown as a loan because that is how HELB reports it. It is not an award letter and it ignores the household means test.</p>
    <button class="btn btn-line btn-sm" id="fcSave" style="margin-top:10px">${ic("i-download", "sm")} Keep this estimate</button>`;
  const btn = $("#fcSave");
  if (btn)
    btn.addEventListener("click", () => {
      S.hefEstimate = { band, tuition, upkeep, scholarship, tuitionLoan, upkeep, ts: Date.now() };
      save();
      toast("Estimate kept on this device", "i-check");
    });
}

function fundWireCalc() {
  /* the inputs are the source of truth on first paint: S only carries what the
     learner has actually typed */
  S.hefTuition = Math.max(0, +$("#fcTuition").value || 0);
  S.hefUpkeep = Math.max(0, +$("#fcUpkeep").value || 0);
  S.hefBand = +$("#fcBand").value || 3;
  save();
  ["fcTuition", "fcUpkeep", "fcBand"].forEach((id) => {
    const el = $("#" + id);
    if (!el) return;
    el.addEventListener("input", () => {
      S.hefTuition = Math.max(0, +$("#fcTuition").value || 0);
      S.hefUpkeep = Math.max(0, +$("#fcUpkeep").value || 0);
      S.hefBand = +$("#fcBand").value || 3;
      save();
      fundPaint();
    });
  });
  fundPaint();
}

/* ---------- the checklist ---------- */
const FUND_CHECK = [
  { k: "index", t: "KCSE index number and year", d: "Printed on your result slip — the number KUCCPS matches you by." },
  { k: "id", t: "National ID or birth certificate", d: "The name must match the one on your KCSE registration." },
  {
    k: "bank",
    t: "Bank account or mobile money in your name",
    d: "HELB pays into an account held by the student, not a parent."
  },
  {
    k: "household",
    t: "Household income evidence",
    d: "Payslips, a letter from the chief, or a death certificate where it applies."
  },
  { k: "admission", t: "Admission letter or KUCCPS placement", d: "The programme and the year both have to be on it." },
  {
    k: "portal",
    t: "Account on the HEF and HELB portals",
    d: "Two separate portals, one for the band and one for the loan."
  }
];
function fundCheckHTML() {
  S.hefCheck = S.hefCheck || {};
  const done = FUND_CHECK.filter((c) => S.hefCheck[c.k]).length;
  return `<div class="sec-head" style="margin-bottom:10px"><div><h3>Application checklist</h3>
      <p class="tiny muted">Tick what you already have. It is remembered on this device.</p></div>
      <span class="chip ${done === FUND_CHECK.length ? "green" : "amber"}">${done}/${FUND_CHECK.length}</span></div>
    <div class="check-grid">${FUND_CHECK.map(
      (c) => `<label class="check-item${S.hefCheck[c.k] ? " on" : ""}">
        <input type="checkbox" data-check="${c.k}"${S.hefCheck[c.k] ? " checked" : ""}>
        <span><b>${esc(c.t)}</b><small>${esc(c.d)}</small></span></label>`
    ).join("")}</div>`;
}

function fundWireChecks() {
  $$("[data-check]").forEach((cb) =>
    cb.addEventListener("change", () => {
      S.hefCheck = S.hefCheck || {};
      S.hefCheck[cb.dataset.check] = cb.checked;
      save();
      const box = $("#fundCheck");
      if (box) {
        box.innerHTML = fundCheckHTML();
        fundWireChecks();
      }
    })
  );
}

/* ---------- questions people actually ask ---------- */
const FUND_FAQ = [
  {
    q: "Does PathFinder apply for me?",
    a: "No. There is no application API here and no payment. This page explains the bands and links you to hef.co.ke and helb.co.ke, where the actual application happens."
  },
  {
    q: "Is my band chosen or calculated?",
    a: "Calculated by HEF from the household data you submit. You cannot pick a band, and anyone offering to set one for a fee is selling something that does not exist."
  },
  {
    q: "When does HELB pay?",
    a: "After you are admitted and your details are verified. The first disbursement normally follows registration, not the admission letter — check your portal rather than a WhatsApp forward."
  },
  {
    q: "What if I am placed in a TVET institution?",
    a: "The same bands apply, with the TVET loan alongside government capitation. The amounts differ from university funding, so read the TVET line on the HEF page, not the degree one."
  },
  {
    q: "Do I have to repay a scholarship?",
    a: "No. A scholarship is a grant. The loan portion is repaid through HELB once you are earning, and the split on the band tells you how much of the total that is."
  }
];
function fundFaqHTML() {
  return `<div class="faq-list">${FUND_FAQ.map(
    (f, i) => `<details class="faq-item"${i === 0 ? " open" : ""}>
      <summary><span>${esc(f.q)}</span>${ic("i-chev", "sm")}</summary>
      <p class="small muted">${esc(f.a)}</p></details>`
  ).join("")}</div>`;
}

function initFunding() {
  $("#bandList").innerHTML = PF_FUNDS.map(bandCardHTML).join("");
  $("#schList").innerHTML = PF_SCH.map(
    (s) =>
      `<div class="card sch-card"><div style="display:flex;gap:12px;align-items:flex-start"><span class="tile lav" style="width:42px;height:42px;flex-basis:42px">${ic("i-award")}</span><div class="grow" style="min-width:0"><h3>${esc(s.name)}</h3><p class="small muted" style="margin-top:4px"><b style="color:var(--pine3)">Who:</b> ${esc(s.who)}</p><p class="small muted"><b style="color:var(--pine3)">Covers:</b> ${esc(s.covers)}</p><span class="chip amber" style="margin-top:8px">${ic("i-clock", "sm")} ${esc(s.window)}</span></div></div><a class="btn btn-line btn-sm" href="${s.url}" target="_blank" rel="noopener">Apply on official site ${ic("i-ext", "sm")}</a></div>`
  ).join("");

  const table = $("#fundTable");
  if (table) table.innerHTML = fundTableHTML();
  const calc = $("#fundCalc");
  if (calc) {
    calc.innerHTML = fundCalcHTML();
    fundWireCalc();
  }
  const check = $("#fundCheck");
  if (check) {
    check.innerHTML = fundCheckHTML();
    fundWireChecks();
  }
  const faq = $("#fundFaq");
  if (faq) faq.innerHTML = fundFaqHTML();
}

/* ---------- page boot ---------- */
initFunding();
reveal();
