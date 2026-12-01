/* Session room (/student/room.html?b=<booking id>) — the agreed slot, a focus
   list and shared notes for one session. It is a text room on purpose: there is
   no audio, no video and no recording, and the page says so rather than dressing
   up a mock call. Both sides open the same page from My sessions. */
const ROOM_FOCUS = {
  Mathematics: ["Algebra and indices", "Trigonometry identities", "Statistics and probability", "Calculus basics"],
  Physics: ["Circuits and Ohm's law", "Waves and sound", "Electromagnetism", "Practical write-up"],
  Chemistry: ["Organic reaction schemes", "Mole calculations", "Practical titration", "Periodic trends"],
  Biology: ["Genetics crosses", "Transport in plants", "Ecology and adaptation", "Practical drawing"],
  English: ["Comprehension strategy", "Essay structure", "Set-text quotes", "Grammar and punctuation"],
  Kiswahili: ["Insha structure", "Fasihi na mazoezi", "Ufahamu", "Sarufi"],
  "Computer Studies": ["Data representation", "Algorithms and flowcharts", "Databases", "Networks"],
  Business: ["Ledger entries", "Ratio analysis", "Business structures", "Case study answers"]
};
function roomFocus(subject) {
  const hit = Object.keys(ROOM_FOCUS).find((k) =>
    String(subject || "")
      .toLowerCase()
      .includes(k.toLowerCase())
  );
  return (
    ROOM_FOCUS[hit] || ["Walk through the topic", "Mark my attempt", "Fix the weak step", "Plan what to revise next"]
  );
}
function renderRoom() {
  const box = $("#roomBox");
  if (!box) return;
  if (!SESSION) {
    box.innerHTML = typeof lockedHTML === "function" ? lockedHTML("student") : "";
    return;
  }
  const role = meRole();
  const id = new URLSearchParams(location.search).get("b");
  const b = (S.bookings || []).find((x) => String(x.id) === String(id) || (x.mine && !id && x.status === "Confirmed"));
  if (!b) {
    box.innerHTML = `<div class="page-head"><div><span class="eyebrow">Session room</span>
        <h2 class="page-title">No session open</h2>
        <p class="page-sub">A room exists per request — open it from My sessions.</p></div></div>
      <div class="empty">${ic("i-cal")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:6px">Nothing to open yet</b>
        <p class="small" style="max-width:420px;margin:0 auto 16px">Send a request, and when a tutor confirms it you can open the room from My sessions.</p>
        <a class="btn btn-lime" href="${urlFor("sessions")}" data-nav="sessions">My sessions</a></div>`;
    return;
  }
  const t = (PF_TUTORS || []).find((x) => x.id === b.tutorId) || { name: b.tutor || "Tutor", subjects: [], rate: 450 };
  const otherName = role === "tutor" ? b.learner || "Learner" : t.name;
  const focus = roomFocus(b.subject);
  b.done = Array.isArray(b.done) ? b.done : [];
  const msgs = (S.msgs && S.msgs[b.id]) || [];
  const last = msgs.slice(-3);

  box.innerHTML = `<div class="page-head"><div>
      <span class="eyebrow">Session room · ${esc(b.status || "Requested")}</span>
      <h2 class="page-title">${esc(b.subject || "Session")}</h2>
      <p class="page-sub"><span class="chip ${b.status === "Confirmed" ? "green" : "amber"}">${esc(b.status || "Requested")}</span>
        <span class="chip">${ic("i-cal", "sm")} ${esc(b.slot || "Slot TBC")}</span>
        <span class="chip">${ic("i-pin", "sm")} ${esc(b.mode || "Online")}</span>
        <span class="chip">${ic("i-users", "sm")} ${esc(otherName)}</span></p>
    </div><div class="page-acts">
      <button class="btn btn-ghost btn-sm" data-nav="sessions">${ic("i-back", "sm")} My sessions</button>
      <button class="btn btn-lime btn-sm" id="roomChat">${ic("i-chat", "sm")} Open chat</button>
    </div></div>
    <div class="alert-mock" style="margin-bottom:16px">${ic("i-info", "sm")} <b>This is a text room.</b> No audio, video or recording is transmitted or stored — the room holds the focus list, the shared notes and the link to your filtered chat. Say so out loud if either side expected a call.</div>
    <div class="grid g2" style="align-items:start">
      <div class="stack">
        <div class="card"><div class="sec-head"><div><h3>${ic("i-target", "sm")} Session focus</h3>
            <p class="tiny muted">Tick what you covered. This is what the session pack records.</p></div>
            <span class="chip" id="roomDone">0 / ${focus.length}</span></div>
          ${b.note ? `<div class="alert-violet" style="margin-bottom:12px">${ic("i-file", "sm")} <b>Asked for:</b> ${esc(b.note)}</div>` : ""}
          <div class="ac-list" id="roomFocus">
            ${focus
              .map(
                (f, i) =>
                  `<label class="checkline"><input type="checkbox" data-focus="${i}"${b.done.includes(i) ? " checked" : ""}> <span>${esc(f)}</span></label>`
              )
              .join("")}
          </div>
        </div>
        <div class="card"><div class="sec-head"><div><h3>${ic("i-file", "sm")} Shared notes</h3>
            <p class="tiny muted">Saved to this session only. Nothing here is published.</p></div></div>
          <textarea class="input" id="roomNotes" rows="6" placeholder="What was covered, what is still shaky, what to do before next time…">${esc(b.notes || "")}</textarea>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
            <button class="btn btn-lime btn-sm" id="roomSave">${ic("i-check", "sm")} Save notes</button>
            <button class="btn btn-ghost btn-sm" id="roomPack">${ic("i-download", "sm")} Session pack</button>
          </div>
          <p class="tiny muted" style="margin-top:8px" id="roomSavedNote"></p>
        </div>
      </div>
      <div class="stack">
        <div class="card"><div class="sec-head"><div><h3>${ic("i-chat", "sm")} Chat</h3>
            <p class="tiny muted">Filtered: phone numbers, handles and links are refused.</p></div></div>
          <div class="ac-list">
            ${
              last.length
                ? last
                    .map(
                      (m) =>
                        `<div class="ac-li"><span class="ac-dot ${m.from === "me" ? "green" : ""}">${ic("i-chat")}</span><div class="ac-mid"><b>${m.from === "me" ? "You" : esc(otherName)}</b><span>${esc(m.text)}</span></div></div>`
                    )
                    .join("")
                : `<div class="ac-empty" style="padding:14px">${ic("i-chat")}<b>No messages yet</b><p>The first message opens the thread.</p></div>`
            }
          </div>
          <button class="btn btn-ghost btn-sm btn-block" id="roomChat2" style="margin-top:10px">${ic("i-send", "sm")} Write a message</button>
        </div>
        <div class="card"><div class="sec-head"><div><h3>${ic("i-shield", "sm")} Room rules</h3></div></div>
          <div class="ac-list">
            ${[
              ["i-lock", "No contact details", "Numbers, emails, handles and links are blocked in every message."],
              ["i-users", "A guardian knows", "Under-18 learners need a guardian aware of the slot and the focus."],
              [
                "i-coins",
                "Nothing is paid here",
                "No fee is charged or held in this build — the rate is a published number."
              ]
            ]
              .map(
                ([i2, ttl, txt]) =>
                  `<div class="ac-li"><span class="ac-dot green">${ic(i2)}</span><div class="ac-mid"><b>${esc(ttl)}</b><span>${esc(txt)}</span></div></div>`
              )
              .join("")}
          </div>
        </div>
      </div>
    </div>`;

  const paintDone = () => {
    const el = $("#roomDone");
    if (el) el.textContent = `${b.done.length} / ${focus.length}`;
    /* the tutor's session log reads this back: coverage is a real fraction of
       the focus list, not a percentage invented for a chart */
    if (b.focusTotal !== focus.length) {
      b.focusTotal = focus.length;
      save();
    }
  };
  $$("[data-focus]", box).forEach((cb) =>
    cb.addEventListener("change", () => {
      const i = +cb.dataset.focus;
      b.done = cb.checked ? [...new Set([...b.done, i])] : b.done.filter((x) => x !== i);
      save();
      paintDone();
    })
  );
  $("#roomSave").addEventListener("click", () => {
    b.notes = $("#roomNotes").value.trim();
    save();
    $("#roomSavedNote").textContent =
      `Saved ${new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} — on this device and in your account.`;
    toast("Notes saved to this session", "i-check");
  });
  $("#roomPack").addEventListener("click", () => {
    /* The learner's own switches decide what the pack carries (the sharing
       centre on the profile). A pack is a file they hand over, so it is their
       choice what leaves the room. */
    const share = Object.assign({ packProgress: false, packNotes: true }, S.share || {});
    const gradesLine = (() => {
      if (!share.packProgress) return "";
      const subs = stageSubjects().filter((x) => S.grades[x]);
      return subs.length ? `Grades: ${subs.map((x) => x + " " + S.grades[x]).join(", ")}` : "Grades: none entered yet";
    })();
    const lines = [
      `PathFinder Kenya — session pack`,
      `Session: ${b.subject || "Session"} · ${b.slot || "Slot TBC"} · ${b.mode || "Online"}`,
      `Tutor: ${t.name}${b.learner ? " · Learner: " + b.learner : ""}`,
      `Status: ${b.status || "Requested"}`,
      ``,
      `FOCUS`,
      ...focus.map((f, i) => `  [${b.done.includes(i) ? "x" : " "}] ${f}`),
      ``,
      `NOTES`,
      share.packNotes ? b.notes || "(no notes yet)" : "(kept out of the pack by your sharing settings)",
      ``
    ];
    if (gradesLine) lines.push(gradesLine, ``);
    lines.push(`No audio, video or recording was captured. Generated ${new Date().toISOString()}`);
    saveFile(`pathfinder-session-${b.id}.txt`, lines.join("\n"), "text/plain;charset=utf-8");
    toast("Session pack downloaded", "i-download");
  });
  /* the lesson stays on screen, so the room opens the chat over it */
  const openTheChat = () => openChat(b.id, role === "tutor" ? "tutor" : "learner", true);
  $("#roomChat").addEventListener("click", openTheChat);
  $("#roomChat2").addEventListener("click", openTheChat);
  paintDone();
  reveal();
}
renderRoom();
