/* Tutor centre for learners: find, request, message, report. */
/* ---------- Tutors (learner side) ---------- */
function renderTutors() {
  $$("#tutorTabs [data-tt]").forEach((b) => b.classList.toggle("on", b.dataset.tt === S.tutTab));
  const box = $("#tutorBox");
  /* two views, both about finding a tutor: the directory and your own sessions.
     There is no third tab, because a learner cannot apply to teach — that is a
     reviewed role an admin grants (admin/users.html → Make tutor). */
  if (S.tutTab !== "sessions") S.tutTab = "find";
  if (S.tutTab === "sessions") renderSessions(box);
  else renderFind(box);
  const n = S.bookings.filter((b) => b.mine).length;
  const sc = $("#sessCount");
  sc.style.display = n ? "inline-flex" : "none";
  sc.textContent = n;
}
$("#tutorTabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tt]");
  if (!b) return;
  S.tutTab = b.dataset.tt;
  save();
  renderTutors();
});
/* ---------- where the list comes from ----------
   A build with a backend reads the real directory from `tutor_directory` (see
   supabase.js). Until that fetch lands there is nothing honest to show, so the
   page says it is loading rather than painting eight samples and swapping them
   out a moment later. When it lands empty, the page says so and offers nothing
   fake: no sample directory button, no "example tutor".
   A local build with no backend keeps the samples, for the demo accounts only. */
function pfDirectoryState() {
  if (pfDemoDirectoryOn()) return "ready";
  if (!pfLiveDeploy()) return "ready";
  return PF_LIVE_TUTORS.loadedAt ? "ready" : "loading";
}
function pfDirectoryLoadThen() {
  if (PF_LIVE_TUTORS.loading) return;
  PF_LIVE_TUTORS.loading = true;
  tutorDirectoryLoad()
    .catch((e) => {
      PF_LIVE_TUTORS.error = true;
      /* a 401/403 is not a network problem: the directory is for signed-in
         accounts, and a token that has expired reads exactly like this */
      PF_LIVE_TUTORS.denied = !!(e && (e.status === 401 || e.status === 403));
      PF_LIVE_TUTORS.loadedAt = Date.now();
    })
    .then(() => {
      PF_LIVE_TUTORS.loading = false;
      renderTutors();
    });
}
function renderFind(box) {
  const subj = S._tutorSubject || "";
  if (pfDirectoryState() === "loading") {
    pfDirectoryLoadThen();
    box.innerHTML = `<div class="empty"><span class="spin">${ic("i-refresh")}</span><b style="display:block;color:var(--pine3);font-family:var(--font-d);margin:6px 0">Loading the tutor directory…</b><p class="small">Reading the tutor directory from PathFinder.</p></div>`;
    return;
  }
  const list0 = activeTutors();
  if (!list0.length) {
    /* nothing real to show, and nothing invented to fill the space */
    const failed = PF_LIVE_TUTORS.error && !pfDemoDirectoryOn();
    const denied = failed && PF_LIVE_TUTORS.denied;
    box.innerHTML = `<div class="alert-mock" style="margin-bottom:14px">${ic("i-shield", "sm")} <b>${
      denied
        ? "The directory needs you to be signed in."
        : failed
          ? "The directory could not be reached."
          : "No tutors are listed yet."
    }</b> ${
      denied
        ? "The tutor directory is for signed-in accounts, and this device's sign-in has expired or was refused. Sign in again and the list appears — nothing has been lost."
        : failed
          ? "This is a connection problem on our side, not an empty directory. Try again in a moment."
          : "Tutors appear here once their four checks — identity, TSC, good conduct and safeguarding — have been recorded by the PathFinder team. Signing up as a tutor is what puts them in that queue."
    }</div>
      <div class="empty">
        ${ic("i-users")}
        <b style="display:block;color:var(--pine3);font-family:var(--font-d);margin:6px 0">${
          denied ? "Sign in to see tutors" : failed ? "Directory unavailable" : "The directory is empty"
        }</b>
        <p class="small" style="max-width:440px;margin:0 auto 16px">Nothing fake is going to appear here to fill the space. While the list fills up you can still use the career check, the tracker and the funding guide.</p>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
          ${
            denied
              ? `<a class="btn btn-lime" href="${PF_ROOT}signin.html?next=${encodeURIComponent(
                  "/student/tutors.html"
                )}">${ic("i-lock", "sm")} Sign in again</a>`
              : failed
                ? `<button class="btn btn-lime" id="tutReload">${ic("i-refresh", "sm")} Try again</button>`
                : ""
          }
        </div>
      </div>`;
    const again = $("#tutReload", box);
    if (again)
      again.addEventListener("click", () => {
        PF_LIVE_TUTORS.loadedAt = 0;
        PF_LIVE_TUTORS.error = false;
        renderTutors();
      });
    return;
  }
  box.innerHTML = `${!pfDemoAccount() ? "" : `<div class="alert-violet" style="margin-bottom:12px">${ic("i-info", "sm")} <b>These are samples.</b> This directory is demonstration data, not real tutors — nothing here can take a real booking or a payment. <button class="link-mini" id="tutHideDemo">Hide</button></div>`}<div class="inst-tools" style="margin-top:0"><select class="input" id="tutSubj" style="width:auto;flex:0 1 230px"><option value="">All subjects</option>${[...new Set(list0.flatMap((t) => t.subjects))].map((s) => `<option${s === subj ? " selected" : ""}>${s}</option>`).join("")}</select><select class="input" id="tutMode" style="width:auto;flex:0 1 190px"><option value="">Online & in-person</option><option value="online">Online only</option><option value="inperson">In-person only</option></select><span class="chip" style="margin-left:auto">${ic("i-shield", "sm")} ${(() => {
      const n = { verified: 0, pending: 0, sample: 0 };
      list0.forEach((t) => n[tutorStatus(t).k]++);
      const bits = [];
      if (n.verified) bits.push(n.verified + " verified tutor" + (n.verified === 1 ? "" : "s"));
      if (n.pending) bits.push(n.pending + " awaiting verification");
      if (n.sample) bits.push(n.sample + " sample" + (n.sample === 1 ? "" : "s"));
      return bits.join(" · ");
    })()}</span></div>${subj ? `<div class="alert-violet" style="margin-bottom:14px">Showing tutors for <b>${esc(subj)}</b>. <button style="background:none;border:0;color:var(--pine);font-weight:700" id="clearSubj">Clear</button></div>` : ""}<div class="alert-green" style="margin-bottom:16px">${ic("i-shield", "sm")} <b>Learner-safe:</b> chat blocks phone numbers, socials and abuse; every tutor can be reported; admins can suspend instantly.</div><div class="grid tv-grid" id="tutorList"></div>
    <div class="grid g3" style="margin-top:18px" id="tutorSteps">
      ${[
        [
          "1",
          "i-users",
          "Pick a tutor and a paper",
          "Filters are subject and stage. A badge belongs to a record a reviewer made, not to a claim on a profile."
        ],
        [
          "2",
          "i-shield",
          "Send it through checkout",
          "The request goes to a reviewer first. No contact details pass to either side, and nothing is charged — the fee is paid by M-Pesa once the tutor confirms the slot."
        ],
        [
          "3",
          "i-cal",
          "Meet, then keep the record",
          "The agreed slot opens a video call with chat and a whiteboard. PathFinder does not record it."
        ]
      ]
        .map(
          ([n, icon, ttl, txt]) =>
            `<div class="card step-card"><span class="step-badge">${esc(n)}</span><div><b>${esc(ttl)}</b><p class="tiny muted">${esc(txt)}</p></div></div>`
        )
        .join("")}
    </div>
    <div class="card" style="margin-top:16px">
      <div class="sec-head"><div><h3>${ic("i-shield", "sm")} Safety protocol</h3>
        <p class="tiny muted">What is on for every learner, not something a tutor can switch off.</p></div>
        <span class="chip green">${ic("i-lock", "sm")} Always on</span></div>
      <div class="grid g4" style="gap:10px">
        ${[
          [
            "i-lock",
            "Contact details blocked",
            "Numbers, emails, @handles and links are refused in requests and in chat."
          ],
          ["i-flag", "One-tap report", "A learner can report any tutor from the profile, the list or the chat."],
          [
            "i-shield",
            "Admin suspends instantly",
            "A suspended tutor disappears from the list before the next page load."
          ],
          ["i-users", "Tell a guardian", "Under-18 learners must tell a guardian the slot and the focus — PathFinder sends them nothing."]
        ]
          .map(
            ([icon, ttl, txt]) =>
              `<div class="card" style="padding:14px;box-shadow:none"><span class="co-tile">${ic(icon, "sm")}</span><b style="display:block;font-size:12.5px;color:var(--pine3)">${esc(ttl)}</b><p class="tiny muted" style="margin-top:4px">${esc(txt)}</p></div>`
          )
          .join("")}
      </div>
    </div>`;
  if (subj) {
    const cs = $("#clearSubj");
    if (cs)
      cs.addEventListener("click", () => {
        S._tutorSubject = "";
        save();
        renderTutors();
      });
  }
  const apply = () => {
    const s = $("#tutSubj").value,
      m = $("#tutMode").value;
    const list = list0.filter((t) => (!s || t.subjects.includes(s)) && (!m || t.mode === m || t.mode === "both"));
    /** One directory card, in the 121241 shape: status chip on the corner,
       the face, the name, the rating line, subjects, bio, where and when,
       then the rate with the honest payment line, and two doors.
       Every fact on it comes from the tutor record — nothing is invented, and
       "Pay after lesson" is deliberately NOT printed: the fee is paid by
       M-Pesa once the tutor confirms, and that payment is what opens the room. */
    const card = (t) => {
      const st = tutorStatus(t);
      const slots = typeof pfTutorSlots === "function" ? pfTutorSlots(t).length : (t.slots || []).length;
      const where = [t.area || t.county || "", t.mode === "both" ? "Online & in-person" : t.mode === "online" ? "Online" : t.mode === "inperson" ? "In-person" : ""]
        .filter(Boolean)
        .join(" · ");
      const chip =
        st.k === "sample"
          ? `<span class="chip tv-status" title="Demonstration record: not a real tutor">${ic("i-info", "sm")} Sample</span>`
          : st.k === "verified"
            ? `<span class="chip green tv-status" title="All four checks recorded by a reviewer">${ic("i-check", "sm")} Verified 4/4</span>`
            : `<span class="chip amber tv-status" title="A reviewer has recorded ${st.n} of 4 checks">${ic("i-clock", "sm")} ${st.n}/4 checks</span>`;
      const stars =
        t.rating == null
          ? `<span class="tv-stars is-new">${ic("i-spark", "sm")} New tutor</span>`
          : `<span class="tv-stars" aria-label="Rated ${esc(String(t.rating))} out of 5">★★★★★</span> <b>${esc(String(t.rating))}</b> <span class="tv-dot">·</span> ${Number(t.sessions) || 0} session${Number(t.sessions) === 1 ? "" : "s"}`;
      const meta = [
        where ? `<span>${ic("i-pin", "sm")} ${esc(where)}</span>` : "",
        t.resp || slots ? `<span>${ic("i-clock", "sm")} ${[t.resp ? "Replies " + esc(t.resp) : "", slots ? slots + " open slot" + (slots === 1 ? "" : "s") : ""].filter(Boolean).join(" · ")}</span>` : ""
      ]
        .filter(Boolean)
        .join("");
      return `<div class="card tutor-card tv-card">
        <div class="tv-top">${tutorAvatar(t, 56)}${chip}</div>
        <h3 class="tv-name">${esc(t.name)}</h3>
        <div class="tv-rate-line">${stars}</div>
        <div class="prog-chips tv-subj">${(t.subjects || []).map((x) => `<span class="chip tv-chip">${esc(x)}</span>`).join("")}</div>
        <p class="tv-bio small muted">${esc(t.bio || (t.live ? "This tutor has not written a description yet." : ""))}</p>
        ${meta ? `<div class="tv-meta">${meta}</div>` : ""}
        <div class="tv-foot">
          <b class="rate-tag">KES ${esc(String(t.rate))}<small>/hr</small></b>
          <span class="tv-pay">Fee by M-Pesa after the tutor confirms</span>
        </div>
        ${
          st.k === "pending"
            ? `<div class="alert-mock tv-wait">${ic("i-clock", "sm")} <b>Waiting on verification.</b> ${st.n} of 4 checks are recorded; they can be booked once a reviewer has completed all four.</div>`
            : ""
        }
        <div class="tutor-actions tv-acts">${
          st.k === "pending"
            ? `<button class="btn btn-ghost btn-sm" disabled title="A reviewer has not finished the four checks">${ic("i-lock", "sm")} Awaiting verification</button>`
            : `<button class="btn btn-dark btn-sm" data-req="${esc(String(t.id))}">${ic("i-cal", "sm")} Request session</button>`
        }<button class="btn btn-ghost btn-sm" data-msg-tutor="${esc(String(t.id))}">${ic("i-chat", "sm")} Message</button></div>
        <div class="tv-quiet">
          ${st.k === "pending" ? "" : `<a class="tv-link" href="${urlFor("checkout", { tutor: t.id })}">${ic("i-shield", "sm")} Safeguarded checkout</a>`}
          <button class="tv-link" data-report="${esc(String(t.id))}" title="Report this tutor">${ic("i-flag", "sm")} Report</button>
        </div>
      </div>`;
    };
    $("#tutorList").innerHTML = list.length
      ? list.map(card).join("")
      : `<div class="empty" style="grid-column:1/-1">${ic("i-users")}<b style="display:block;color:var(--pine3);font-family:var(--font-d)">No tutors match yet</b>Try all subjects.</div>`;
  };
  $("#tutSubj").addEventListener("change", apply);
  $("#tutMode").addEventListener("change", apply);
  apply();
}
/* The windows a learner may pick for this tutor.
   A tutor who has published a week gets exactly that week. A tutor who has
   never touched the grid gets one honest option — "ask me" — because the sample
   grid is filled in for every new account and offering it turned a placeholder
   into 35 promises the tutor never made. */
function bookableSlots(t) {
  const slots = pfTutorSlots(t);
  if (!slots.length || pfSlotsAreDefault(slots)) return [{ d: "Ask", t: "", ask: true }];
  return slots;
}

function requestModal(tid) {
  const t = findTutor(tid);
  if (!t) return;
  const pref = S._tutorSubject && t.subjects.includes(S._tutorSubject) ? S._tutorSubject : t.subjects[0];
  /* the calendar needs the whole week, not one row of it, and a tutor who has
     published nothing gets the single honest "ask me" instead of a grid */
  const slots = bookableSlots(t);
  const askOnly = slots.length === 1 && slots[0].ask;
  openModal(
    `<div style="display:flex;gap:12px;align-items:center;margin-bottom:6px">${tutorAvatar(t, 44)}<div style="flex:1;min-width:0"><h3 style="font-size:18px">Request a session</h3><p class="tiny muted">${esc(t.name)} · KES ${t.rate}/hr</p></div><button class="modal-x" data-close>${ic("i-x")}</button></div><div class="divider"></div><label class="flab">Subject</label><div class="prog-chips" id="reqSubj" style="margin-bottom:16px">${t.subjects.map((s, i) => `<button class="quiz-opt sel" style="width:auto;padding:9px 16px;border-radius:99px;font-weight:700;font-size:13px" data-s="${esc(s)}"><span class="k" style="width:22px;height:22px;border-radius:7px;font-size:10px">${i + 1}</span>${esc(s)}</button>`).join("")}</div><div id="reqWhen"><label class="flab">Which day</label><div id="reqCal">${askOnly ? `<p class="tiny muted" style="margin:0;padding:10px 12px;border:1px dashed var(--line);border-radius:14px">No week published yet — there is no day to pick.</p>` : pfCalendarHTML(slots, {})}</div><label class="flab" style="margin-top:14px">What time</label><div style="display:flex;flex-direction:column;gap:8px;margin-bottom:8px" id="reqSlots" data-cal-times>${askOnly ? `<button class="slot-opt sel" data-slot="0">${ic("i-cal")} <b style="min-width:44px">Ask</b> <span class="muted">for a time</span></button>` : pfCalTimesHTML(slots, pfCalFirstOpen(slots), 0)}</div><p class="tiny muted" style="margin:0 0 16px">${askOnly ? esc(t.name.split(" ")[0]) + " has not published a week yet, so nothing here can be promised on their behalf. Ask, and they answer with a time." : "Pick a day, then a time on that day. These are the windows " + esc(t.name.split(" ")[0]) + " keeps open, over the next eight weeks."}</p></div><label class="flab" for="reqNote">Notes (optional)</label><textarea class="input" id="reqNote" rows="2" placeholder="e.g. Chemistry Paper 2, organic chemistry"></textarea><div style="display:flex;gap:10px;margin-top:18px"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-lime" id="reqSend" style="margin-left:auto">${ic("i-send", "sm")} Send request</button></div>`
  );
  let subj = pref;
  /* What the learner chose: the date, the band on it, and the sentence that
     goes on the request. All three come from the calendar, so the card and the
     sheet cannot disagree about the promise that was made. */
  let chosen = { day: "", band: null, label: "" };
  const mark = () => $$("#reqSubj [data-s]").forEach((b) => b.classList.toggle("sel", b.dataset.s === subj));
  mark();
  if (!askOnly && $("#reqWhen")) {
    pfCalendarWire($("#reqWhen"), slots, {}, (pick) => {
      chosen = pick;
    });
  } else {
    chosen = { day: "", band: slots[0] || null, label: "Tutor to propose a time" };
    const only = $("#reqSlots [data-slot]");
    if (only) only.classList.add("sel");
  }
  $$("#reqSubj [data-s]").forEach((b) =>
    b.addEventListener("click", () => {
      subj = b.dataset.s;
      mark();
    })
  );
  $("#reqSend").addEventListener("click", () => {
    const note = $("#reqNote").value.trim();
    /* the label is read from what the calendar reported, so a change in the
       tutor's week between opening and sending cannot pick the wrong row — and
       an untouched default week never pretends to be a promise */
    const label = (chosen && chosen.label) || "Tutor to propose a time";
    /* one request path for the whole app — see pfRequestSession in shell.js */
    const b = pfRequestSession({ tutorId: t.id, subject: subj, slot: label, note, noteLink: "tutors" });
    if (!b) return;
    closeModal();
    renderTutors();
    toast(`Request sent to ${t.name.split(" ")[0]}`, "i-send");
    /* and the conversation opens on the same tap: "Message" that only files a
       form was the reason texting a tutor did not work */
    if (typeof openChat === "function") setTimeout(() => openChat(b.id, "learner"), 120);
    setTimeout(() => {
      const bk = S.bookings.find((x) => x.id === b.id);
      if (bk && bk.status === "Requested") {
        bk.status = "Confirmed";
        bk.minutes = bk.minutes || 60;
        S.msgs[b.id].push({
          from: "tutor",
          text: `Hi! Confirmed your ${subj} session — ${label}. I'll send revision questions beforehand. Karibu!`,
          ts: Date.now()
        });
        save();
        renderTutors();
        toast(`${t.name.split(" ")[0]} confirmed your session`, "i-check");
      }
    }, 2800);
  });
}
function renderSessions(box) {
  const mine = S.bookings.filter((b) => b.mine);
  if (!mine.length) {
    box.innerHTML = `<div class="empty">${ic("i-cal")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:4px">No sessions yet</b>Request one from Find a tutor.</div><div style="text-align:center;margin-top:16px"><button class="btn btn-lime" id="goFind">Find a tutor</button></div>`;
    $("#goFind").addEventListener("click", () => {
      S.tutTab = "find";
      save();
      renderTutors();
    });
    return;
  }
  box.innerHTML =
    `<div style="display:flex;flex-direction:column;gap:12px">` +
    mine
      .map((b) => {
        const t = PF_TUTORS.find((x) => x.id === b.tutorId);
        if (!t) return "";
        const unread = (S.msgs[b.id] || []).filter((m) => m.from === "tutor").length;
        return `<div class="card" style="display:flex;gap:14px;align-items:flex-start;padding:20px">${tutorAvatar(t)}<div style="flex:1;min-width:0"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><h3 style="font-size:16px">${esc(b.subject)} · ${esc(t.name)}</h3><span class="status-pill ${b.status === "Confirmed" ? "conf" : b.status === "Declined" ? "dec" : "req"}">${b.status}</span></div><div class="tutor-stats" style="margin-top:8px"><span>${ic("i-cal", "sm")} ${esc(b.slot)}</span><span>${esc(b.mode)} · KES ${t.rate}/hr</span>${unread ? `<span class="chip lime">${unread} msg</span>` : ""}</div><div class="tutor-actions"><button class="btn btn-dark btn-sm" data-chat="${b.id}" data-side="learner">${ic("i-chat", "sm")} Chat</button><button class="btn btn-ghost btn-sm" data-report="${b.id}">${ic("i-flag", "sm")} Report</button>${b.status === "Requested" ? `<button class="btn btn-ghost btn-sm" data-resched="${b.id}">${ic("i-refresh", "sm")} Change slot</button>` : ""}${b.status === "Completed" ? `<button class="btn btn-lime btn-sm" data-review="${b.id}">${ic("i-star", "sm")} ${reviewOf(b) ? `Your rating: ★${reviewOf(b).stars}` : "Leave a review"}</button>` : ""}<button class="btn btn-ghost btn-sm" data-cancel="${b.id}">Cancel</button></div></div></div>`;
      })
      .join("") +
    `</div>`;
  $$("[data-cancel]", box).forEach((b) =>
    b.addEventListener("click", () => {
      const id = +b.dataset.cancel;
      S.bookings = S.bookings.filter((x) => x.id !== id);
      delete S.msgs[id];
      save();
      renderTutors();
      toast("Cancelled", "i-info");
    })
  );
  /* chat, report, reschedule and review are wired once, in inbox.js, so the
     same buttons work on this page and on My sessions */
  if (typeof wireSessionBox === "function") wireSessionBox(box);
}
/* There is no apply-to-teach page on the learner side. A learner who wants to
   tutor is pointed at the team, and an admin grants the role after the same
   verification every tutor goes through: identity, TSC, conduct, safeguarding. */

/* ---------- page boot ---------- */
const qp = new URLSearchParams(location.search);
if (qp.get("subject")) S._tutorSubject = qp.get("subject");
if (qp.get("tab") === "sessions") S.tutTab = "sessions";
renderTutors();
reveal();
