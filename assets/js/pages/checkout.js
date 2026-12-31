/* Safeguarded checkout (/student/checkout.html): the same request the quick
   modal makes, laid out so a learner (or a guardian) can see every part of it
   before it is sent — who, what, when, the focus, and what the fee is and is
   not. Sending the request takes no money: it goes to a reviewer exactly as it
   does from the tutor list, and the fee is paid by M-Pesa once the tutor has
   confirmed the slot. */
function renderCheckout() {
  const box = $("#checkoutBox");
  if (!box) return;
  if (!SESSION || SESSION.role !== "student") {
    box.innerHTML = typeof lockedHTML === "function" ? lockedHTML("student") : "";
    return;
  }
  /* the connection test lives beside the checkout, where a person looks for
     "how do I know the money side works?" */
  const testCard = typeof pfPayTestPanel === "function" ? pfPayTestPanel() : "";
  const params = new URLSearchParams(location.search);
  const wantTutor = params.get("tutor") || params.get("t") || "";
  const list = activeTutors();
  /* same rule as the directory: on a build with a backend, the list is read once
     and the page waits for it rather than pretending nobody teaches here */
  if (!list.length && typeof pfLiveDeploy === "function" && pfLiveDeploy() && !PF_LIVE_TUTORS.loadedAt) {
    box.innerHTML = `<div class="empty"><b style="display:block;color:var(--pine3);font-family:var(--font-d)">Loading tutors…</b><p class="small">Reading the verified tutors from PathFinder.</p></div>`;
    if (!PF_LIVE_TUTORS.loading) {
      PF_LIVE_TUTORS.loading = true;
      tutorDirectoryLoad()
        .catch(() => {
          PF_LIVE_TUTORS.error = true;
        })
        .then(() => {
          PF_LIVE_TUTORS.loading = false;
          PF_LIVE_TUTORS.loadedAt = PF_LIVE_TUTORS.loadedAt || Date.now();
          renderCheckout();
        });
    }
    return;
  }
  if (!list.length) {
    box.innerHTML = `<div class="page-head"><div><span class="eyebrow">Booking · step 2 of 2</span>
        <h2 class="page-title">Safeguarded checkout</h2>
        <p class="page-sub">No tutor is available to book right now.</p></div></div>
      <div class="empty">${ic("i-users")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:6px">No verified tutors yet</b>
        <p class="small" style="max-width:420px;margin:0 auto 16px">A tutor only appears once a reviewer has recorded their checks.</p>
        <a class="btn btn-lime" href="${urlFor("tutors")}" data-nav="tutors">Back to the tutor centre</a></div>`;
    return;
  }
  let t = list.find((x) => x.id === wantTutor) || list[0];
  let subj =
    params.get("subject") && t.subjects.includes(params.get("subject")) ? params.get("subject") : t.subjects[0];
  /* what the calendar reported: the date, the band, and the sentence both the
     summary and the request use */
  let pick = {};
  let mode = t.mode === "inperson" ? "In-person" : "Online";

  box.innerHTML = `<div class="page-head"><div>
      <span class="eyebrow">Booking · step 2 of 2</span>
      <h2 class="page-title">Safeguarded checkout</h2>
      <p class="page-sub"><span class="chip lime">${ic("i-shield", "sm")} Reviewer sees it first</span><span class="chip">${ic("i-coins", "sm")} Fee by M-Pesa after the tutor confirms</span><span class="chip">${ic("i-chat", "sm")} Contact details stay hidden</span></p>
    </div><div class="page-acts"><a class="btn btn-ghost btn-sm" href="${urlFor("tutors")}" data-nav="tutors">${ic("i-back", "sm")} Change tutor</a></div></div>
    <div class="alert-mock" style="margin-bottom:16px">${ic("i-info", "sm")} Sending a request is <b>free, and nothing is charged here</b>. The total below is the tutor's published rate for one slot, so the price is never a surprise. Once the tutor confirms, you pay by <b>M-Pesa</b> from Scheduled sessions — a prompt on your phone, no card, no deposit.</div>
    <div class="grid g2" style="align-items:start">
      <div class="stack">
        <div class="card"><div class="sec-head"><div><h3>${ic("i-users", "sm")} 1 · The tutor</h3><p class="tiny muted">A badge follows a reviewer's record, not a claim on a profile.</p></div></div>
          <label class="flab" for="coTutor">Tutor</label>
          <select class="input" id="coTutor">${list
            .map(
              (x) =>
                `<option value="${x.id}"${x.id === t.id ? " selected" : ""}>${esc(x.name)} · ${esc(x.subjects.join(", "))} · KES ${x.rate}/hr</option>`
            )
            .join("")}</select>
          <div id="coTutorCard" style="margin-top:12px"></div>
        </div>
        <div class="card"><div class="sec-head"><div><h3>${ic("i-cal", "sm")} 2 · What and when</h3><p class="tiny muted">Slots are the weekly windows the tutor published.</p></div></div>
          <label class="flab">Subject</label>
          <div class="prog-chips" id="coSubj" style="margin-bottom:14px"></div>
          <label class="flab">Which day</label>
          <div id="coCal" style="margin-bottom:14px"></div>
          <label class="flab">What time</label>
          <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:14px" id="coSlots" data-cal-times></div>
          <label class="flab">Mode</label>
          <div class="prog-chips" id="coMode"></div>
        </div>
        <div class="card"><div class="sec-head"><div><h3>${ic("i-file", "sm")} 3 · The focus</h3><p class="tiny muted">Two lines here save the first ten minutes of the session.</p></div></div>
          <label class="flab" for="coNote">What should the session cover?</label>
          <textarea class="input" id="coNote" rows="3" placeholder="e.g. Chemistry Paper 2 — organic reaction schemes and the esterification mechanism"></textarea>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px" id="coChips"></div>
        </div>
        <div class="card"><div class="sec-head"><div><h3>${ic("i-shield", "sm")} 4 · Guardian &amp; safety</h3><p class="tiny muted">These are the rules the request is held to.</p></div></div>
          <label class="checkline"><input type="checkbox" id="coGuardian"> <span>A parent or guardian knows about this session, and I have read the safety rules.</span></label>
          <div class="ac-list" style="margin-top:6px">
            ${[
              [
                "i-shield",
                "No contact details, ever",
                "Phone numbers, emails, @handles and links are blocked in the request and in chat."
              ],
              [
                "i-pin",
                "Online first, or a public place",
                "First sessions are online or in a public venue — never a private home, never alone."
              ],
              [
                "i-lock",
                "Nothing paid up front",
                "No deposit and no registration fee. The only money is the session itself, by M-Pesa, after the tutor confirms. Anyone who asks for more is reported."
              ],
              [
                "i-users",
                "A reviewer reads it first",
                "An admin approves the match before a tutor ever sees the request."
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
      <div class="stack">
        <div class="card" id="coSum"></div>
        <div class="card"><div class="sec-head"><div><h3>${ic("i-lock", "sm")} What a request does not do</h3></div></div>
          <div class="ac-list">
            ${[
              [
                "i-coins",
                "It does not charge you",
                "Nothing is debited, held or refunded — there is no account and no escrow."
              ],
              [
                "i-lock",
                "It does not share your number",
                "The reviewer holds contact details; the tutor does not get them from here."
              ],
              [
                "i-chat",
                "It does not lock the slot",
                "A slot is a weekly window until the tutor confirms it in writing."
              ]
            ]
              .map(
                ([i2, ttl, txt]) =>
                  `<div class="ac-li"><span class="ac-dot amber">${ic(i2)}</span><div class="ac-mid"><b>${esc(ttl)}</b><span>${esc(txt)}</span></div></div>`
              )
              .join("")}
          </div>
        </div>
        <div class="card"><div class="sec-head"><div><h3>${ic("i-chat", "sm")} Not sure yet?</h3></div></div>
          <p class="small muted">Message the tutor first — the thread is filtered for phone numbers and personal handles.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
            <button class="btn btn-ghost btn-sm" id="coMessage">${ic("i-chat", "sm")} Message instead</button>
            <a class="btn btn-ghost btn-sm" href="${urlFor("tutors")}" data-nav="tutors">${ic("i-users", "sm")} All tutors</a>
          </div>
        </div>
      </div>
    </div>`;

  const tById = (id) => list.find((x) => x.id === id) || list[0];

  function paintTutor() {
    $("#coTutorCard").innerHTML = `<div style="display:flex;gap:12px;align-items:flex-start">
      ${tutorAvatar(t, 46)}
      <div style="min-width:0;flex:1"><b style="font-family:var(--font-d);color:var(--pine3)">${esc(t.name)}</b>
        <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px">${vBadges(t)}</div>
        <p class="tiny muted" style="margin-top:6px">${esc(t.bio)}</p>
        <p class="tiny muted" style="margin-top:4px">${ic("i-pin", "sm")} ${esc(t.area)} · <b>${t.rating}</b> ★ · ${t.sessions} sessions</p>
      </div></div>`;
  }
  function paintOptions() {
    $("#coSubj").innerHTML = t.subjects
      .map(
        (s) =>
          `<button class="chip ${s === subj ? "lime" : ""}" data-subj="${esc(s)}" style="cursor:pointer">${esc(s)}</button>`
      )
      .join("");
    const modes = t.mode === "both" ? ["Online", "In-person"] : [t.mode === "online" ? "Online" : "In-person"];
    if (!modes.includes(mode)) mode = modes[0];
    $("#coMode").innerHTML = modes
      .map(
        (m) =>
          `<button class="chip ${m === mode ? "lime" : ""}" data-mode="${m}" style="cursor:pointer">${esc(m)}</button>`
      )
      .join("");
    $$("[data-subj]", box).forEach((b) =>
      b.addEventListener("click", () => {
        subj = b.dataset.subj;
        paintOptions();
        paintSum();
      })
    );
    $$("[data-mode]", box).forEach((b) =>
      b.addEventListener("click", () => {
        mode = b.dataset.mode;
        paintOptions();
        paintSum();
      })
    );
  }
  /* The same day-then-time calendar as the request sheet, from the same two
     functions, so the two doors to a session ask the question identically. */
  function paintWhen() {
    const slots = pfTutorSlots(t);
    const askOnly = !slots.length || (slots.length === 1 && slots[0].ask) || (typeof pfSlotsAreDefault === "function" && pfSlotsAreDefault(slots));
    if (askOnly) {
      $("#coCal").innerHTML = `<p class="tiny muted" style="margin:0;padding:10px 12px;border:1px dashed var(--line);border-radius:14px">${esc(
        t.name.split(" ")[0]
      )} has not published a week yet, so there is no day to pick.</p>`;
      $("#coSlots").innerHTML = `<button type="button" class="slot-opt sel" data-slot="0">${ic("i-cal")} <b style="min-width:44px">Ask</b> <span class="muted">for a time</span></button>`;
      pick = { day: "", band: slots[0] || null, label: "Tutor to propose a time" };
      paintSum();
      return;
    }
    $("#coCal").innerHTML = pfCalendarHTML(slots, {});
    pfCalendarWire(box, slots, {}, (p) => {
      pick = p;
      paintSum();
    });
  }

  function paintSum() {
    const s = pick && pick.band ? pick.band : null;
    const when = (pick && pick.label) || (s ? s.d + " " + s.t : "—");
    const rate = t.rate;
    $("#coSum").innerHTML = `<div class="sec-head"><div><h3>${ic("i-coins", "sm")} The session, in numbers</h3>
        <p class="tiny muted">One slot at the tutor's published rate. Nothing is charged on this page.</p></div></div>
      <div class="sum-row"><span>${esc(t.name)} · ${esc(subj)}</span><b>KES ${rate}</b></div>
      <div class="sum-row"><span>Slot</span><b>${esc(when)}</b></div>
      <div class="sum-row"><span>Mode</span><b>${esc(mode)}</b></div>
      <div class="sum-row"><span>Platform fee</span><b>KES 0</b></div>
      <div class="sum-row"><span>Escrow or deposit</span><b>None</b></div>
      <div class="sum-row total"><span>Quoted total</span><b>KES ${rate}</b></div>
      <p class="tiny muted" style="margin-top:8px">Quoted, not charged. You pay after the tutor confirms, by M-Pesa, and the receipt appears on the session card.</p>
      <button class="btn btn-lime btn-block" id="coSend" style="margin-top:12px">${ic("i-send", "sm")} Send request to the reviewer</button>
      <p class="tiny muted" id="coWarn" style="margin-top:8px">Tick the guardian box in step 4 to send.</p>`;
    $("#coSend").disabled = !$("#coGuardian").checked;
    $("#coSend").addEventListener("click", send);
    const warn = $("#coWarn");
    if ($("#coGuardian").checked) warn.textContent = "Ready. The reviewer reads it before the tutor does.";
  }
  function send() {
    if (!$("#coGuardian").checked) {
      toast("Tick the guardian box first", "i-info");
      return;
    }
    const b = pfRequestSession({
      tutorId: t.id,
      subject: subj,
      slot: (pick && pick.label) || "Slot TBC",
      mode,
      note: $("#coNote").value.trim(),
      noteLink: "sessions"
    });
    if (!b) {
      toast("That request could not be created — sign in again", "i-info");
      return;
    }
    toast("Request sent — the reviewer sees it first", "i-send");
    setTimeout(() => go("sessions"), 700);
  }
  function paintChips() {
    $("#coChips").innerHTML = [
      "Past paper walkthrough",
      "Topic I keep losing marks on",
      "Mark my mock and explain the rubric",
      "Plan revision for the next three weeks"
    ]
      .map((x) => `<button class="chip" data-focus="${esc(x)}" style="cursor:pointer">${esc(x)}</button>`)
      .join("");
    $$("[data-focus]", box).forEach((c) =>
      c.addEventListener("click", () => {
        const el = $("#coNote");
        el.value = el.value ? el.value.replace(/\s*$/, "") + ". " + c.dataset.focus : c.dataset.focus;
        el.focus();
      })
    );
  }

  $("#coTutor").addEventListener("change", (e) => {
    t = tById(e.target.value);
    subj = t.subjects[0];
    pick = {};
    paintTutor();
    paintOptions();
    paintWhen();
    paintSum();
  });
  $("#coGuardian").addEventListener("change", () => {
    const btn = $("#coSend");
    if (btn) btn.disabled = !$("#coGuardian").checked;
    const warn = $("#coWarn");
    if (warn)
      warn.textContent = $("#coGuardian").checked
        ? "Ready. The reviewer reads it before the tutor does."
        : "Tick the guardian box in step 4 to send.";
  });
  $("#coMessage").addEventListener("click", () => {
    const s =
      S.msgs && Object.keys(S.msgs).find((k) => S.bookings.some((b) => String(b.id) === k && b.tutorId === t.id));
    if (s) openChat(s, "learner");
    else toast("Send a request (or ask from the tutor list) to open a thread", "i-chat");
  });

  /* the connection test, appended once the rest of the page has painted */
  if (testCard && !$("#payTestCard", box)) {
    box.insertAdjacentHTML("beforeend", testCard);
    const goTest = $("#payTestGo", box);
    if (goTest && typeof pfPayTest === "function") goTest.addEventListener("click", pfPayTest);
  }
  paintTutor();
  paintOptions();
  paintWhen();
  paintSum();
  paintChips();
  reveal();
}
renderCheckout();
