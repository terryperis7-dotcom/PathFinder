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

/* ---------- a cover for every fund ----------
   Every scholarship and every HELB loan gets its own mark: a coloured band, an
   emblem drawn from the fund's kind, and the fund's initials set large. Nothing
   here is a logo — a charity's mark is theirs, not ours to copy — so the emblem
   is a drawing, the initials are the fund's own letters, and the aria-label
   says which it is. Colour and emblem are derived from the name, so the same
   fund keeps the same cover on every visit and no two neighbours look alike. */
const FUND_TONES = [
  ["#0e7357", "#0a5a44"],
  ["#1d4ed8", "#1739a8"],
  ["#b45309", "#8a3f07"],
  ["#9d174d", "#7a1039"],
  ["#0e7490", "#0a5b73"],
  ["#4d7c0f", "#3a5f0b"],
  ["#6d28d9", "#5520ab"],
  ["#b91c1c", "#8f1414"],
  ["#0f766e", "#0b5a54"],
  ["#7c2d12", "#5f2009"]
];

function fundKey(s) {
  const src = String((s && (s.name || s.id)) || "fund");
  let h = 0;
  for (let k = 0; k < src.length; k++) h = (h * 31 + src.charCodeAt(k)) % 100000;
  return { h, src };
}
function fundTone(s) {
  const { h } = fundKey(s);
  return FUND_TONES[h % FUND_TONES.length];
}
function fundInitials(s) {
  const words = String(s.name || "")
    .replace(/[—–-]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(of|the|for|and|&|to|a)$/i.test(w));
  const initials = words
    .filter((w) => /[A-Z]/.test(w[0]))
    .slice(0, 3)
    .map((w) => w[0].toUpperCase())
    .join("");
  return (initials || String(s.name || "").slice(0, 2)).slice(0, 3);
}
/* one emblem per kind of fund, and three variants inside the biggest kind:
   twelve cards that all carried the same ribbon would be twelve grey tiles with
   a colour wash, which is what this is meant to replace */
function fundEmblem(kind, n, i) {
  const a = "rgba(255,255,255,.92)",
    b = "rgba(255,255,255,.5)";
  const wrap = (inner) =>
    `<g fill="none" stroke="${a}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`;
  if (kind === "loan")
    return wrap(`
      <rect x="196" y="30" width="52" height="30" rx="5" stroke="${b}"/>
      <rect x="208" y="42" width="52" height="30" rx="5"/>
      <circle cx="234" cy="57" r="7"/>
      <path d="M226 84h16M234 76v16" stroke="${b}"/>`);
  if (kind === "tvet")
    return wrap(`
      <circle cx="232" cy="52" r="16"/>
      <circle cx="232" cy="52" r="5" stroke="${b}"/>
      ${[0, 1, 2, 3, 4, 5, 6, 7]
        .map((k) => {
          const a = (k * Math.PI) / 4;
          return `<path d="M${(232 + Math.cos(a) * 16).toFixed(1)} ${(52 + Math.sin(a) * 16).toFixed(1)}L${(
            232 +
            Math.cos(a) * 23
          ).toFixed(1)} ${(52 + Math.sin(a) * 23).toFixed(1)}"/>`;
        })
        .join("")}`);
  if (kind === "county")
    return wrap(`
      <path d="M196 76 214 44l14 20 12-16 20 28Z" stroke="${b}"/>
      <path d="M204 76V60h14v16"/>
      <circle cx="252" cy="32" r="7" stroke="${b}"/>`);
  const v = (Number.isFinite(i) ? i : n) % 3;
  if (v === 1)
    /* an open book */
    return wrap(`
      <path d="M194 40h30c6 0 10 4 10 10v28c-4-4-8-6-14-6h-26z"/>
      <path d="M262 40h-28c-6 0-10 4-10 10v28c4-4 8-6 14-6h24z" stroke="${b}"/>
      <path d="M214 58h-12M214 68h-12" stroke="${b}"/>`);
  if (v === 2)
    /* a graduation cap */
    return wrap(`
      <path d="M196 46l32-14 32 14-32 14z"/>
      <path d="M212 54v16c0 5 8 9 16 9s16-4 16-9V54" stroke="${b}"/>
      <path d="M260 46v22" stroke="${b}"/>`);
  /* a ribbon over a star, the oldest way to say "award" */
  return `<g stroke-linecap="round" stroke-linejoin="round">
    <circle cx="224" cy="44" r="18" fill="none" stroke="${a}" stroke-width="2.4"/>
    <path d="M224 34l3.4 7 7.6 1.1-5.5 5.4 1.3 7.6-6.8-3.6-6.8 3.6 1.3-7.6-5.5-5.4 7.6-1.1z" fill="${a}"/>
    <path d="M214 60l-7 22 17-8 17 8-7-22" fill="none" stroke="${b}" stroke-width="2.4"/>
  </g>`;
}

function fundKind(s) {
  const n = String(s.name || "").toLowerCase();
  if (/loan/.test(n)) return "loan";
  if (/tvet/.test(n)) return "tvet";
  if (/cdf|county|bursar/.test(n)) return "county";
  return "grant";
}
/* ---------- the covers ----------
   These used to be stock photographs of students. They were the wrong picture on
   every card: a photograph of somebody else's lecture hall is not a picture of
   the Mastercard Foundation Scholars Program, and dressing ten funds in the same
   eight photographs made them look interchangeable. A fund's real logo cannot be
   used either — that is somebody's trademark.

   So each cover is drawn here, in SVG, from nothing: a mark of our own in the
   fund's own tone, carrying the fund's initials, with a small motif for what the
   money is for (a cap, a book, a workshop gear, a roof). It says on its face
   that it is a drawn mark and not the fund's logo, and there is no photograph to
   credit because there is no photograph. */
function fundMotif(kind) {
  if (kind === "tvet")
    return `<path d="M6 20h20v3H6zM9 8l3-3 3 3 3-3 3 3-2 3v6H11v-6z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>`;
  if (kind === "loan")
    return `<path d="M5 8h13a3 3 0 0 1 3 3v9H8a3 3 0 0 1-3-3z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M21 11h3v6h-3" fill="none" stroke="currentColor" stroke-width="1.7"/>`;
  if (kind === "county")
    return `<path d="M4 20l8-13 8 13z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 20v-5" fill="none" stroke="currentColor" stroke-width="1.7"/>`;
  return `<path d="M12 5l9 4-9 4-9-4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M7 11v4c0 1.7 2.2 3 5 3s5-1.3 5-3v-4" fill="none" stroke="currentColor" stroke-width="1.7"/>`;
}
function fundEmblemHTML(kind) {
  return `<svg class="fund-emblem" viewBox="0 0 64 64" role="img" aria-label="A drawn illustration of what this money is for — not the fund's logo">
    <circle cx="32" cy="32" r="30" fill="rgba(255,255,255,.16)"/>
    <circle cx="32" cy="32" r="30" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.4"/>
    <circle cx="32" cy="32" r="24" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="1" stroke-dasharray="2 3"/>
    <g transform="translate(20 20) scale(1)" style="color:#fff">${fundMotif(kind)}</g>
  </svg>`;
}

/* ---------- photographs on the fund cards ----------
   Every card used to be a drawn wash. A colour and a set of initials says what a
   fund is called; it says nothing about what the money is for. These are real
   photographs, chosen for the thing the card is about — a graduation gate, a
   class, a bench — and each one carries its own credit line on the picture and
   an alt that states the obvious: it is a stock photograph, it is not the fund,
   and this app has no relationship with whoever is in the frame.

   The fund's own logo is never reproduced: the mark on every card stays a drawn
   emblem plus the fund's initials, on top of the photograph. */
const FUND_PHOTOS = {
  graduates: {
    src: "assets/img/funding/graduates-meru.jpg",
    alt: "Photograph: two graduates in cap and gown outside the gate of Meru University of Science and Technology, Kenya. A stock photograph — not this fund, and not connected to it.",
    credit: "Photo: JEIMEDIA / Pexels",
    /* the gate sign is the only honest proof of which campus this is, so this
       one is framed to keep it in shot */
    pos: "center 18%"
  },
  graduate: {
    src: "assets/img/funding/graduate-kenya.jpg",
    alt: "Photograph: a graduate in gown and cap outdoors on graduation day, Kenya. A stock photograph — not this fund, and not connected to it.",
    credit: "Photo: Martin Kirigua / Pexels",
    pos: "center 22%"
  },
  campus: {
    src: "assets/img/funding/campus-students.jpg",
    alt: "Photograph: students walking and talking on a university campus. A stock photograph — not this fund, and not connected to it.",
    credit: "Photo: Pexels"
  },
  classroom: {
    src: "assets/img/funding/classroom.jpg",
    alt: "Photograph: students concentrating in a classroom. A stock photograph — not this fund, and not connected to it.",
    credit: "Photo: Tosin Olowoleni / Pexels"
  },
  library: {
    src: "assets/img/funding/library-study.jpg",
    alt: "Photograph: students reading at a table in a library. A stock photograph — not this fund, and not connected to it.",
    credit: "Photo: Peter Chikubula / Pexels"
  },
  study: {
    src: "assets/img/funding/study-group.jpg",
    alt: "Photograph: two students studying together from a laptop and notes. A stock photograph — not this fund, and not connected to it.",
    credit: "Photo: Pexels"
  },
  bench: {
    src: "assets/img/funding/tvet-carpenter.jpg",
    alt: "Photograph: a young trainee planing a piece of timber at a workbench. A stock photograph — not this fund, and not connected to it.",
    credit: "Photo: Safari Consoler / Pexels"
  },
  workshop: {
    src: "assets/img/funding/tvet-bicycle.jpg",
    alt: "Photograph: a mechanic working on a bicycle wheel in a small workshop. A stock photograph — not this fund, and not connected to it.",
    credit: "Photo: Illustrate Digital UG / Pexels"
  }
};

/* which photograph belongs to which card: by kind first, then by the fund's own
   name where that name says something about the photo (a TVET loan gets a bench,
   a merit award gets a graduation). Nothing is random. */
function fundPhotoFor(s, kind, h) {
  const name = String((s && s.name) || "");
  if (/tvet|technical|vocational/i.test(name) || kind === "tvet")
    return h % 2 ? FUND_PHOTOS.bench : FUND_PHOTOS.workshop;
  if (/merit|excellence|scholarship|award|trust|foundation|bursary/i.test(name))
    return [FUND_PHOTOS.graduates, FUND_PHOTOS.graduate, FUND_PHOTOS.library, FUND_PHOTOS.study][h % 4];
  if (/county|ward|constituency|cdf/i.test(name)) return h % 2 ? FUND_PHOTOS.study : FUND_PHOTOS.campus;
  if (kind === "loan") return h % 2 ? FUND_PHOTOS.campus : FUND_PHOTOS.classroom;
  if (kind === "county") return h % 2 ? FUND_PHOTOS.library : FUND_PHOTOS.study;
  return [FUND_PHOTOS.graduates, FUND_PHOTOS.library, FUND_PHOTOS.study, FUND_PHOTOS.graduate][h % 4];
}

function fundCoverHTML(s, opts) {
  const o = opts || {};
  const { h } = fundKey(s);
  const [c1, c2] = FUND_TONES[(Number.isFinite(o.i) ? o.i : h) % FUND_TONES.length];
  const kind = o.kind || fundKind(s);
  const initials = fundInitials(s);
  const tag =
    o.tag || (kind === "loan" ? "Loan" : kind === "tvet" ? "Loan" : kind === "county" ? "Bursary" : "Scholarship");
  const photo = fundPhotoFor(s, kind, Number.isFinite(o.i) ? o.i : h);
  const root = typeof PF_ROOT === "string" ? PF_ROOT : "../";
  return `<div class="fund-cover has-emblem has-photo" style="--c1:${c1};--c2:${c2}">
    <img class="fund-photo" src="${root}${photo.src}" alt="${esc(photo.alt)}"${
      photo.pos ? ` style="object-position:${photo.pos}"` : ""
    } loading="lazy" decoding="async">
    <span class="fund-scrim" aria-hidden="true"></span>
    <span class="fund-seal">${fundEmblemHTML(kind)}</span>
    <span class="fund-mark">${esc(initials)}</span>
    <span class="fund-tag">${esc(tag)}</span>
    <span class="fund-credit">${esc(photo.credit)} · not the fund</span>
  </div>`;
}

function schCardHTML(s, i) {
  return `<div class="card sch-card">
    ${fundCoverHTML(s, { i })}
    <div class="sch-body">
      <h3>${esc(s.name)}</h3>
      <p class="small muted" style="margin-top:6px"><b style="color:var(--pine3)">Who:</b> ${esc(s.who)}</p>
      <p class="small muted"><b style="color:var(--pine3)">Covers:</b> ${esc(s.covers)}</p>
      <div class="sch-foot">
        <span class="chip amber">${ic("i-clock", "sm")} ${esc(s.window)}</span>
        <a class="btn btn-line btn-sm" href="${s.url}" target="_blank" rel="noopener">Apply ${ic("i-ext", "sm")}</a>
      </div>
    </div>
  </div>`;
}

function loanCardHTML(l, i) {
  return `<div class="card sch-card">
    ${fundCoverHTML(l, { i: i + 4, kind: l.id === "helb-tvet" ? "tvet" : "loan", tag: l.tag })}
    <div class="sch-body">
      <h3>${esc(l.name)}</h3>
      <p class="small muted" style="margin-top:6px">${esc(l.d)}</p>
      <div class="sch-foot">
        <span class="chip">${esc(l.who)}</span>
        <a class="btn btn-line btn-sm" href="${l.url}" target="_blank" rel="noopener">${esc(l.cta)} ${ic("i-ext", "sm")}</a>
      </div>
    </div>
  </div>`;
}

function initFunding() {
  $("#bandList").innerHTML = PF_FUNDS.map(bandCardHTML).join("");
  /* the two HELB products have their own section above: listing them twice
     made the same card appear in both grids */
  $("#schList").innerHTML = PF_SCH.filter((s) => !/^HELB\s/i.test(s.name))
    .map(schCardHTML)
    .join("");
  const loans = $("#loanList");
  if (loans && typeof PF_LOANS !== "undefined") loans.innerHTML = PF_LOANS.map(loanCardHTML).join("");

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
