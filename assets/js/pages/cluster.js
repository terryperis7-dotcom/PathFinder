/* Cluster points (/student/cluster.html).

   Cluster points only exist under 8-4-4 / KCSE. For a CBC learner the page
   explains that honestly and shows the thing that does matter to them — fit
   against the three senior pathways — instead of a table of zeros. */
/* A single-arc ring: the score, and how much of the 48 it is. No legend,
   because a legend here would only repeat the number twice. */
function cpRing(score) {
  const R = 62,
    C = 2 * Math.PI * R;
  const len = Math.max(0, Math.min(1, score / 48)) * C;
  return `<div class="cp-ring"><svg viewBox="0 0 160 160" role="img" aria-label="Weighted cluster points ${score.toFixed(2)} out of 48">
    <circle class="dn-track" cx="80" cy="80" r="${R}" fill="none" stroke-width="16"/>
    <circle cx="80" cy="80" r="${R}" fill="none" stroke="#0e7357" stroke-width="16" stroke-linecap="round"
      stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" transform="rotate(-90 80 80)"/>
    <text class="dn-big" x="80" y="78" text-anchor="middle">${score.toFixed(2)}</text>
    <text class="dn-sub" x="80" y="96" text-anchor="middle">of 48</text></svg>
    <p class="tiny muted" style="text-align:center;margin:0">${Math.round((score / 48) * 100)}% of the maximum</p>
  </div>`;
}

/* ---------- what a cluster is, in words ----------
   A learner sees "5 · Medicine, Health & Veterinary" and a number. That is not
   an explanation, and a ranking of families of degrees a person has never been
   inside is not advice. Each card says what the degree actually is, what a
   graduate does on a Tuesday, and the one thing that surprises people. */
const CP_TONES = ["mint", "sky", "amber", "violet", "rose", "teal"];
const CP_INFO = {
  "1 · Law": {
    study: "LLB — constitutional law, criminal and civil procedure, contract, and moots that stand in for a courtroom.",
    leads: "advocate (after the Advocates Training Programme), legal officer in a bank or county, compliance, policy.",
    watch: "It is a reading degree: the work is long documents, not argument on its feet."
  },
  "2 · Business, Hospitality & Tourism": {
    study: "BCom, BBM, hospitality management, tourism — accounting, marketing, operations, and a placement.",
    leads: "accountant, operations or marketing manager, hotel and events management, running a small business.",
    watch: "The widest cluster and the most crowded: a professional certificate (CPA, CIPS) is what separates two similar CVs."
  },
  "3 · Communication, Media & Languages": {
    study: "journalism, media studies, public relations, linguistics, and a lot of writing workshops.",
    leads: "newsroom and digital media, corporate communications, publishing, teaching, translation.",
    watch: "A portfolio matters more than the transcript; start publishing in year one."
  },
  "4 · Architecture & Building": {
    study: "architecture, quantity surveying, construction management, land economics — design studio plus building science.",
    leads: "architect (after internship and registration), quantity surveyor, site and project manager.",
    watch: "Studio work is heavy on drawings and models, and registration after the degree is another step."
  },
  "5 · Medicine, Health & Veterinary": {
    study: "medicine and surgery, dental surgery, veterinary medicine — six years of basic science, then clinical rotations.",
    leads: "doctor, dentist or vet after internship and licensing; later specialisation.",
    watch: "The longest and most expensive route; the cut-off is the highest in the system."
  },
  "6 · Computer Science & IT": {
    study: "algorithms, data structures, networks, databases, and a final-year project you build yourself.",
    leads: "software engineer, data analyst, systems or network administrator, security analyst.",
    watch: "Employers test what you can build. Projects and internships carry more weight than the class of degree."
  },
  "7 · Actuarial, Maths & Statistics": {
    study: "calculus, probability, statistics, financial mathematics, and programming for data.",
    leads: "actuarial analyst, data scientist, risk and credit analyst, research and statistics in government.",
    watch: "Actuarial professional exams continue for years after graduation, alongside the job."
  },
  "8 · Engineering & Technology": {
    study: "civil, mechanical, electrical and electronic engineering — mechanics, materials, design, and workshop practice.",
    leads: "graduate engineer (then EBK registration), plant and maintenance engineering, project engineering.",
    watch: "The maths and physics are the filter; the workshop and site hours are compulsory."
  },
  "9 · Agriculture & Food Science": {
    study: "crop and animal science, agribusiness, food science and technology, soil and water.",
    leads: "agronomist, food quality and safety officer, extension officer, agribusiness and input supply.",
    watch: "Fieldwork is part of the degree; the careers are increasingly technical and commercial, not subsistence."
  },
  "10 · Environmental & Natural Resources": {
    study: "environmental science, conservation, forestry, water and GIS-based resource mapping.",
    leads: "environmental impact assessment, conservation and county environment roles, remote sensing and GIS.",
    watch: "EIA licensing and GIS skills are what most graduates are actually hired for."
  },
  "11 · Education (Arts)": {
    study: "languages, history, geography or CRE plus education units: pedagogy, assessment, and teaching practice.",
    leads: "secondary school teacher (TSC registration), curriculum development, education technology.",
    watch: "Humanities teaching posts are competitive; a second teachable subject widens the options."
  },
  "12 · Education (Science)": {
    study: "biology, chemistry, physics or mathematics plus education units, with a teaching practice term.",
    leads: "science and mathematics teacher (TSC registration), lab and curriculum roles, private tuition.",
    watch: "Science and maths teachers are in shorter supply, which is why this cluster sits high for many learners."
  },
  "13 · Pharmacy": {
    study: "pharmaceutical chemistry, pharmacology, pharmaceutics, and dispensing practice in a teaching hospital.",
    leads: "pharmacist after internship and registration, industrial and regulatory pharmacy, supply chain.",
    watch: "Registration with the Pharmacy and Poisons Board is a separate hurdle after the degree."
  },
  "14 · Nursing & Midwifery": {
    study: "anatomy, physiology, medical-surgical nursing, community health, and clinical placements each year.",
    leads: "nurse or midwife after licensing, public health programmes, hospital and county health roles.",
    watch: "Shifts are the job: placements run days, nights and weekends from the first year."
  }
};
function renderClusterView() {
  const box = $("#clusterBox");
  if (!box) return;
  const subs = stageSubjects();
  const entered = subs.filter((s) => S.grades[s]);

  if (!isKCSE()) {
    const fits = cbePathwayFit();
    const chosen = cbePathway();
    box.innerHTML = `
      <div class="page-head"><div><span class="eyebrow">CBC · senior pathways</span><h2 class="page-title">Pathway fit</h2>
        <p class="page-sub"><span class="chip lav">${esc(stage().label)}</span><span class="chip">${entered.length}/${subs.length} graded</span></p></div></div>
      <div class="alert-violet"><b>Cluster points are an 8-4-4 idea.</b> Under CBC you are placed in a senior pathway, then a school — there is no aggregate to calculate. This page shows how your entered levels line up with each pathway instead.</div>
      ${
        chosen
          ? `<div class="card" style="margin-top:16px;display:flex;gap:14px;align-items:center;flex-wrap:wrap">
        <span class="tile mint">${ic("i-compass", "lg")}</span>
        <div style="flex:1;min-width:200px"><b style="font-family:var(--font-d);display:block">You are following ${esc(chosen.label)}</b>
          <span class="tiny muted">${esc(chosen.full)} · ${esc(chosen.careers)}</span></div>
        <button class="btn btn-line btn-sm" data-nav="quiz">Change pathway</button></div>`
          : `<div class="card" style="margin-top:16px;display:flex;gap:14px;align-items:center;flex-wrap:wrap">
        <span class="tile lav">${ic("i-compass", "lg")}</span>
        <div style="flex:1;min-width:200px"><b style="font-family:var(--font-d);display:block">No pathway chosen yet</b>
          <span class="tiny muted">Pick one to line up your three electives.</span></div>
        <button class="btn btn-lime btn-sm" data-nav="quiz">Choose a pathway</button></div>`
      }
      <div class="grid g2" style="margin-top:16px;align-items:start">
        <section class="card">
          <div class="sec-head"><div><h3>How you fit each pathway</h3><p class="tiny muted">Share of that pathway's subjects graded ME (meeting) or better.</p></div></div>
          ${fits
            .map(
              (f, i) => `<div class="fit-row${i === 0 && f.has ? " best" : ""}">
              <div class="fit-top"><b>${esc(f.label)}</b><span class="chip ${f.pct >= 60 ? "green" : "amber"}">${f.has ? f.pct + "%" : "no grades"}</span></div>
              <div class="bar"><i style="width:${f.pct}%"></i></div>
              <p class="tiny muted" style="margin-top:6px">${esc(f.careers)}</p></div>`
            )
            .join("")}
        </section>
        <section class="card">
          <div class="sec-head"><div><h3>What placement looks like</h3><p class="tiny muted">From the 2026 senior-school circular.</p></div></div>
          <ul class="checklist">
            ${stageTimeline()
              .map(
                (x) =>
                  `<li class="on"><span class="ck">${ic("i-check", "sm")}</span><span><b>${esc(x.what)} · ${esc(x.when)}</b><small>${esc(x.note)}</small></span></li>`
              )
              .join("")}
          </ul>
          <p class="tiny muted" style="margin-top:12px">Eight senior-school choices: 3 C1, 2 C2, 2 C3 and 1 C4 day school, submitted through KEMIS with your KJSEA assessment number.</p>
          <button class="btn btn-line btn-sm" data-nav="institutions" style="margin-top:12px">Browse institutions ${ic("i-arr", "sm")}</button>
        </section>
      </div>`;
    return;
  }

  if (!entered.length) {
    box.innerHTML = `<span class="eyebrow">KUCCPS weighted formula</span><h2 class="page-title">Cluster Points Calculator</h2>
      <div class="empty">${ic("i-calc")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:6px">Enter your grades first</b>
      <p class="small" style="margin-bottom:16px">The calculator uses your KCSE grades and the official formula w = √((r/48) × (t/84)) × 48.</p>
      <button class="btn btn-lime" data-nav="quiz">Enter grades</button></div>`;
    return;
  }

  const rows = PF_CLUSTERS.map((c) => ({ n: c.n, ...slotCluster(c.slots, S.grades) })).sort(
    (a, b) => b.weighted - a.weighted
  );
  const top = rows[0];
  const core = computeCluster(S.grades);
  /* The best seven, spelled out: the three the formula always takes, then the
     four strongest of the rest. Editable right here, because the commonest
     thing a learner wants after seeing the number is to try a different grade. */
  const bestSeven = ["English", "Kiswahili", "Mathematics"].concat(
    SUBJECTS.filter((x) => !["English", "Kiswahili", "Mathematics"].includes(x))
      .sort((a, b) => gradePts(S.grades[b] || "") - gradePts(S.grades[a] || ""))
      .slice(0, 4)
  );
  /* Why each strong cluster sits where it does: the weakest required subject in
     its own best combination. That is the one to lift, and it differs from
     cluster to cluster — which is the whole point of showing it. */
  const held = rows.slice(0, 3).map((r) => {
    const weakest = r.chosen.slice().sort((a, b) => gradePts(S.grades[a] || "") - gradePts(S.grades[b] || ""))[0];
    return { n: r.n, weakest, grade: S.grades[weakest] || "" };
  });

  box.innerHTML = `
    <div class="page-head"><div><span class="eyebrow">Academics · ${PF_CLUSTERS.length} course clusters</span><h2 class="page-title">Cluster points</h2>
      <p class="page-sub"><span class="chip">w = √((r/48) × (t/84)) × 48</span><span class="chip">best-7 ${core.t}/84</span><span class="chip">${entered.length} graded</span></p></div>
      <div class="page-acts"><button class="btn btn-line btn-sm" data-nav="quiz">${ic("i-file", "sm")} Edit grades</button></div></div>

    <div class="grid g2" style="align-items:start">
      <section class="card">
        <div class="sec-head"><div><h3>Your best seven</h3><p class="tiny muted">The formula always takes English, Kiswahili and Mathematics, then your four strongest others. Edit a grade and the page recalculates.</p></div>
          <span class="chip lav">${core.t}/84</span></div>
        <div class="cp-seven">
          ${bestSeven
            .map((subj, i) => {
              const fixed = i < 3;
              return `<div class="cp-row${fixed ? " fixed" : ""}">
                <span class="cp-n">${i + 1}</span>
                <b>${esc(subj)}</b>
                ${fixed ? `<span class="chip tiny">always counted</span>` : ""}
                <select class="input cp-sel" data-grade="${esc(subj)}" aria-label="Grade for ${esc(subj)}">
                  ${GRADES.map((g) => `<option value="${g[0]}"${S.grades[subj] === g[0] ? " selected" : ""}>${g[0]}</option>`).join("")}
                </select>
                <span class="cp-pts">${gradePts(S.grades[subj] || "")}<small>/12</small></span>
              </div>`;
            })
            .join("")}
        </div>
        <p class="tiny muted" style="margin-top:10px">Anything below C+ (6 points) in a required slot is the usual reason a cluster comes back short.</p>
      </section>

      <div class="stack">
        <section class="card">
          <div class="sec-head"><div><h3>Your strongest cluster</h3><p class="tiny muted">${esc(top.n)}</p></div>
            <span class="chip green">${top.weighted >= 40 ? "high probability" : top.weighted >= 32 ? "competitive" : "below the usual cut-off"}</span></div>
          ${cpRing(top.weighted)}
          <div class="cmp-cell"><span>Required-subject points (r)</span><b>${top.r} / 48</b></div>
          <div class="cmp-cell"><span>Best-seven aggregate (t)</span><b>${top.t} / 84</b></div>
          <div class="cmp-cell"><span>Subjects meeting the C+ floor</span><b>${top.ok} / 4</b></div>
        </section>

        <section class="card">
          <div class="sec-head"><div><h3>What holds each cluster back</h3><p class="tiny muted">The weakest required subject in each cluster's own best combination.</p></div></div>
          <div class="act-list">${held
            .map(
              (h) => `<div class="act-row"><span class="act-ic tone-amber">${ic("i-target", "sm")}</span>
              <div class="act-body"><b>${esc(h.n)}</b>
                <p class="tiny muted">Weakest: <b style="color:var(--pine3)">${esc(h.weakest)} ${esc(h.grade || "—")}</b> — one grade lifts this cluster.</p></div>
              <button class="btn btn-ghost btn-sm" data-go="tutors" data-subj="${esc(h.weakest)}">${ic("i-cal", "sm")} Tutor</button></div>`
            )
            .join("")}</div>
          <p class="tiny muted" style="margin-top:10px">A cluster point figure is not an admission offer. The cut-off moves every cycle, and the required subjects are only indicative.</p>
        </section>
      </div>
    </div>

    <section class="card cp-learn">
      <div class="sec-head"><div><h3>What each cluster actually leads to</h3>
        <p class="tiny muted">A cluster is not a course — it is a family of degrees that share four required subjects. Read what you would study, and where it takes people, before you choose one.</p></div>
        <span class="chip lav">${PF_CLUSTERS.length} clusters</span></div>
      <div class="cp-learn-grid">
        ${rows
          .map((r, i) => {
            const info = CP_INFO[r.n] || {};
            const tone = CP_TONES[i % CP_TONES.length];
            const band = r.weighted >= 40 ? "reachable" : r.weighted >= 32 ? "competitive" : "below cut-off";
            return `<article class="cp-card sf-${tone}" data-cp="${i}">
              <header><span class="cp-badge">${i + 1}</span><b>${esc(r.n)}</b><span class="cp-band ${r.weighted >= 40 ? "good" : r.weighted >= 32 ? "mid" : "low"}">${esc(band)}</span></header>
              <div class="prog-chips">${r.chosen.map((x) => `<span class="chip tiny">${esc(x)} ${esc(S.grades[x] || "—")}</span>`).join("")}</div>
              <p class="cp-study"><b>You'd study</b> ${esc(info.study || "the degree programmes in this family")}</p>
              <p class="cp-lead"><b>It leads to</b> ${esc(info.leads || "careers that need these four subjects")}</p>
              ${info.watch ? `<p class="cp-watch">${ic("i-info", "sm")} ${esc(info.watch)}</p>` : ""}
              <footer><span class="cp-score">${r.weighted.toFixed(1)}<small>/48</small></span>
                <a class="btn btn-ghost btn-sm" href="${PF_ROOT}student/institutions.html?field=${encodeURIComponent(r.n)}" data-nav="institutions">Institutions</a></footer>
            </article>`;
          })
          .join("")}
      </div>
      <p class="tiny muted" style="margin-top:12px">${ic("i-shield", "sm")} The four required subjects come from KUCCPS programme requirements for this family; individual universities add their own conditions. Always check the programme page before you apply.</p>
    </section>

    <section class="card" style="margin-top:16px;padding:8px 6px">
      <div class="table-scroll"><table class="tbl" style="min-width:620px">
        <thead><tr><th>#</th><th>Course cluster</th><th>Best combination</th><th style="text-align:right">Weighted</th><th style="width:140px">Strength</th></tr></thead>
        <tbody>${rows
          .map(
            (
              r,
              i
            ) => `<tr><td style="font-family:var(--font-d);font-weight:800;color:${i === 0 ? "var(--pine)" : "var(--muted)"}">${i + 1}</td>
            <td><b style="color:var(--pine3)">${esc(r.n)}</b></td>
            <td><div class="prog-chips" style="margin:0">${r.chosen.map((x) => `<span class="chip tiny">${esc(x)} ${esc(S.grades[x] || "—")}</span>`).join("")}</div></td>
            <td style="text-align:right;font-family:var(--font-d);font-weight:800;font-size:16px">${r.weighted.toFixed(1)}</td>
            <td><div class="bar"><i style="width:${(r.weighted / 48) * 100}%"></i></div></td></tr>`
          )
          .join("")}</tbody></table></div></section>
    <p class="tiny muted" style="margin-top:12px">Definitions are indicative — confirm on <a href="https://students.kuccps.ac.ke/programmes/search/" target="_blank" rel="noopener">kuccps.ac.ke</a>. A cluster point figure is not an admission offer; the cut-off moves every cycle.</p>`;

  $$("[data-go]", box).forEach((b) =>
    b.addEventListener("click", () => go(b.dataset.go, b.dataset.subj ? { subject: b.dataset.subj } : null))
  );
  $$("[data-grade]", box).forEach((sel) =>
    sel.addEventListener("change", () => {
      S.grades[sel.dataset.grade] = sel.value;
      save();
      renderClusterView();
      toast(sel.dataset.grade + " set to " + sel.value, "i-check");
    })
  );
}

/* ---------- page boot ---------- */
renderClusterView();
reveal();
