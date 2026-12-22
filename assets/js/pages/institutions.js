/* Institutions explorer: search, filters, shortlist, side-by-side compare. */
/* ---------- Institutions ---------- */
let instType = "";
/* How the tabs and the header talk about the dataset. Every number below is
   counted from the directory itself, so the page can never claim a total the list does
   not hold. */
function instKind(i) {
  if (i.type === "Public University") return "public";
  if (i.type === "Private University") return "private";
  if (/University College/.test(i.type)) return "college";
  return "TVET";
}
function instCounts() {
  const c = { all: pfInstRows().length, public: 0, private: 0, college: 0, TVET: 0, detail: 0 };
  pfInstRows().forEach((i) => {
    c[instKind(i)]++;
    if (Number(i.minPts) > 0) c.detail++;
  });
  c.unis = c.public + c.private;
  return c;
}
/* The county list only ever offers counties that are actually in the dataset. */
function fillInstCounties() {
  const sel = $("#instCounty");
  if (!sel || sel.dataset.filled) return;
  const list = [
    ...new Set(
      pfInstRows()
        .map((i) => i.region)
        .filter(Boolean)
    )
  ].sort();
  sel.innerHTML =
    `<option value="">All counties (${list.length})</option>` + list.map((c) => `<option>${esc(c)}</option>`).join("");
  sel.dataset.filled = "1";
}
/* The learner's own number, if they have entered enough grades for one. Used
   only to say how many published cut-offs they clear — never to predict an
   admission. */
function learnerPoints() {
  if (typeof isKCSE !== "function" || !isKCSE()) return 0;
  const entered = stageSubjects().filter((x) => S.grades[x]);
  if (entered.length < 7) return 0;
  return PF_CLUSTERS.map((c) => slotCluster(c.slots, S.grades).weighted).sort((a, b) => b - a)[0] || 0;
}

function renderInst() {
  fillInstCounties();
  const inShort = instType === "shortlist";
  const c = instCounts();
  $("#instHead").textContent = inShort ? "My shortlist" : "Institutions & TVET Database";
  $("#instSub").textContent = inShort
    ? `The ${S.shortlist.length} institution${S.shortlist.length === 1 ? "" : "s"} you've starred — compare them side by side before KUCCPS choices close.`
    : `${c.unis} chartered universities — ${c.public} public and ${c.private} private — plus ${c.college} university colleges and ${c.TVET} TVET institutions. ${c.detail} of them carry a published cluster cut-off in this dataset; the rest are listed with their county so you know they exist before you apply.`;
  const q = ($("#instSearch").value || "").toLowerCase(),
    f = $("#instField").value,
    cty = ($("#instCounty") && $("#instCounty").value) || "";
  const maxPts = Number(($("#instMax") && $("#instMax").value) || 48);
  let list = pfInstRows().filter((i) => {
    if (inShort && !S.shortlist.includes(i.id)) return false;
    /* the ceiling only hides institutions with a published cut-off above it —
       a TVET entry rule is not a cluster point and is never filtered out */
    if (maxPts < 48 && Number(i.minPts) > maxPts) return false;
    if (instType && !inShort) {
      if (instType === "TVET") {
        if (!(i.type.includes("TVET") || i.type.includes("KMTC"))) return false;
      } else if (instKind(i) !== instType) return false;
    }
    if (cty && i.region !== cty) return false;
    if (f && i.field !== f) return false;
    if (q) {
      const hay = (
        i.name +
        " " +
        i.region +
        " " +
        (i.town || "") +
        " " +
        i.field +
        " " +
        i.progs.join(" ")
      ).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  $("#cntAll").textContent = `(${c.all})`;
  $("#cntShort").textContent = `(${S.shortlist.length})`;
  $$("#instTabs [data-type]").forEach((x) => {
    x.classList.toggle("on", x.dataset.type === instType);
    const k = x.dataset.type;
    const tag = x.querySelector("[data-count]");
    if (tag && c[k] !== undefined) tag.textContent = `(${c[k]})`;
  });
  const box = $("#instList");
  if (!list.length) {
    box.innerHTML = inShort
      ? `<div class="empty" style="grid-column:1/-1">${ic("i-star")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:4px">No shortlisted institutions yet</b>Tap the star on any institution to build your list.</div>`
      : `<div class="empty" style="grid-column:1/-1">${ic("i-search")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:4px">No institutions match</b>Try a different search, or clear the county and field filters.</div>`;
    return;
  }
  box.innerHTML = list.map(instCardHTML).join("");
  const shown = $("#instShown");
  if (shown) {
    const mine = learnerPoints();
    shown.innerHTML =
      `Showing <b>${list.length}</b> of ${c.all} institutions` +
      (mine
        ? ` · your strongest cluster is <b>${mine.toFixed(2)}/48</b>, which clears <b>${
            pfInstRows().filter((i) => Number(i.minPts) && Number(i.minPts) <= mine).length
          }</b> of the published cut-offs`
        : "");
  }
  renderCompareBar();
}
/* ---------- one card ----------
   Three across, and every field the dataset actually holds: the cut-off as a
   bar when there is a cluster-point figure, the entry requirement as text when
   there is not (private intakes and TVET grade rules), fees, funding and the
   whole programme list. Nothing is invented to fill the space. */
function instPtsPct(pts) {
  /* cluster points run to 48; the bar starts at 24 because nothing below that
     is ever placed in a degree programme */
  if (!pts) return 0;
  return Math.max(0, Math.min(100, Math.round(((Number(pts) - 24) / 24) * 100)));
}
/* the crest has to survive a two-letter code and an eight-letter one: the box
   is fixed and the type is chosen from the length, so "KU" and "KAG EAST" both
   sit inside it without spilling or shrinking to nothing */
function instCrestSize(code) {
  const n = String(code || "").length;
  if (n <= 2) return "xl";
  if (n <= 3) return "l";
  if (n <= 5) return "m";
  return "s";
}

/* The cover band. Where there is a real photograph of that campus it is used —
   a picture of a different university would be a small lie on every card, so a
   photo only ever appears on the institution it belongs to. The rest keep the
   drawn band: the institution's own colour, a low sun and two ridges, varied by
   a hash of the id so a grid of them is not one wallpaper repeated. */
function instPhotoRoot() {
  try {
    return (document.body && document.body.dataset.root) || "";
  } catch (e) {
    return "";
  }
}
function instCoverHTML(i) {
  if (i && i.photo) {
    return `<div class="inst-cover has-photo" style="--c:${esc(i.color)}">
      <img src="${instPhotoRoot()}${esc(i.photo)}" alt="${esc(i.name)} campus" loading="lazy" decoding="async">
      <span class="inst-crest is-${instCrestSize(i.code)}">${esc(i.code)}</span>
      <span class="inst-cover-tag">${esc(i.type)}</span>
    </div>`;
  }
  return `<div class="inst-cover is-art" style="--c:${esc(i.color)}" role="img" aria-label="Illustration of a campus for ${esc(
    i.name
  )} — no photograph of this campus is held">
    ${instSceneSVG(i)}
    <span class="inst-crest is-${instCrestSize(i.code)}">${esc(i.code)}</span>
    <span class="inst-cover-tag">${esc(i.type)}</span>
  </div>`;
}

/* The drawn cover, in place of a photograph nobody has released. It is a scene
   per listing, not a tint: sky, sun, two hills, three blocks with windows and a
   few trees, deterministic from the id so a card never changes between visits.
   It says "campus" without pretending to be one — the aria-label says so, and
   the model does not title it as this campus. */
function instSceneSVG(i) {
  const key = String(i.id || i.code || "x");
  let seed = 0;
  for (let k = 0; k < key.length; k++) seed = (seed * 31 + key.charCodeAt(k)) % 100000;
  const rnd = (n) => {
    const x = Math.sin(seed * 0.017 + n * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  };
  const W = 320,
    H = 132,
    ground = 132;
  const sunX = 34 + rnd(1) * 250,
    sunY = 20 + rnd(2) * 22,
    sunR = 9 + rnd(3) * 8;
  const backH = 62 + rnd(4) * 16,
    frontH = 84 + rnd(5) * 14;
  /* three blocks, tallest in the middle: reads as a campus from across a quad */
  const blocks = [0, 1, 2].map((n) => {
    const w = 34 + rnd(10 + n) * 26;
    const h = 34 + rnd(20 + n) * 40;
    const x = 22 + n * 92 + rnd(30 + n) * 16;
    const y = ground - 14 - h;
    const cols = Math.max(2, Math.round(w / 13));
    const rows = Math.max(2, Math.round(h / 15));
    let win = "";
    for (let c = 0; c < cols; c++)
      for (let r = 0; r < rows; r++)
        win += `<rect x="${(x + 5 + c * ((w - 10) / cols)).toFixed(1)}" y="${(y + 6 + r * ((h - 12) / rows)).toFixed(1)}" width="${Math.max(
          2,
          ((w - 10) / cols) * 0.52
        ).toFixed(1)}" height="${Math.max(2, ((h - 12) / rows) * 0.44).toFixed(1)}" rx="0.8"/>`;
    return `<g fill="rgba(255,255,255,.42)"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(
      1
    )}" rx="2"/></g>
      <g fill="rgba(10,22,17,.34)">${win}</g>`;
  });
  const trees = [0, 1, 2, 3].map((n) => {
    const x = 12 + rnd(40 + n) * 296;
    const r = 6 + rnd(50 + n) * 7;
    const y = ground - 16 - rnd(60 + n) * 10;
    return `<g><rect x="${(x - 1).toFixed(1)}" y="${(y + r * 0.6).toFixed(1)}" width="2" height="${
      10 + r.toFixed(1)
    }" fill="rgba(6,16,12,.34)"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(
      1
    )}" fill="rgba(255,255,255,.26)"/></g>`;
  });
  return `<svg class="inst-art" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <circle cx="${sunX.toFixed(1)}" cy="${sunY.toFixed(1)}" r="${sunR.toFixed(1)}" fill="rgba(255,255,255,.22)"/>
    <path d="M0 ${backH.toFixed(1)} Q 80 ${(backH - 22).toFixed(1)} 168 ${backH.toFixed(1)} T 320 ${(backH - 8).toFixed(
      1
    )} V${H} H0Z" fill="rgba(255,255,255,.1)"/>
    ${blocks.join("")}
    ${trees.join("")}
    <path d="M0 ${frontH.toFixed(1)} Q 96 ${(frontH - 16).toFixed(1)} 190 ${frontH.toFixed(1)} T 320 ${(
      frontH - 6
    ).toFixed(1)} V${H} H0Z" fill="rgba(4,14,10,.34)"/>
    <rect x="0" y="${(H - 16).toFixed(1)}" width="${W}" height="16" fill="rgba(3,12,8,.42)"/>
  </svg>`;
}

function instCardHTML(i) {
  const star = S.shortlist.includes(i.id),
    cmp = S.compare.includes(i.id),
    kind = instKind(i),
    tc = kind === "public" ? "lime" : kind === "private" ? "amber" : "";
  const pts = Number(i.minPts) || 0;
  const progs = (i.progs || []).slice(0, 4);
  const where = [i.region, i.town && i.town !== i.region ? i.town : ""].filter(Boolean).join(" · ");
  /* the card is one hit area: the whole thing opens the details, except for the
     controls inside it, which keep doing their own job */
  return `<div class="card inst-card inst-card-3" data-detail="${esc(i.id)}" tabindex="0" role="group" aria-label="${esc(
    i.name
  )} — press Enter for details">
    ${instCoverHTML(i)}
    <div class="inst-top">
      <div class="inst-id"><h3>${esc(i.name)}</h3>
        <div class="inst-meta"><span class="chip">${ic("i-pin", "sm")} ${esc(where || "Kenya")}</span>${i.field ? `<span class="chip">${esc(i.field)}</span>` : ""}${i.chartered ? `<span class="chip">${ic("i-award", "sm")} ${esc(i.chartered)}</span>` : ""}</div>
      </div>
      <button class="star-btn${star ? " on" : ""}" data-star="${i.id}" aria-label="Shortlist ${esc(i.name)}" aria-pressed="${star ? "true" : "false"}">${ic("i-star")}</button>
    </div>
    ${
      pts
        ? `<div class="inst-cut"><div class="inst-cut-h"><b>${pts}</b><span>min cluster points</span><small>of 48</small></div>
             <div class="inst-bar" role="img" aria-label="Cut-off ${pts} of 48 cluster points"><i style="width:${instPtsPct(pts)}%"></i></div>
             <p class="tiny muted">${esc(i.cutoff)}</p></div>`
        : `<div class="inst-cut inst-cut-alt"><div class="inst-cut-h"><b>${ic("i-award", "sm")} Entry</b><small>${esc(i.cutoff)}</small></div></div>`
    }
    <div class="inst-rows">
      <div class="inst-row">${ic("i-coins")}<span><b>Fees:</b> ${esc(i.fees)}</span></div>
      <div class="inst-row">${ic("i-shield")}<span class="tiny">${esc(i.funding)}</span></div>
    </div>
    ${
      progs.length
        ? `<div class="inst-progs"><span class="tiny muted"><b>${i.progs.length} programmes</b></span>
      <div class="prog-chips">${progs.map((p) => `<span class="chip tiny" style="font-weight:600">${esc(p)}</span>`).join("")}${
        i.progs.length > progs.length ? `<span class="chip tiny">+${i.progs.length - progs.length}</span>` : ""
      }</div></div>`
        : `<div class="inst-progs"><span class="tiny muted">Programme list not in this dataset — check the university's own prospectus.</span></div>`
    }
    <div class="inst-acts">
      <label class="compare-check"><input type="checkbox" data-cmp="${i.id}" ${cmp ? "checked" : ""}> Compare</label>
      <button class="btn btn-ghost btn-sm" data-detail="${i.id}">Details</button>
      ${i.site ? `<a class="btn btn-line btn-sm" href="${i.site}" target="_blank" rel="noopener" aria-label="Website of ${esc(i.name)}">${ic("i-ext", "sm")}</a>` : ""}
    </div>
  </div>`;
}

function renderCompareBar() {
  const bar = $("#compareBar");
  /* the explorer is a page of its own now, so the view host is #viewBody */
  const view = $("#view-institutions") || $("#viewBody");
  if (!bar || !S.compare.length || !view || !view.classList.contains("active")) {
    if (bar) bar.classList.remove("show");
    return;
  }
  bar.classList.add("show");
  $("#cmpCount").textContent = S.compare.length + " selected";
  $("#cmpNames").textContent = S.compare
    .map((id) => {
      const i = pfInstOne(id);
      return i ? i.code : "";
    })
    .join(" · ");
  $("#cmpGo").disabled = S.compare.length < 2;
}
function instDetail(id) {
  const i = pfInstOne(id);
  if (!i) return;
  const pts = Number(i.minPts) || 0;
  const star = S.shortlist.includes(i.id);
  openModal(
    `<div class="inst-detail-head"><div class="inst-logo is-${instCrestSize(i.code)}" style="background:linear-gradient(135deg,${i.color},${i.color}cc)">${esc(i.code)}</div>
      <div style="flex:1;min-width:0"><h3 style="font-size:20px">${esc(i.name)}</h3>
        <div class="inst-meta"><span class="chip lime">${esc(i.type)}</span><span class="chip">${ic("i-pin", "sm")} ${esc(
          [i.region, i.town && i.town !== i.region ? i.town : ""].filter(Boolean).join(" · ") || "Kenya"
        )}</span>${i.field ? `<span class="chip">${esc(i.field)}</span>` : ""}${
          i.chartered ? `<span class="chip">${ic("i-award", "sm")} Chartered ${i.chartered}</span>` : ""
        }</div></div>
      <button class="modal-x" data-close aria-label="Close">${ic("i-x")}</button></div>
    <div class="divider"></div>
    ${
      pts
        ? `<div class="inst-cut"><div class="inst-cut-h"><b>${pts}</b><span>min cluster points</span><small>of 48</small></div>
           <div class="inst-bar" role="img" aria-label="Cut-off ${pts} of 48 cluster points"><i style="width:${instPtsPct(pts)}%"></i></div>
           <p class="tiny muted">KUCCPS places on <b>cluster points</b>, not on mean grade alone. ${esc(i.cutoff)} — the range moves with demand each year.</p></div>`
        : `<div class="inst-cut inst-cut-alt"><div class="inst-cut-h"><b>${ic("i-award", "sm")} Entry requirement</b><small>${esc(i.cutoff)}</small></div>
           <p class="tiny muted">This one does not run through KUCCPS central placement, so there is no cluster cut-off to show — apply to the institution and it decides from your KCSE grades.</p></div>`
    }
    <div class="cmp-cell"><span>Fees</span><b>${esc(i.fees)}</b></div>
    <div class="cmp-cell"><span>Funding</span><b>${esc(i.funding)}</b></div>
    <div class="cmp-cell"><span>Programmes listed</span><b>${i.progs.length}</b></div>
    ${
      i.progs.length
        ? `<h4 style="margin:18px 0 10px;font-size:15px">All ${i.progs.length} programmes in this dataset</h4>
    <div class="prog-chips">${i.progs.map((p) => `<span class="chip">${esc(p)}</span>`).join("")}</div>`
        : `<div class="empty compact" style="margin-top:14px">${ic("i-file")}<b>No programme list for this one yet</b>
    <p class="small">Charter and location are confirmed; its programme cut-offs are not in this dataset, so none are shown. Check the university's prospectus or the KUCCPS portal.</p></div>`
    }
    <p class="tiny muted" style="margin-top:10px">${ic("i-info", "sm")} Programmes and cut-offs are reference data for the 2025/2026 intake. Always confirm on the official KUCCPS portal before you submit choices.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px">
      <button class="btn btn-ghost btn-sm" data-star="${i.id}">${ic("i-star", "sm")} ${star ? "Remove from shortlist" : "Add to shortlist"}</button>
      ${i.site ? `<a class="btn btn-line btn-sm" href="${i.site}" target="_blank" rel="noopener">Official website ${ic("i-ext", "sm")}</a>` : ""}
      <a class="btn btn-line btn-sm" href="https://students.kuccps.ac.ke/programmes/search/" target="_blank" rel="noopener">KUCCPS search ${ic("i-ext", "sm")}</a>
      <button class="btn btn-dark btn-sm" data-close style="margin-left:auto">Done</button>
    </div>`
  );
  const starBtn = $("#modalBox [data-star]");
  if (starBtn)
    starBtn.addEventListener("click", () => {
      S.shortlist = S.shortlist.includes(i.id) ? S.shortlist.filter((x) => x !== i.id) : [...S.shortlist, i.id];
      save();
      closeModal();
      renderInst();
      toast(S.shortlist.includes(i.id) ? "Added to shortlist" : "Removed from shortlist", "i-star");
    });
}
function openCompare() {
  const list = S.compare.map((id) => pfInstOne(id)).filter(Boolean);
  const rows = [
    ["Type", "type"],
    ["Region", "region"],
    ["Field", "field"],
    ["Cut-off", "cutoff"],
    ["Fees", "fees"],
    ["Funding", "funding"]
  ];
  openModal(
    `<div style="display:flex;align-items:center;gap:10px;margin-bottom:14px"><h3 style="font-size:20px">Compare</h3><button class="modal-x" data-close style="margin-left:auto">${ic("i-x")}</button></div><div style="display:grid;grid-template-columns:repeat(${list.length},1fr);gap:12px" class="cmp-grid">${list.map((i) => `<div style="border:1px solid var(--line);border-radius:16px;padding:14px;min-width:0"><div style="display:flex;gap:10px;align-items:center;margin-bottom:10px"><div class="inst-logo is-${instCrestSize(i.code)}" style="width:40px;height:40px;flex-basis:40px;border-radius:11px;background:linear-gradient(135deg,${i.color},${i.color}cc)">${esc(i.code)}</div><b style="font-family:var(--font-d);font-size:13.5px;line-height:1.2">${esc(i.name)}</b></div>${rows.map((r) => `<div class="cmp-cell"><span>${r[0]}</span><b>${esc(i[r[1]])}</b></div>`).join("")}</div>`).join("")}</div><style>@media(max-width:760px){.cmp-grid{grid-template-columns:1fr !important}}</style>`
  );
}
/* The list can be eighty-odd cards: wait for the typist to pause, and let the
   slider run at most once a frame, or a phone spends the whole gesture
   re-laying out the grid. */
const renderInstSoon = typeof pfDebounce === "function" ? pfDebounce(renderInst, 170) : renderInst;
const renderInstFrame = typeof pfRafThrottle === "function" ? pfRafThrottle(renderInst) : renderInst;
$("#instSearch").addEventListener("input", renderInstSoon);
if ($("#instMax"))
  $("#instMax").addEventListener("input", () => {
    $("#instMaxOut").textContent = $("#instMax").value;
    renderInstFrame();
  });
$("#instField").addEventListener("change", renderInst);
if ($("#instCounty")) $("#instCounty").addEventListener("change", renderInst);
$("#instTabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-type]");
  if (!b) return;
  instType = b.dataset.type;
  renderInst();
});
$("#instList").addEventListener("click", (e) => {
  const star = e.target.closest("[data-star]");
  if (star) {
    const id = star.dataset.star;
    S.shortlist = S.shortlist.includes(id) ? S.shortlist.filter((x) => x !== id) : [...S.shortlist, id];
    save();
    renderInst();
    toast(S.shortlist.includes(id) ? "Added to shortlist" : "Removed", "i-star");
    return;
  }
  /* anything inside the card except its own controls opens the details — the
     Details button is a control that means the same thing */
  const ctrl = e.target.closest("button, a, input, label, select");
  if (ctrl && !ctrl.hasAttribute("data-detail")) return;
  const d = e.target.closest("[data-detail]");
  if (d) instDetail(d.dataset.detail);
});
$("#instList").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const card = e.target.closest(".inst-card[data-detail]");
  if (!card || e.target !== card) return;
  e.preventDefault();
  instDetail(card.dataset.detail);
});
$("#instList").addEventListener("change", (e) => {
  const c = e.target.closest("[data-cmp]");
  if (!c) return;
  const id = c.dataset.cmp;
  if (c.checked) {
    if (S.compare.length >= 3) {
      c.checked = false;
      toast("Compare up to 3 at once", "i-info");
      return;
    }
    S.compare.push(id);
  } else S.compare = S.compare.filter((x) => x !== id);
  save();
  renderCompareBar();
});
$("#cmpClear").addEventListener("click", () => {
  S.compare = [];
  save();
  renderInst();
});
$("#cmpGo").addEventListener("click", openCompare);

/* ---------- page boot ---------- */
const IQ = new URLSearchParams(location.search);
instType = IQ.get("filter") === "shortlist" ? "shortlist" : "";
if (IQ.get("q") && $("#instSearch")) $("#instSearch").value = IQ.get("q");
if (IQ.get("field") && $("#instField")) $("#instField").value = IQ.get("field");
renderInst();
reveal();
