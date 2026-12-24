/* Profile (/student/profile.html): picture, stage, details, data export.

   The picture is a first-class control here — an illustrated face, a coloured
   monogram, or a photo,
   with a colour of your choosing — because "change my pfp" should take one tap,
   not a hunt through settings. */
function pfMyRole() {
  if (SESSION && SESSION.role) return SESSION.role;
  return "student";
}
function pfRoleLabel(role) {
  return role === "admin" ? "Administrator" : role === "tutor" ? "Tutor" : "Student";
}

/* ---------- the subjects a learner actually sits ----------
   KCSE does not have twelve subjects. It has a compulsory core, a science
   requirement, a humanities requirement, and a person takes eight or nine in
   total; the rest of the twelve exist on the timetable so that schools can
   offer them. This is the picker, with the rules stated in the same words a
   teacher would use, and everything downstream (tracker, career check,
   overview, targets, aggregate) reads the result through mySubjects(). */
function pfSubjectCardHTML() {
  const s = stage();
  if (s.id === "senior") {
    const p = cbePathway();
    return `<section class="card">
      <div class="sec-head"><div><h3>Your subjects</h3><p class="tiny muted">Seven learning areas: four core, plus the three electives of your pathway.</p></div>
        <span class="chip lav">${esc(p ? p.label : "Pathway not chosen")}</span></div>
      <div class="pf-sub-list">${mySubjects().map((x) => `<span class="subj-chip on">${esc(x)}</span>`).join("")}</div>
      <p class="tiny muted" style="margin-top:8px">Change your pathway above and the electives change with it.</p>
    </section>`;
  }
  if (s.system === "cbc") {
    return `<section class="card">
      <div class="sec-head"><div><h3>Your learning areas</h3><p class="tiny muted">The core learning areas for ${esc(s.label)}.</p></div></div>
      <div class="pf-sub-list">${mySubjects().map((x) => `<span class="subj-chip on">${esc(x)}</span>`).join("")}</div>
    </section>`;
  }
  const chosen = new Set(mySubjects());
  return `<section class="card" id="pfSubjCard">
    <div class="sec-head"><div><h3>Subjects you take</h3>
      <p class="tiny muted">Pick the eight or nine you actually sit. Everything on this site — your average, your aggregate, the career check — uses this list and nothing else.</p></div>
      <span class="chip lime" id="pfSubCount">${chosen.size} chosen</span></div>
    <div class="pf-sub-list subj-pick" id="pfSubjPick">
      ${KCSE_GROUPS.map(
        (g) => `<div class="pf-sub-group"><span class="pf-sub-gl">${esc(g.label || "")}${
          g.locked ? ' <span class="chip" style="font-size:9px">compulsory</span>' : g.min ? ` <span class="chip" style="font-size:9px">at least ${g.min}</span>` : ""
        }${g.note ? " · " + esc(g.note) : ""}</span>${g.subs
          .map((sub) => `<button type="button" class="subj-chip${chosen.has(sub) ? " on" : ""}" data-pick="${esc(sub)}" aria-pressed="${chosen.has(sub)}">${esc(sub)}</button>`)
          .join("")}</div>`
      ).join("")}
    </div>
    <div class="pf-sub-why" id="pfSubWhy" role="status"></div>
    <button class="btn btn-line btn-sm" id="pfSubjSave" style="margin-top:10px">${ic("i-check", "sm")} Save subjects</button>
  </section>`;
}
function pfWireSubjectCard() {
  const pick = $("#pfSubjPick");
  if (!pick) return;
  const chosen = new Set(mySubjects());
  const count = $("#pfSubCount");
  const why = $("#pfSubWhy");
  const say = () => {
    if (!count) return;
    count.textContent = chosen.size + " chosen";
    const check = kcseSubjectCheck([...chosen]);
    if (why) {
      why.className = "pf-sub-why" + (check.ok ? " good" : "");
      why.textContent = check.ok
        ? "That is a valid KCSE combination."
        : check.problems.join(" · ");
    }
  };
  $$("[data-pick]", pick).forEach((b) =>
    b.addEventListener("click", () => {
      const sub = b.dataset.pick;
      if (chosen.has(sub)) chosen.delete(sub);
      else chosen.add(sub);
      b.classList.toggle("on", chosen.has(sub));
      b.setAttribute("aria-pressed", String(chosen.has(sub)));
      say();
    })
  );
  say();
  const saveBtn = $("#pfSubjSave");
  if (saveBtn)
    saveBtn.addEventListener("click", () => {
      const list = [...chosen];
      const check = kcseSubjectCheck(list);
      if (!check.ok) {
        toast("Not saved: " + check.problems[0], "i-info", true);
        return;
      }
      const res = pfSaveProfile({ subjects: list });
      toast(res.ok ? "Saved " + list.length + " subjects" : "This device refused the save", res.ok ? "i-check" : "i-info", !res.ok);
      if (res.ok) renderProfile();
    });
}

function renderProfile() {
  const box = $("#profileBox");
  if (!box) return;
  const p = S.profile;
  const role = pfMyRole();
  const isStudent = role === "student";
  const who = p.name || sessionName() || "Guest";
  const s = stage();
  const fits = cbePathwayFit();
  /* Only a learner has a stage, subjects and a school. An administrator used to
     land here and see a Form 3–4 chip and "12/12 learning areas" — the page was
     reading the learner defaults straight into an admin's face. Role decides
     what this page is about, not the stored default. */
  const stageBlock = !isStudent
    ? `<div class="pf-roleline"><span class="chip ${role === "admin" ? "pink" : "lav"}">${ic(role === "admin" ? "i-shield" : "i-user", "sm")} ${esc(pfRoleLabel(role))}</span>
         <span class="tiny muted">${role === "admin" ? "Full console access. Your role is changed by another administrator." : "You teach on PathFinder. Your verification lives on the Verification page."}</span></div>`
    : `<label class="flab" for="pfStage" style="margin-top:12px">Stage</label>
        <select class="input" id="pfStage">${PF_STAGES.map((x) => `<option value="${esc(x.label)}"${s.id === x.id ? " selected" : ""}>${esc(x.label)} — ${esc(x.system === "cbc" ? "CBC" : "8-4-4")}</option>`).join("")}</select>
        <p class="tiny muted" style="margin-top:6px">${esc(s.examNote || "This changes your subjects, grading scale and advice.")}</p>
        ${
          s.id === "senior"
            ? `<label class="flab" style="margin-top:12px">Senior pathway</label>
               <div class="cbe-paths">${CBE_PATHWAYS.map((x) => `<button type="button" class="cbe-path${cbePathway() && cbePathway().id === x.id ? " on" : ""}" data-pathway="${x.id}"><b>${esc(x.label)}</b><span>${esc(x.blurb)}</span></button>`).join("")}</div>`
            : s.system === "cbc"
              ? `<div class="cv-block" style="margin-top:12px"><b>Likely senior pathway</b><p class="tiny muted">From your levels: <b>${esc(fits[0] && fits[0].has ? fits[0].label : "not enough entered yet")}</b>. You will confirm this in Grade 10.</p></div>`
              : ""
        }
        <label class="flab" for="pfSchool" style="margin-top:12px">School</label>
        <input class="input" id="pfSchool" value="${esc(p.school || "")}" placeholder="e.g. Nakuru High">`;

  box.innerHTML = `
    <div class="page-head"><div><span class="eyebrow">Account &amp; data</span><h2 class="page-title">${isStudent ? "My profile" : "My account"}</h2>
      <p class="page-sub"><span class="chip ${role === "admin" ? "pink" : role === "tutor" ? "lav" : "mint"}">${esc(pfRoleLabel(role))}</span><span class="chip">${sb.live() ? "Supabase" : "This device"}</span>${isStudent ? `<span class="chip">${esc(s.label)}</span>` : ""}</p></div></div>

    <div class="grid g2" style="align-items:start">
      <section class="card">
        <div class="pf-hero">
          <button class="pf-av" id="pfAvatar" aria-label="Change your profile picture">${genAvatar(who, 96)}<span class="pf-av-badge">${ic("i-pencil", "sm")}</span></button>
          <div style="min-width:0">
            <b class="pf-name">${esc(who)}</b>
            <p class="tiny muted">Tap your picture to pick a new one — a face, a coloured monogram or a photo.</p>
            <button class="btn btn-line btn-sm" id="pfAvatar2" style="margin-top:10px">${ic("i-user", "sm")} Change picture</button>
          </div>
        </div>
        <div class="divider"></div>
        <label class="flab" for="pfName">Full name</label>
        <input class="input" id="pfName" value="${esc(p.name || sessionName() || "")}" autocomplete="name" placeholder="Your name as it should appear">
        <label class="flab" for="pfPhone" style="margin-top:12px">Phone (for WhatsApp and calls)</label>
        <input class="input" id="pfPhone" value="${esc(p.phone || "")}" inputmode="tel" autocomplete="tel" placeholder="07xx xxx xxx">
        <p class="tiny muted" style="margin-top:4px">Used when an admin or a tutor has to reach you. Never shown on your public profile.</p>
        <label class="flab" for="pfAlt" style="margin-top:12px">Alternative email (optional)</label>
        <input class="input" id="pfAlt" type="email" value="${esc(p.altEmail || "")}" placeholder="A second address — a parent's, or a school one">
        ${stageBlock}
        <label class="flab" for="pfCounty" style="margin-top:12px">${isStudent ? "County" : "Base county"}</label>
        <select class="input" id="pfCounty">${COUNTIES.map((c) => `<option${(p.county || (SESSION && SESSION.county)) === c ? " selected" : ""}>${esc(c)}</option>`).join("")}</select>
        <button class="btn btn-lime btn-block" id="pfSave" style="margin-top:16px">${ic("i-check", "sm")} Save profile</button>
        <p class="pf-savestate tiny" id="pfSaveState" role="status">${
          p.savedAt ? "Saved on this device · " + pfDateFromISO(String(p.savedAt).slice(0, 10)) : "Not saved yet"
        }</p>
      </section>

      <div class="stack">
        ${isStudent ? pfSubjectCardHTML() : ""}
        <section class="card">
          <div class="sec-head"><div><h3>Sign-in</h3><p class="tiny muted">How this account is identified.</p></div></div>
          <div class="cmp-cell"><span>Email</span><b>${esc((SESSION && SESSION.email) || "—")}</b></div>
          <div class="cmp-cell"><span>Role</span><b>${esc(pfRoleLabel(role))}</b></div>
          <div class="cmp-cell"><span>${isStudent ? "Stage" : "Access"}</span><b>${esc(isStudent ? s.label : role === "admin" ? "Console" : "Tutor desk")}</b></div>
          <p class="tiny muted" style="margin-top:10px">${role === "admin" ? "Another admin can change your role from User control. You cannot change your own." : "Only an administrator can change a role."}</p>
        </section>
        <section class="card">
          <div class="sec-head"><div><h3>Safety check</h3><p class="tiny muted">The rules you agreed to, and when.</p></div></div>
          ${safetySignatureHTML()}
        </section>
        <section class="card">
          <div class="sec-head"><div><h3>Your data, your control</h3><p class="tiny muted">Data Protection Act 2019 — export everything we hold.</p></div></div>
          <button class="btn btn-line btn-block" id="jsonExport">${ic("i-download", "sm")} Export my data (JSON)</button>
          ${SESSION ? `<button class="btn btn-ghost btn-block" id="pfSignOut" style="margin-top:10px">${ic("i-logout", "sm")} Sign out</button>` : `<button class="btn btn-ghost btn-block" data-nav="signin" style="margin-top:10px">Sign in to sync</button>`}
        </section>
        <section class="card">
          <div class="sec-head"><div><h3>At a glance</h3></div></div>
          ${
            isStudent
              ? `<div class="cmp-cell"><span>Subjects entered</span><b>${mySubjects().filter((x) => S.grades[x]).length} / ${mySubjects().length}</b></div>
                 <div class="cmp-cell"><span>Assessments logged</span><b>${S.assessments.length}</b></div>
                 <div class="cmp-cell"><span>Shortlisted</span><b>${S.shortlist.length}</b></div>
                 <div class="cmp-cell"><span>Sessions</span><b>${S.bookings.filter((b) => b.mine).length}</b></div>`
              : `<div class="cmp-cell"><span>Sessions on the platform</span><b>${(S.bookings || []).length}</b></div>
                 <div class="cmp-cell"><span>Accounts</span><b>${(ACCOUNTS || []).length}</b></div>
                 <div class="cmp-cell"><span>Reports open</span><b>${(S.reports || []).filter((r) => r.status !== "closed").length}</b></div>`
          }
          <div class="cmp-cell"><span>Messages blocked</span><b>${S.safetyLog.length}</b></div>
          <div class="cmp-cell"><span>Mode</span><b>${sb.live() ? "Supabase" : "Local demo"}</b></div>
        </section>
      </div>
    </div>

    ${isStudent ? `<section class="card" id="pfLocker" style="margin-top:16px"></section>

    <div class="grid g2" style="margin-top:16px;align-items:start">
      <section class="card" id="pfShare"></section>
      <section class="card" id="pfDanger"></section>
    </div>` : `<section class="card" id="pfDanger" style="margin-top:16px"></section>`}`;

  const openPicker = () => openAvatarPicker();
  $("#pfAvatar").addEventListener("click", openPicker);
  $("#pfAvatar2").addEventListener("click", openPicker);
  $$("[data-pathway]", box).forEach((b) =>
    b.addEventListener("click", () => {
      const res = pfSaveProfile({ pathway: b.dataset.pathway, electives: (CBE_PATHWAYS.find((x) => x.id === b.dataset.pathway) || {}).electives?.slice(0, 3) || [] });
      renderProfile();
      toast(res.ok ? "Pathway set to " + (cbePathway() || {}).label : "Pathway set, but the device could not store it", res.ok ? "i-check" : "i-info", !res.ok);
    })
  );
  $("#pfSave").addEventListener("click", () => {
    const name = $("#pfName").value.trim();
    const phone = $("#pfPhone").value.trim();
    const state = $("#pfSaveState");
    if (name.length < 2) {
      state.textContent = "Add your name before saving.";
      state.className = "pf-savestate tiny bad";
      $("#pfName").focus();
      return;
    }
    if (phone && !pfPhoneLooksReal(phone)) {
      state.textContent = "That phone number looks short — use the 07xx or 2547xx form.";
      state.className = "pf-savestate tiny bad";
      $("#pfPhone").focus();
      return;
    }
    const patch = {
      name,
      phone,
      altEmail: ($("#pfAlt") || {}).value ? $("#pfAlt").value.trim() : "",
      county: $("#pfCounty").value,
      savedAt: new Date().toISOString()
    };
    if (isStudent) {
      patch.stage = $("#pfStage").value;
      patch.school = $("#pfSchool").value.trim();
    }
    /* the one write that matters is the profile's own, and it reports back */
    const res = pfSaveProfile(patch);
    if (SESSION) {
      SESSION.name = name;
      SESSION.phone = phone;
      if (isStudent) SESSION.county = patch.county;
      store.set("pf-session-v1", SESSION);
      const acc = (ACCOUNTS || []).find((a) => a.id === SESSION.id);
      if (acc) {
        acc.name = name;
        acc.phone = phone;
        if (isStudent) acc.county = patch.county;
        saveAccounts();
      }
    }
    renderShell();
    renderProfile();
    const now = $("#pfSaveState");
    if (res.ok) {
      now.textContent = "Saved on this device · " + new Date().toLocaleTimeString();
      now.className = "pf-savestate tiny good";
      toast("Profile saved", "i-check");
      if (typeof sb !== "undefined" && sb.live && sb.live() && SESSION)
        sb.patch("profiles", "id=eq." + encodeURIComponent(SESSION.id), {
          name,
          county: patch.county || null,
          school: isStudent ? patch.school || null : null,
          /* the stage is on this page too, so leaving it out of the live write
             meant a learner changed it, saw "Saved", and found it unchanged
             after the next sign-in */
          stage: isStudent ? patch.stage || null : null
        }).catch(() => {});
    } else if (res.reason === "picture") {
      now.textContent = "Saved, but your picture was too big for this browser and was reset to initials.";
      now.className = "pf-savestate tiny bad";
      toast("Saved — the picture did not fit, so it went back to initials", "i-info", true);
    } else {
      now.textContent = "Not saved: this browser refused the write. Free some space and try again.";
      now.className = "pf-savestate tiny bad";
      toast("This device refused the save — nothing was changed", "i-info", true);
    }
  });
  pfWireSubjectCard();
  /* A data-protection export is a document, not a JSON dump: a person has a
     right to see what is held about them in a form they can read. */
  $("#jsonExport").addEventListener("click", () => {
    const p = S.profile || {};
    const rowsOf = (obj) => Object.entries(obj || {}).map(([k, v]) => [k.replace(/_/g, " "), typeof v === "object" ? JSON.stringify(v) : String(v == null ? "" : v)]);
    return pfExportPDF({
      title: "Everything we hold about you",
      subtitle: "Data Protection Act, 2019 · subject access export",
      chips: [role, stageId()],
      sections: [
        { type: "rows", heading: "Account and profile", items: [
          ["Name", p.name || (SESSION && SESSION.name) || ""],
          ["Email", (SESSION && SESSION.email) || ""],
          ["Alternative email", p.altEmail || "not given"],
          ["Phone", p.phone || "not given"],
          ["County", p.county || "not given"],
          ["Stage", (stage() || {}).label || ""],
          ["Role", role]
        ] },
        { type: "table", heading: "Grades on file", head: ["Subject", "Grade"], rows: rowsOf(S.grades), empty: "No grades entered." },
        { type: "table", heading: "Assessments", head: ["Date", "Subject", "Score", "Target"], rows: (S.assessments || []).map((a) => [a.date, a.subj, a.score, (S.targets || {})[a.subj] || ""]), align: ["", "", "num", ""], empty: "Nothing logged." },
        { type: "table", heading: "Career check result", head: ["Field", "Answer"], rows: rowsOf(S.result), empty: "You have not taken the career check." },
        { type: "text", heading: "What this file is", body: [
          "This is everything PathFinder holds about your account on this device: the profile you filled in, the grades and scores you typed, and the result of your career check.",
          "It does not include messages, which are stored per conversation and can be read in the app, or payment records, which are receipts issued by M-Pesa and kept by the paybill.",
          "Nothing here has been shared with a third party. Data is never sold."
        ] }
      ],
      note: "Generated at your request from your own account. Keep it somewhere private: it identifies you.",
      sign: true
    });
  });
  if ($("#pfLocker")) paintLocker();
  if ($("#pfShare")) paintShare();
  paintDanger();
  const so = $("#pfSignOut");
  if (so) so.addEventListener("click", signOut);
}

/* A Kenyan mobile number, loosely: 07xx/01xx, +2547xx, or 2541xx. Long enough
   that a five-digit typo is caught, loose enough that nobody is blocked. */
function pfPhoneLooksReal(v) {
  const d = String(v || "").replace(/[^\d+]/g, "");
  return /^(\+?254|0)?[17]\d{8}$/.test(d);
}

/* ============================================================
   The document locker and the sharing centre.

   The locker lists what this account can actually prove it holds: the picture
   it set, the safety check it signed, the guardian it named, and any file the
   learner added. Nothing is "verified" here, because there is no reviewer in
   this build — the status column says "on this device" and means it.
   ============================================================ */
const DOC_KINDS = [
  {
    k: "kcse",
    t: "KCSE result slip",
    d: "The slip with your index number — the number everything else is matched by."
  },
  { k: "id", t: "National ID or birth certificate", d: "Names must match the ones on your registration." },
  { k: "fees", t: "Fee statement or admission letter", d: "Only if a bursary or a sponsor asks for one." }
];

function profileDocs() {
  S.docs = Array.isArray(S.docs) ? S.docs : [];
  return S.docs;
}

function lockerRows() {
  /* one source of truth for "signed": the onboarding record the profile card
     above reads too, so the locker can never disagree with it */
  const r = (S.onboarding && S.onboarding[typeof onbUid === "function" ? onbUid() : ""]) || null;
  const signed = r && r.completed ? r.signed || { legacy: true } : null;
  const guardian =
    (r && r.guardian && r.guardian.name) || (r && r.signed && r.signed.guardian && r.signed.guardian.name);
  const rows = [];
  const av = (S.profile && S.profile.avatar) || { kind: "initials" };
  const avKind =
    av.kind === "photo"
      ? "A photo you took or chose"
      : av.kind === "face"
        ? "An illustrated face"
        : "Still the initials";
  rows.push({
    icon: "i-image",
    title: "Profile picture",
    meta: avKind,
    ok: av.kind !== "initials",
    note: "Used on your profile card and in chat."
  });
  rows.push({
    icon: "i-shield",
    title: "Safety check",
    meta: signed
      ? signed.legacy
        ? `Signed before ${SAFETY_VERSION}`
        : `Signed ${pfDateFromISO(String(signed.ts || "").slice(0, 10)) || ""}`
      : "Not signed yet",
    ok: !!signed,
    note: signed
      ? signed.name
        ? `Signed as ${signed.name}.`
        : "Completed during onboarding on this account."
      : "The rules you accept before messaging a tutor."
  });
  if (guardian)
    rows.push({
      icon: "i-users",
      title: "Guardian on record",
      meta: guardian,
      ok: true,
      note: "Named during onboarding. No message is ever sent to them from here."
    });
  profileDocs().forEach((d) => {
    rows.push({
      icon: d.type && d.type.indexOf("image") === 0 ? "i-image" : "i-file",
      title: d.name,
      meta: `${Math.round((d.size || 0) / 1024)} KB · added ${pfDateFromISO(String(d.ts || "").slice(0, 10)) || ""}`,
      ok: !!d.data,
      note: d.data
        ? "Held in this browser only — it is not uploaded anywhere."
        : "The file was too large to keep, so only its name is recorded.",
      doc: d
    });
  });
  return rows;
}

function paintLocker() {
  const box = $("#pfLocker");
  if (!box) return;
  const rows = lockerRows();
  box.innerHTML = `
    <div class="sec-head"><div><h3>Document locker</h3>
      <p class="tiny muted">Held in this browser, not on a server.</p></div>
      <span class="chip">${rows.filter((x) => x.ok).length}/${rows.length} held</span></div>
    <div class="doc-grid">
      ${rows
        .map(
          (x, i) => `<div class="doc-card${x.ok ? " on" : ""}">
        <div class="doc-top"><span class="doc-ic">${ic(x.icon, "sm")}</span>${x.ok ? `<span class="chip green">${ic("i-check", "sm")} held</span>` : `<span class="chip amber">missing</span>`}</div>
        <b class="doc-title">${esc(x.title)}</b>
        <p class="tiny muted">${esc(x.meta || "")}</p>
        <p class="doc-note">${esc(x.note)}</p>
        <div class="doc-acts">
          ${x.doc ? `<button class="btn btn-ghost btn-sm" data-doc-view="${i}">${ic("i-search", "sm")} View</button><button class="btn btn-ghost btn-sm" data-doc-del="${esc(x.doc.id)}">${ic("i-x", "sm")} Remove</button>` : ""}
        </div>
      </div>`
        )
        .join("")}
      <div class="doc-card add">
        <div class="doc-top"><span class="doc-ic">${ic("i-upload", "sm")}</span></div>
        <b class="doc-title">Add a document</b>
        <p class="tiny muted">Photo or PDF, up to 700 KB.</p>
        <label class="btn btn-line btn-sm" for="docFile">${ic("i-upload", "sm")} Choose a file</label>
        <input type="file" id="docFile" accept="image/*,application/pdf" class="sr-file">
      </div>
    </div>
    <p class="tiny muted" style="margin-top:12px">This device only — no government portal is connected.</p>`;

  const file = $("#docFile", box);
  if (file)
    file.addEventListener("change", () => {
      const f = file.files && file.files[0];
      if (!f) return;
      const isImg = (f.type || "").indexOf("image/") === 0;
      const keep = isImg && f.size <= 700 * 1024;
      const add = (data) => {
        S.docs.push({
          id: Date.now(),
          name: f.name,
          type: f.type,
          size: f.size,
          ts: Date.now(),
          data: data || ""
        });
        save();
        paintLocker();
        toast(data ? "Document kept on this device" : "Document recorded by name", data ? "i-check" : "i-info");
      };
      if (keep) {
        const reader = new FileReader();
        reader.onload = () => add(String(reader.result || ""));
        reader.onerror = () => add("");
        reader.readAsDataURL(f);
      } else add("");
      file.value = "";
    });

  $$("[data-doc-del]", box).forEach((b) =>
    b.addEventListener("click", () => {
      S.docs = profileDocs().filter((d) => String(d.id) !== String(b.dataset.docDel));
      save();
      paintLocker();
      toast("Removed from the locker", "i-x");
    })
  );

  $$("[data-doc-view]", box).forEach((b) =>
    b.addEventListener("click", () => {
      const rows2 = lockerRows();
      const row = rows2[+b.dataset.docView];
      if (!row || !row.doc) return;
      const d = row.doc;
      openModal(
        `<div class="modal-head"><h3>${esc(d.name)}</h3><button class="btn btn-ghost btn-sm" data-close>${ic("i-x", "sm")}</button></div>
         ${
           d.data
             ? `<img src="${d.data}" alt="${esc(d.name)}" style="width:100%;border-radius:14px;border:1px solid var(--line)">`
             : `<div class="empty">${ic("i-file")}<p class="small muted">Only the name of this file was kept, so there is nothing to preview.</p></div>`
         }
         <p class="tiny muted" style="margin-top:12px">${Math.round((d.size || 0) / 1024)} KB · stored in this browser only</p>`
      );
      const close = $("#modalBox [data-close]");
      if (close) close.addEventListener("click", closeModal);
    })
  );
}

function paintShare() {
  const box = $("#pfShare");
  if (!box) return;
  S.share = Object.assign({ packProgress: false, packNotes: true, guardian: !!S.shareGuardian }, S.share || {});
  const sw = (
    k,
    title,
    note,
    val
  ) => `<label class="rule-row" style="padding:11px 0;border-bottom:1px solid var(--line)">
      <div><b>${esc(title)}</b><span class="tiny muted" style="display:block">${esc(note)}</span></div>
      <input type="checkbox" data-share="${k}"${val ? " checked" : ""} aria-label="${esc(title)}">
    </label>`;
  box.innerHTML = `
    <div class="sec-head"><div><h3>Sharing centre</h3><p class="tiny muted">Three switches, each with one visible effect.</p></div></div>
    ${sw("guardian", "Keep a guardian summary", "Lets the tracker build a summary you can hand over.", S.share.guardian)}
    ${sw("packProgress", "Put my grades in the session pack", "Adds a one-line academic summary to the pack you download.", S.share.packProgress)}
    ${sw("packNotes", "Put my notes in the session pack", "Turn this off and the pack carries the focus list only.", S.share.packNotes)}
    <p class="tiny muted" style="margin-top:10px">These switches shape the file you download. Nothing is sent to anyone.</p>`;
  $$("[data-share]", box).forEach((cb) =>
    cb.addEventListener("change", () => {
      S.share[cb.dataset.share] = cb.checked;
      if (cb.dataset.share === "guardian") S.shareGuardian = cb.checked;
      save();
      toast(cb.checked ? "On" : "Off", "i-shield");
    })
  );
}

function paintDanger() {
  const box = $("#pfDanger");
  if (!box) return;
  box.innerHTML = `
    <div class="sec-head"><div><h3>Data on this device</h3><p class="tiny muted">Data Protection Act 2019 — take it, or clear it.</p></div></div>
    <button class="btn btn-line btn-block" id="jsonExport2">${ic("i-download", "sm")} Download everything (JSON)</button>
    <button class="btn btn-ghost btn-block" id="pfWipe" style="margin-top:10px">${ic("i-x", "sm")} Clear this device</button>
    <p class="tiny muted" style="margin-top:10px">Removes the profile, grades, sessions and documents in this browser. Not reversible.</p>`;
  $("#jsonExport2", box).addEventListener("click", () => {
    const all = {
      profile: S.profile,
      stage: stageId(),
      grades: S.grades,
      targets: S.targets,
      assessments: S.assessments,
      bookings: (S.bookings || []).filter((b) => b.mine),
      docs: (profileDocs() || []).map((d) => ({ name: d.name, size: d.size, ts: d.ts })),
      share: S.share,
      result: S.result,
      exported: new Date().toISOString()
    };
    if (saveFile("pathfinder-my-data.json", JSON.stringify(all, null, 2), "application/json"))
      toast("Your data was downloaded", "i-download");
  });
  $("#pfWipe", box).addEventListener("click", () => {
    openModal(
      `<div class="modal-head"><h3>Clear this device?</h3></div>
       <p class="small muted">This deletes the profile, grades, assessments, sessions, notes and documents held in this browser. There is no server copy to restore from.</p>
       <div style="display:flex;gap:8px;margin-top:16px;flex-wrap:wrap">
         <button class="btn btn-ghost" data-close>${ic("i-back", "sm")} Keep my data</button>
         <button class="btn btn-dark" id="pfWipeGo">${ic("i-x", "sm")} Clear everything</button>
       </div>`
    );
    const close = $("#modalBox [data-close]");
    if (close) close.addEventListener("click", closeModal);
    $("#pfWipeGo").addEventListener("click", () => {
      try {
        ["pf-session-v1", "pf-state-v1", "pf-accounts-v1"].forEach((k) => localStorage.removeItem(k));
      } catch (e) {}
      closeModal();
      location.href = PF_ROOT + "index.html";
    });
  });
}

/* ---------- page boot ---------- */
renderProfile();
reveal();
