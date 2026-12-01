/* Profile (/student/profile.html): picture, stage, details, data export.

   The picture is a first-class control here — an illustrated face, a coloured
   monogram, or a photo,
   with a colour of your choosing — because "change my pfp" should take one tap,
   not a hunt through settings. */
function renderProfile() {
  const box = $("#profileBox");
  if (!box) return;
  const p = S.profile;
  const who = p.name || sessionName() || "Guest";
  const s = stage();
  const fits = cbePathwayFit();

  box.innerHTML = `
    <div class="page-head"><div><span class="eyebrow">Account & data</span><h2 class="page-title">My profile</h2>
      <p class="page-sub"><span class="chip">${esc(s.label)}</span><span class="chip">${sb.live() ? "Supabase" : "Local demo"}</span></p></div></div>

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
        <input class="input" id="pfName" value="${esc(p.name || sessionName())}" autocomplete="name">
        <label class="flab" for="pfStage" style="margin-top:12px">Stage</label>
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
        <label class="flab" for="pfCounty" style="margin-top:12px">County</label>
        <select class="input" id="pfCounty">${COUNTIES.map((c) => `<option${(p.county || (SESSION && SESSION.county)) === c ? " selected" : ""}>${esc(c)}</option>`).join("")}</select>
        <label class="flab" for="pfSchool" style="margin-top:12px">School</label>
        <input class="input" id="pfSchool" value="${esc(p.school || "")}" placeholder="e.g. Nakuru High">
        <button class="btn btn-lime btn-block" id="pfSave" style="margin-top:16px">${ic("i-check", "sm")} Save profile</button>
      </section>

      <div class="stack">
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
          <div class="cmp-cell"><span>Learning areas entered</span><b>${stageSubjects().filter((x) => S.grades[x]).length} / ${stageSubjects().length}</b></div>
          <div class="cmp-cell"><span>Assessments logged</span><b>${S.assessments.length}</b></div>
          <div class="cmp-cell"><span>Shortlisted</span><b>${S.shortlist.length}</b></div>
          <div class="cmp-cell"><span>Sessions</span><b>${S.bookings.filter((b) => b.mine).length}</b></div>
          <div class="cmp-cell"><span>Messages blocked</span><b>${S.safetyLog.length}</b></div>
          <div class="cmp-cell"><span>Mode</span><b>${sb.live() ? "Supabase" : "Local demo"}</b></div>
        </section>
      </div>
    </div>

    <section class="card" id="pfLocker" style="margin-top:16px"></section>

    <div class="grid g2" style="margin-top:16px;align-items:start">
      <section class="card" id="pfShare"></section>
      <section class="card" id="pfDanger"></section>
    </div>`;

  const openPicker = () => openAvatarPicker();
  $("#pfAvatar").addEventListener("click", openPicker);
  $("#pfAvatar2").addEventListener("click", openPicker);
  $$("[data-pathway]", box).forEach((b) =>
    b.addEventListener("click", () => {
      S.profile.pathway = b.dataset.pathway;
      const path = cbePathway();
      S.profile.electives = path ? path.electives.slice(0, 3) : [];
      save();
      renderProfile();
      toast("Pathway set to " + path.label, "i-check");
    })
  );
  $("#pfSave").addEventListener("click", () => {
    S.profile.name = $("#pfName").value.trim();
    S.profile.stage = $("#pfStage").value;
    S.profile.county = $("#pfCounty").value;
    S.profile.school = $("#pfSchool").value.trim();
    save();
    renderShell();
    renderProfile();
    toast("Profile saved", "i-check");
  });
  $("#jsonExport").addEventListener("click", () => {
    const data = {
      profile: S.profile,
      stage: stageId(),
      grades: S.grades,
      targets: S.targets,
      assessments: S.assessments,
      result: S.result,
      shortlist: S.shortlist,
      exported: new Date().toISOString()
    };
    if (saveFile("pathfinder-my-data.json", JSON.stringify(data, null, 2), "application/json"))
      toast("My data exported", "i-download");
  });
  paintLocker();
  paintShare();
  paintDanger();
  const so = $("#pfSignOut");
  if (so) so.addEventListener("click", signOut);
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
      <p class="tiny muted">What this account holds. Files stay in this browser — nothing is uploaded to a server in this build.</p></div>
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
        <p class="tiny muted">A photo of the slip, or a PDF. Images up to 700 KB are kept and previewed; anything else is recorded by name.</p>
        <label class="btn btn-line btn-sm" for="docFile">${ic("i-upload", "sm")} Choose a file</label>
        <input type="file" id="docFile" accept="image/*,application/pdf" class="sr-file">
      </div>
    </div>
    <p class="tiny muted" style="margin-top:12px">Statuses here describe this device, not an official verification. No government portal is connected, and nothing on this page can confirm a certificate is genuine.</p>`;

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
    <p class="tiny muted" style="margin-top:10px">Nothing is emailed, texted or shared to another account in this build — these switches shape the file you download.</p>`;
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
    <p class="tiny muted" style="margin-top:10px">Clearing removes the profile, grades, sessions and documents held in this browser. It cannot be undone, and it does not touch an account on a server because this build has none.</p>`;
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
