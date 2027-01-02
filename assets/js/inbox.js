/* ============================================================
   Inbox + scheduled sessions + reporting people.

   Shared by the learner and the tutor. A "thread" is one conversation with
   another person:
     • a booking thread — S.msgs[bookingId], the moderated chat that already
       exists between a learner and their tutor;
     • a team thread — S.threads[], the admin's messaging threads, seen from
       the other side. The admin writes in Messaging, the learner or tutor
       reads and replies right here.

   Reporting is one function for both directions (learner → tutor and tutor →
   learner). A report always reaches the admin safety queue, is never anonymous
   to the admin, and a restricted account can read but not send until an admin
   lifts the restriction.

   Nothing here invents data: every row comes from a booking, a message or a
   report that something real created.
   ============================================================ */

/* ---------- who am I ---------- */
function meName() {
  return (typeof SESSION !== "undefined" && SESSION && SESSION.name) || (S.profile && S.profile.name) || "Guest";
}
function meRole() {
  return typeof SESSION !== "undefined" && SESSION && SESSION.role ? SESSION.role : "student";
}
function myTutorId() {
  return (typeof SESSION !== "undefined" && SESSION && SESSION.tutorId) || "";
}
/* My bookings: a learner sees the ones they made, a tutor sees the ones sent to
   them. A device with no server sees only local `mine` rows. */
function myBookings() {
  const all = Array.isArray(S.bookings) ? S.bookings : [];
  if (meRole() === "tutor") {
    /* the id can arrive from three places: the session, the tutor's own row read
       at sign-in, or the record the workspace holds. Try all of them before
       falling back to "the rows nobody claimed". */
    const tid =
      myTutorId() ||
      (typeof PF_LIVE_SELF_TUTOR !== "undefined" && PF_LIVE_SELF_TUTOR && PF_LIVE_SELF_TUTOR.id) ||
      ((S.profile || {}).tutorId || "");
    return all.filter((b) => (tid ? String(b.tutorId) === String(tid) : b.mine === false));
  }
  const name = meName();
  return all.filter((b) => b.mine || b.learner === name || !b.learner);
}

/* ---------- threads: one per person ----------
   A conversation is a person, not a booking. If you have had three sessions
   with the same tutor there is one thread, one message history and one place
   the next session appears; the older sessions live inside it as history.

   Messages are stored per booking (S.msgs[bookingId], and the messages table is
   keyed the same way), so a person's thread is the merge of their bookings' rows
   in date order. A new message is written into the session currently on the
   table, or into the newest one if none is open. That keeps the database
   unchanged while the reading surface behaves the way people expect. */
function personKeyOf(name) {
  return String(name || "unknown")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-");
}
/* The booking this thread is about: the one still moving, else the newest. */
function pfCurrentBooking(bookings) {
  const live = bookings.filter((b) => !pfIsClosed(b) && !pfIs(b, ["Paid", "Completed"]));
  const pick = (live.length ? live : bookings).slice().sort((x, y) => (y.ts || 0) - (x.ts || 0));
  return pick[0] || null;
}
function myThreads() {
  const role = meRole();
  const byPerson = new Map();
  const rows = [];

  /* The tutor record has to come from the *directory*. A real session carries
     the id of a real tutor row, so looking it up in a shipped list found
     nothing and every live booking was dropped on the floor — which is why a
     tutor with sessions was told "No conversations yet". */
  const tutorFor = (b) => {
    const found =
      (typeof findTutor === "function" ? findTutor(b.tutorId) : null) ||
      (PF_TUTORS || []).find((x) => String(x.id) === String(b.tutorId));
    if (found) {
      return b.tutorAvatar && !found.avatarUrl ? Object.assign({}, found, { avatarUrl: b.tutorAvatar }) : found;
    }
    if (b.tutorName) {
      return { id: b.tutorId, name: b.tutorName, subjects: [b.subject], avatarUrl: b.tutorAvatar || "" };
    }
    /* the tutor looking at their own inbox always has a record: themselves */
    return role === "tutor"
      ? { id: b.tutorId, name: b.tutorName || meName(), subjects: [b.subject], avatarUrl: b.tutorAvatar || "" }
      : null;
  };

  myBookings().forEach((b) => {
    const t = tutorFor(b);
    if (!t) return;
    const name = role === "tutor" ? b.learner || "Learner" : t.name;
    const key = role === "tutor" ? "n-" + personKeyOf(name) : "t-" + t.id;
    if (!byPerson.has(key)) byPerson.set(key, { key, name, tutorId: t.id, tutor: t, bookings: [] });
    const entry = byPerson.get(key);
    if (b.tutorAvatar && entry.tutor && !entry.tutor.avatarUrl) {
      entry.tutor = Object.assign({}, entry.tutor, { avatarUrl: b.tutorAvatar });
    }
    entry.bookings.push(b);
  });

  byPerson.forEach((entry) => {
    const bookings = entry.bookings.slice().sort((x, y) => (x.ts || 0) - (y.ts || 0));
    const msgs = [];
    bookings.forEach((b) => {
      ((S.msgs && S.msgs[b.id]) || []).forEach((m) => msgs.push(Object.assign({ bookingId: b.id }, m)));
    });
    msgs.sort((x, y) => (x.ts || 0) - (y.ts || 0));
    const current = pfCurrentBooking(bookings);
    const isUnreadFromOther = (m) =>
      m &&
      m.from !== "sys" &&
      !m.read &&
      (role === "tutor" ? m.from === "me" || m.from === "learner" : m.from === "tutor");
    rows.push({
      id: "p" + entry.key,
      kind: "person",
      key: entry.key,
      name: entry.name,
      tutorId: entry.tutorId,
      tutor: entry.tutor,
      bookings,
      current,
      bookingId: current ? current.id : "",
      subject: current ? current.subject || "Session" : "Session",
      meta: current ? current.slot || "" : "",
      phase: current ? pfPhase(current) : "",
      status: current ? pfPhase(current) : "",
      msgs,
      unread: msgs.filter(isUnreadFromOther).length,
      ts: msgs.length ? msgs[msgs.length - 1].ts : (current && current.ts) || 0
    });
  });

  /* ---------- conversations with no session yet ----------
     One row per direct thread the database handed back for this account (the
     direct_inbox view already filters to the caller's own threads). A person
     who also has a session keeps the session row — the one conversation they
     already had — and the direct messages are folded into it so the same
     person never appears twice in the list. */
  (S.dthreads || []).forEach((d) => {
    const tid = Number(d.threadId) || d.threadId;
    const name = role === "tutor" ? d.learnerName || "Learner" : d.tutorName || "Tutor";
    const key = role === "tutor" ? "n-" + personKeyOf(name) : "t-" + d.tutorId;
    const existing = byPerson.get(key);
    const dmsgs = ((S.dmsgs && S.dmsgs[tid]) || []).slice();
    if (existing) {
      /* Same person, and they now have a session as well. The conversation
         they started before the session must not disappear when the session is
         agreed: its messages are folded into the person's one thread. A booking
         thread stores absolute sides ("me" = the learner, "tutor" = the tutor),
         while a direct row's "me" is whoever is reading — so the tutor's view
         turns them round. */
      const row = rows.find((r) => r.kind === "person" && r.key === key);
      if (!row) return;
      dmsgs.forEach((m) => {
        const abs = role === "tutor" ? (m.from === "me" ? "tutor" : "me") : m.from === "me" ? "me" : "tutor";
        if (row.msgs.some((x) => x.direct && x.sid && m.sid && String(x.sid) === String(m.sid))) return;
        row.msgs.push(Object.assign({ direct: true, threadId: tid, from: abs }, m));
        row.ts = Math.max(row.ts || 0, m.ts || 0);
      });
      row.msgs.sort((a, b) => (a.ts || 0) - (b.ts || 0));
      return;
    }
    const asMsgs = dmsgs.map((m) => Object.assign({ direct: true, threadId: tid }, m));
    rows.push({
      id: "d" + tid,
      kind: "direct",
      threadId: tid,
      key: "d-" + tid,
      name,
      tutorId: d.tutorId,
      tutor: {
        id: d.tutorId,
        name: d.tutorName || "Tutor",
        subjects: [],
        avatarUrl: d.tutorAvatar || ""
      },
      learnerAvatar: d.learnerAvatar || "",
      bookings: [],
      current: null,
      bookingId: "",
      subject: "Conversation",
      meta: "No session yet",
      phase: "",
      status: "",
      msgs: asMsgs,
      /* a direct row's messages come from this account ("me") or the other
         person ("tutor"), whichever role is reading — an unread one is theirs */
      unread: asMsgs.filter((m) => !m.read && m.from !== "me").length,
      ts: d.lastAt ? Date.parse(d.lastAt) || 0 : 0
    });
  });

  /* team threads written from the admin console */
  (S.threads || [])
    .filter((th) => (role === "tutor" ? th.withRole === "tutor" : th.withRole === "student"))
    .forEach((th) => {
      const msgs = th.msgs || [];
      rows.push({
        id: "t" + th.id,
        kind: "team",
        threadId: th.id,
        name: "PathFinder team",
        subject: th.subject || "Message from the team",
        meta: th.withRole === "tutor" ? "Tutor support" : "Learner support",
        status: "",
        phase: "",
        bookings: [],
        current: null,
        msgs,
        unread: msgs.filter((m) => msgSide(m, "person") === "them" && !m.read).length,
        ts: msgs.length ? msgs[msgs.length - 1].ts : 0
      });
    });

  return rows.sort((a, b) => (b.ts || 0) - (a.ts || 0));
}
const myUnread = () => myThreads().reduce((a, t) => a + t.unread, 0);
const lastOf = (t) => t.msgs[t.msgs.length - 1] || { text: "No messages yet", ts: 0 };

/* ---------- one message, two perspectives ----------
   A team thread is stored once but read from both ends: the admin console and
   the learner/tutor inbox. Rather than duplicating the thread, every message
   carries a side and each viewer maps it:
     "team" / "admin"  → written by PathFinder
     "person" / "me"   → written by the learner or tutor
     "them"            → an older row, whichever side was not the writer
   Keep this in one place or the two inboxes disagree about what is unread. */
function msgSide(m, viewer) {
  if (!m || m.from === "sys") return "sys";
  const f = m.from;
  if (viewer === "admin") return f === "admin" || f === "team" ? "me" : "them";
  return f === "me" || f === "person" ? "me" : "them";
}

/* ---------- restricted accounts ---------- */
function isRestricted(name) {
  const key = String(name || "")
    .toLowerCase()
    .trim();
  if (!key) return null;
  const r = (S.restricted || {})[key];
  return r || null;
}
function restrictAccount(name, reason) {
  S.restricted = S.restricted || {};
  S.restricted[String(name).toLowerCase().trim()] = { name, reason: reason || "", ts: Date.now() };
  save();
}
function unrestrictAccount(key) {
  if (S.restricted) delete S.restricted[key];
  save();
}

/* Shown in place of a composer when the signed-in account is restricted: the
   thread stays readable and the reason is stated once, plainly. */
function restrictedNotice() {
  const me = SESSION ? SESSION.name : "";
  const r = isRestricted(me);
  return `<div class="readonly-row">${ic("i-lock", "sm")} <div><b>You can read this thread but not send.</b>
    <span>${r && r.reason ? "A report is being reviewed: " + esc(r.reason) + "." : "A report about your account is being reviewed."} An admin lifts this — nobody else can.</span></div></div>`;
}

/* ---------- reporting a person (both directions) ---------- */
const REPORT_REASONS = {
  tutor: [
    "Asked for my phone number / socials",
    "Inappropriate or offensive language",
    "Unprofessional behaviour",
    "Missed or cancelled without notice",
    "Asked for payment outside PathFinder",
    "Something else"
  ],
  learner: [
    "Asked me to contact them outside PathFinder",
    "Inappropriate or offensive language",
    "Sending unwanted personal details",
    "Not attending booked sessions",
    "Something else"
  ],
  /* A complaint about PathFinder itself — staff conduct, a message you were
     sent, or a decision you think was wrong. Same queue, different target. */
  team: [
    "A staff message was rude or unhelpful",
    "I was asked for money or personal details",
    "My report or complaint was ignored",
    "A decision about my account was wrong",
    "Something else"
  ]
};
function reportPersonModal(opts) {
  const o = opts || {};
  const kind = o.kind === "learner" || o.kind === "team" ? o.kind : "tutor";
  const target =
    o.name || (kind === "tutor" ? "this tutor" : kind === "learner" ? "this learner" : "the PathFinder team");
  const who = kind === "tutor" ? "tutor" : kind === "learner" ? "learner" : "team";
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">
      <span class="tile rose">${ic("i-flag", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">Report ${esc(target)}</h3>
        <p class="tiny muted">Reports go straight to the admin safety queue. The ${who} is not told who reported them.</p></div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div>
    <label class="flab" for="repReason">What happened?</label>
    <select class="input" id="repReason">${REPORT_REASONS[kind].map((r) => `<option>${esc(r)}</option>`).join("")}</select>
    <label class="flab" for="repDetails" style="margin-top:12px">Details (optional)</label>
    <textarea class="input" id="repDetails" rows="3" maxlength="400" placeholder="Briefly describe what happened."></textarea>
    <div class="alert-violet" style="margin-top:12px;font-size:13px">${ic("i-shield", "sm")} An admin reviews every report and can restrict the account immediately. If you are in danger, tell a guardian or call the police first.</div>
    <div style="display:flex;gap:10px;margin-top:16px"><button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-danger" id="repSend" style="margin-left:auto">${ic("i-flag", "sm")} Submit report</button></div>`);
  $("#repSend").addEventListener("click", () => {
    const reason = $("#repReason").value;
    const details = $("#repDetails").value.trim();
    const bad = typeof safetyCheck === "function" ? safetyCheck(details) : [];
    if (bad.length) {
      toast("Remove " + bad.join(", ") + " from the details", "i-info", true);
      return;
    }
    submitReport({
      kind,
      targetId: o.id || "",
      targetName: target,
      bookingId: o.bookingId || "",
      reason,
      details
    });
  });
}
function submitReport(r) {
  S.reports = S.reports || [];
  const row = {
    id: Date.now(),
    kind: r.kind,
    tutorId: r.kind === "tutor" ? r.targetId || "" : "",
    tutor: r.kind === "tutor" ? r.targetName : "",
    learner: r.kind === "learner" ? r.targetName : "",
    targetName: r.targetName,
    targetRole: r.kind,
    bookingId: r.bookingId || "",
    by: meName(),
    byRole: meRole(),
    reason: r.reason,
    details: r.details || "",
    ts: Date.now(),
    status: "open"
  };
  S.reports.unshift(row);
  save();
  if (typeof addNote === "function")
    addNote({
      to: "admin",
      kind: "safety",
      from: meRole() === "tutor" ? "Tutor report" : "Learner report",
      title: "New safety report on " + r.targetName,
      body: r.reason + ". Open the queue to dismiss, restrict or suspend.",
      link: "admin-safety"
    });
  if (sb && sb.enabled && sb.enabled()) queueSync("reports", [{ tutor_id: row.tutorId || null, reason: row.reason }]);
  if (typeof pfEvent === "function") pfEvent("report_sent", { kind: row.kind });
  closeModal();
  toast("Report submitted — the safety team will review it", "i-shield");
  if (typeof renderInbox === "function" && document.getElementById("inboxBox")) renderInbox();
  if (typeof renderMySessions === "function" && document.getElementById("sessionsBox")) renderMySessions();
}
/* ---------- the inbox: a list and a conversation, side by side ----------
   The conversation lives on the page (that is what makes it a place to send a
   document or a class link) instead of opening over it in a dialog. On a phone
   the two panes take turns: the list, then the thread, with a back chip. */
let PF_MS_OPEN = "";

function msListSub() {
  const unread = myUnread();
  const n = myThreads().length;
  /* the count is useful; "Nothing unread" is a sentence about nothing */
  return [unread ? unread + " unread" : "", n + " conversation" + (n === 1 ? "" : "s")].filter(Boolean).join(" · ");
}
function msCountsHTML() {
  const unread = myUnread();
  const n = myThreads().length;
  return `<span class="chip ${unread ? "amber" : "green"}">${unread ? unread + " unread" : "All read"}</span>
    <span class="chip">${n} thread${n === 1 ? "" : "s"}</span>`;
}
/* A time you can read at a glance: the hour for today, a day or a date older. */
function msWhen(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  const yest = new Date(now.getTime() - 864e5);
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { day: "numeric", month: "short" });
}
/* One conversation in the rail: who it is with, what the session is doing, the
   last line they wrote, and how long ago. */
/* One row in the list, the way a messaging app draws it and not the way a
   case file does: a face, a name, the last thing that was said, when, and a
   count if it is waiting for you. The session this thread is about is on the
   header of the conversation, where it belongs, not stapled to every row. */
function msRowAvatarHTML(t) {
  if (t.kind === "team") return `<span class="ms-av ms-av-team">${ic("i-shield", "sm")}</span>`;
  if (meRole() === "tutor") {
    const lPhoto =
      typeof pfLearnerPhotoOf === "function"
        ? pfLearnerPhotoOf(t.name, t.current)
        : (t.current && t.current.learnerAvatar) || "";
    if (lPhoto && typeof pfFaceHTML === "function") {
      return `<span class="ms-av has-img">${pfFaceHTML(t.name, lPhoto, 48)}</span>`;
    }
    return `<span class="ms-av">${esc(initials(t.name))}</span>`;
  }
  const tut = t.tutor || { id: t.tutorId, name: t.name };
  if (typeof tutorAvatar === "function") {
    return `<span class="ms-av has-img">${tutorAvatar(tut, 48)}</span>`;
  }
  return `<span class="ms-av">${esc(initials(t.name))}</span>`;
}

function msRowHTML(t) {
  const last = lastOf(t);
  const label = t.kind === "team" ? "the PathFinder team" : t.name;
  const n = Number(t.unread) || 0;
  return `<article class="ms-row${n ? " unread" : ""}${PF_MS_OPEN === t.id ? " sel" : ""}" data-thread-open="${esc(
    t.id
  )}" role="button" tabindex="0" aria-label="Open the conversation with ${esc(label)}${n ? ", " + n + " unread" : ""}">
      ${msRowAvatarHTML(t)}
      <span class="ms-row-mid">
        <span class="ms-row-top"><b>${esc(t.name)}</b><time class="ms-when">${esc(msWhen(last.ts))}</time></span>
        <span class="ms-row-bottom">
          <span class="ms-row-last">${esc(pfChatPreview(last)).slice(0, 120)}</span>
          ${n ? `<span class="ms-badge" aria-hidden="true">${n > 99 ? "99+" : n}</span>` : ""}
        </span>
      </span>
      <button class="ms-row-flag" data-report-row="${esc(t.id)}" type="button" aria-label="Report ${esc(
        label
      )}" title="Report ${esc(label)}">${ic("i-flag", "sm")}</button>
    </article>`;
}
function msRowsHTML() {
  const rows = myThreads();
  if (!rows.length) return "";
  return rows.map(msRowHTML).join("");
}
function msConvoHTML() {
  const role = meRole();
  const rows = myThreads();
  const sess = role === "tutor" ? "tutor" : "learner";
  return `<div class="ms-empty">
      <span class="ms-empty-ic">${ic("i-chat", "lg")}</span>
      <b>${rows.length ? "Pick a conversation" : "No conversations yet"}</b>
      <p>${
        rows.length
          ? `One conversation per person. Inside it you find the messages, any documents, and the ${sess === "tutor" ? "learner's" : "tutor's"} next session — a video call you join from there.`
          : `A conversation starts the moment you ${role === "tutor" ? "accept a learner's request" : "ask a tutor for a session"}, or when the PathFinder team writes to you.`
      }</p>
      ${
        rows.length
          ? ""
          : `<button class="btn btn-lime" data-nav="${role === "tutor" ? "tutor-students" : "tutors"}">${
              role === "tutor" ? "See my students" : "Find a tutor"
            }</button>`
      }
    </div>`;
}
function inboxHTML() {
  const rows = myThreads();
  return `<div class="ms-wrap" id="msWrap">
      <section class="ms-list" aria-label="Conversations">
        <header class="ms-list-head">
          <div><h1 class="ms-h1">Messages</h1><span class="ms-list-sub">${msListSub()}</span></div>
        </header>
        <label class="ms-search">${ic("i-search", "sm")}<input id="msSearch" placeholder="Search a person or a subject" aria-label="Search conversations" autocomplete="off"></label>
        <div class="ms-rows" id="msRows">${
          rows.length
            ? rows.map(msRowHTML).join("")
            : `<p class="ms-hint"><span>${ic("i-chat", "sm")}</span> No conversations yet.</p>`
        }</div>
      </section>
      <section class="ms-convo" id="msConvo" aria-label="Conversation">${msConvoHTML()}</section>
    </div>`;
}
function msRefreshRows() {
  const sub = $(".ms-list-sub");
  if (sub) sub.textContent = msListSub();
  const rowsEl = $("#msRows");
  if (!rowsEl) return;
  const rows = myThreads();
  rowsEl.innerHTML = rows.length
    ? rows.map(msRowHTML).join("")
    : `<p class="ms-hint"><span>${ic("i-chat", "sm")}</span> No conversations yet.</p>`;
  const search = $("#msSearch");
  const q = search ? search.value.trim().toLowerCase() : "";
  $$(".ms-row", rowsEl).forEach((r) => {
    r.classList.toggle("sel", Boolean(PF_MS_OPEN) && r.dataset.threadOpen === PF_MS_OPEN);
    r.hidden = !!q && !r.textContent.toLowerCase().includes(q);
  });
}

let PF_MS_PRELOADED = false;
async function msPreloadLive() {
  if (PF_MS_PRELOADED) return;
  if (typeof sb === "undefined" || !sb.live || !sb.live() || !SESSION || SESSION.demo) return;
  PF_MS_PRELOADED = true;
  try {
    if (
      meRole() !== "tutor" &&
      typeof tutorDirectoryLoad === "function" &&
      typeof PF_LIVE_TUTORS !== "undefined" &&
      !PF_LIVE_TUTORS.loadedAt &&
      !PF_LIVE_TUTORS.loading
    ) {
      PF_LIVE_TUTORS.loading = true;
      tutorDirectoryLoad()
        .catch(() => {})
        .then(() => {
          PF_LIVE_TUTORS.loading = false;
          msRefreshRows();
          if (typeof pfChatRefreshHead === "function") pfChatRefreshHead();
        });
    }
    if (typeof pfLiveRefresh === "function") await pfLiveRefresh();
    /* conversations with no session yet: one list call, then the messages of
       each thread that has any. A thread with no messages still needs its
       inbox row, so the list is read first and the messages after it. */
    if (typeof directInboxLoad === "function") {
      const list = await directInboxLoad().catch(() => []);
      if (list.length) {
        for (const d of list.slice(0, 12)) {
          if (!d.threadId) continue;
          if (S.dmsgs && S.dmsgs[d.threadId] && S.dmsgs[d.threadId].length) continue;
          const rows = await directThreadMessagesLoad(d.threadId).catch(() => []);
          if (!rows.length) continue;
          S.dmsgs = S.dmsgs || {};
          S.dmsgs[d.threadId] = rows.map((r) => ({
            sid: r.id,
            from: (!!r.from_learner) === (meRole() !== "tutor") ? "me" : "tutor",
            text: r.body,
            ts: Date.parse(r.created_at) || Date.now(),
            read: true,
            avatar: r.sender_avatar || "",
            doc: typeof pfDocFromRow === "function" ? pfDocFromRow(r) || undefined : undefined
          }));
        }
        save();
        msRefreshRows();
      }
    }
    if (typeof sessionMessagesLoad === "function") {
      const threads = myThreads().filter((t) => t.kind === "person" && t.current);
      let any = false;
      for (const th of threads.slice(0, 12)) {
        const bid = th.current.serverId || th.current.id;
        if (!bid || th.current.localPending) continue;
        const rows = await sessionMessagesLoad(bid).catch(() => []);
        if (!rows.length) continue;
        S.msgs = S.msgs || {};
        const list = (S.msgs[th.current.id] = S.msgs[th.current.id] || []);
        rows.forEach((r) => {
          if (list.some((m) => m.sid === r.id)) return;
          const from = r.from_learner ? "me" : "tutor";
          const ts = Date.parse(r.created_at) || Date.now();
          const twin = list.find((m) => !m.sid && m.text === r.body && Math.abs((m.ts || 0) - ts) < 12e4);
          if (twin) {
            twin.sid = r.id;
            return;
          }
          const mine = meRole() === "tutor" ? !r.from_learner : !!r.from_learner;
          list.push({
            sid: r.id,
            from,
            text: r.body,
            ts,
            read: mine || PF_MS_OPEN === th.id,
            avatar: r.sender_avatar || ""
          });
          any = true;
        });
        list.sort((a, b) => (a.ts || 0) - (b.ts || 0));
      }
      if (any) {
        save();
        msRefreshRows();
        if (typeof pfChatPaint === "function" && $("#chatMsgs")) pfChatPaint();
        if (typeof renderShell === "function") renderShell();
      }
    }
  } catch (e) {}
}

function renderInbox() {
  const box = $("#inboxBox");
  if (!box) return;
  /* Do not destroy an open conversation (or wipe what the user is typing in
     #chatText) when background session refresh repaints the inbox! */
  if ($("#msWrap", box) && PF_MS_OPEN && $("#msConvo #chatMsgs", box)) {
    msRefreshRows();
    return;
  }
  box.innerHTML = inboxHTML();
  wireInbox(box);
  msWireSearch(box);
  msDeepLink();
  msPreloadLive();
  reveal();
}
/* the search box is part of the markup, so it is a new element every render:
   its listener goes on each time, not once with the delegated ones */
function msWireSearch(box) {
  const search = $("#msSearch", box);
  if (!search) return;
  search.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
    $$(".ms-row", box).forEach((r) => {
      r.hidden = !!q && !r.textContent.toLowerCase().includes(q);
    });
  });
}
/* one delegated handler, so repainting rows never leaves a dead button */
function wireInbox(box) {
  if (!box || box.dataset.msWired === "1") return;
  box.dataset.msWired = "1";
  box.addEventListener("click", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const rep = t.closest("[data-report-row]");
    if (rep) {
      msReport(rep.dataset.reportRow);
      return;
    }
    const row = t.closest("[data-thread-open]");
    if (row) msOpen(row.dataset.threadOpen);
  });
  box.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const row = e.target && e.target.closest ? e.target.closest("[data-thread-open]") : null;
    if (!row) return;
    e.preventDefault();
    msOpen(row.dataset.threadOpen);
  });
}
function msReport(id) {
  const th = myThreads().find((x) => String(x.id) === String(id));
  if (!th) return;
  if (th.kind === "team") return reportPersonModal({ kind: "team", name: "the PathFinder team", bookingId: "" });
  reportPersonModal({
    kind: meRole() === "tutor" ? "learner" : "tutor",
    id: th.tutorId,
    name: th.name,
    bookingId: th.current ? th.current.id : ""
  });
}
function msOpen(id) {
  const th = myThreads().find((x) => String(x.id) === String(id));
  if (!th) return;
  PF_MS_OPEN = th.id;
  openMyThread(th);
  const wrap = $("#msWrap");
  if (wrap) wrap.classList.add("open");
  const vb = document.getElementById("viewBody");
  if (vb) vb.classList.add("ms-reading");
  $$(".ms-row", document).forEach((r) => r.classList.toggle("sel", r.dataset.threadOpen === th.id));
  /* the thread marked itself read — refresh the counts and the row badges */
  const sub = $(".ms-list-sub");
  if (sub) sub.textContent = msListSub();
  const rows = $("#msRows");
  if (rows) rows.innerHTML = msRowsHTML();
  $$(".ms-row").forEach((r) => r.classList.toggle("sel", r.dataset.threadOpen === th.id));
  const back = $("#msBack");
  if (back)
    back.addEventListener("click", () => {
      const w = $("#msWrap");
      if (w) w.classList.remove("open");
      const body = document.getElementById("viewBody");
      if (body) body.classList.remove("ms-reading");
      PF_MS_OPEN = "";
    });
}
/* One thread, whichever kind it is: into the page pane when there is one, into
   the quick dialog when a different page asks for it. */
function openMyThread(th) {
  if (!th) return;
  const host = $("#msConvo") ? "#msConvo" : undefined; /* undefined → the page itself */
  if (th.kind === "direct") {
    th.msgs.forEach((m) => {
      if (m.from !== "me") m.read = true;
    });
    save();
    if (typeof openDirectThread === "function") {
      openDirectThread(
        Object.assign({}, th.tutor || { id: th.tutorId, name: th.name }, { threadId: th.threadId, name: th.name, tutorId: th.tutorId }),
        host,
        th.threadId
      );
    }
    return;
  }
  if (th.kind === "person") {
    const side = meRole() === "tutor" ? "tutor" : "learner";
    const b = th.current || th.bookings[th.bookings.length - 1];
    if (!b) return;
    const isOther = (m) => (side === "tutor" ? m.from === "me" || m.from === "learner" : m.from === "tutor");
    /* the thread is the person, so opening it reads everything they ever sent —
       not only the rows that happen to belong to the session on the table */
    (th.bookings || []).forEach((bk) => {
      ((S.msgs && S.msgs[bk.id]) || []).forEach((m) => {
        if (isOther(m)) m.read = true;
      });
    });
    th.msgs.forEach((m) => {
      if (isOther(m)) m.read = true;
    });
    save();
    return openChat(b.id, side, host);
  }
  openTeamThread(th.threadId, host);
}
/* messages.html?b=<bookingId> or ?p=<person> opens straight into that
   conversation, so a "open the conversation" button anywhere in the app can
   point at the page itself. A booking link finds the person who owns it — the
   conversation is the person, the booking is just the session in it. */
function msDeepLink() {
  try {
    const q = new URLSearchParams(location.search || "");
    const b = q.get("b");
    const t = q.get("t");
    const p = q.get("p");
    const dt = q.get("dt");
    const dtutor = q.get("dtutor");
    const rows = myThreads();
    /* a conversation with no session yet: opened by thread id, or by the tutor
       when the thread is being created as the page loads */
    if (!b && !t && !p && (dt || dtutor)) {
      const drow = dt ? rows.find((x) => x.kind === "direct" && String(x.threadId) === String(dt)) : null;
      if (drow) return msOpen(drow.id);
      if (typeof openTutorChat === "function") {
        const found =
          (typeof findTutor === "function" ? findTutor(dtutor) : null) ||
          (PF_TUTORS || []).find((x) => String(x.id) === String(dtutor));
        if (found) openTutorChat(found, "#msConvo");
        return;
      }
    }
    let th = null;
    if (b) th = rows.find((x) => (x.bookings || []).some((bk) => String(bk.id) === String(b)));
    if (!th && p) th = rows.find((x) => x.key === p || x.id === "p" + p);
    if (!th && t) th = rows.find((x) => String(x.id) === "t" + t);
    if (th) msOpen(th.id);
  } catch (e) {
    /* no URL parsing in this environment — the list is still usable */
  }
}

/* ---------- scheduled sessions (the learner's side) ---------- */
/* One session card. The card is a statement of where the session stands plus
   one primary door — the call — and, underneath, the quiet things you might
   want: the conversation, a new slot, a rating, a report. */
function sessCardHTML(b) {
  const role = meRole();
  const foundTut =
    (typeof findTutor === "function" ? findTutor(b.tutorId) : null) ||
    (PF_TUTORS || []).find((x) => String(x.id) === String(b.tutorId));
  const t = foundTut
    ? b.tutorAvatar && !foundTut.avatarUrl
      ? Object.assign({}, foundTut, { avatarUrl: b.tutorAvatar })
      : foundTut
    : { id: b.tutorId, name: b.tutorName || b.tutor || "Tutor", rate: b.rateKes || 450, avatarUrl: b.tutorAvatar || "" };
  const phase = pfPhase(b);
  const tone = pfPhaseTone(phase);
  const other = role === "tutor" ? b.learner || "Learner" : t.name;
  const msgs = (S.msgs && S.msgs[b.id]) || [];
  const unread = msgs.filter(
    (m) =>
      (role === "tutor" ? m.from === "me" || m.from === "learner" : m.from === "tutor") && !m.read && m.from !== "sys"
  ).length;
  const review = (S.reviews || []).find((r) => r.bookingId === b.id);
  const st = pfSessState(b);
  const thread =
    typeof urlFor === "function" ? urlFor(role === "tutor" ? "tutor-messages" : "messages", { b: b.id }) : "";
  const call =
    typeof urlFor === "function"
      ? urlFor("lesson", { b: typeof pfCallId === "function" ? pfCallId(b) : b.id })
      : "../lesson/index.html?b=" + encodeURIComponent(typeof pfCallId === "function" ? pfCallId(b) : b.id);
  const closed = pfIsClosed(b);

  /* the one door */
  const door = closed
    ? `<a class="btn btn-ghost btn-sm" href="${thread}">${ic("i-chat", "sm")} Conversation</a>`
    : st === "ended"
      ? pfIsPaid(b)
        ? typeof pfHasReceipt === "function" && !pfHasReceipt(b)
          ? ""
          : `<button class="btn btn-ghost btn-sm" type="button" data-receipt="${b.id}">${ic(
              "i-file",
              "sm"
            )} Open the receipt</button>`
        : `<a class="btn btn-lime btn-sm" href="${call}">${ic("i-coins", "sm")} Agree the fee</a>`
      : st === "running" || st === "overtime"
        ? `<a class="btn btn-dark btn-sm" href="${call}">${ic("i-video", "sm")} Return to the call</a>`
        : st === "idle" && pfSessCanStart(b)
          ? /* v40: the room opens on payment. Agreed but unpaid, the door is the
               payment — the database refuses to start an unpaid lesson, so this
               button would open a room with a clock that never runs. */
            (typeof pfPayPaid === "function" ? pfPayPaid(b) : pfIsPaid(b))
            ? `<a class="btn btn-lime btn-sm" href="${call}">${ic("i-video", "sm")} Join the call</a>`
            : role === "student"
              ? /* one pay button, and it sends a real prompt: with payments
                   off there is nothing honest to offer here */
                (typeof pfPayMode !== "function" || pfPayMode() === "live" || pfPayMode() === "asking"
                  ? `<button class="btn btn-lime btn-sm" type="button" data-pay-start="${b.id}">${ic("i-coins", "sm")} Pay KES ${esc(typeof pfSessFee === "function" ? pfSessFee(b) : t.rate)}</button>`
                  : `<span class="tiny muted">Payments are not switched on yet</span>`)
              : ""
          : "";

  return `<article class="sess-card" data-session="${b.id}">
      <header class="sess-head">
        <span class="sess-av">${
          role === "tutor"
            ? b.learnerAvatar
              ? pfFaceHTML(other, b.learnerAvatar, 38)
              : esc(initials(other))
            : tutorAvatar(t, 38)
        }</span>
        <div class="sess-who">
          <div class="sess-title"><b>${esc(b.subject || "Session")}</b><span class="chip ${tone}">${esc(
            pfPhaseWord(phase)
          )}</span>
            ${unread ? `<span class="chip lime">${unread} new</span>` : ""}</div>
          <span class="sess-meta">${esc(other)} · ${esc(b.slot || "Slot TBC")} · ${esc(b.mode || "Online")}</span>
        </div>
        <span class="sess-rate">KES ${esc(typeof pfSessRate === "function" ? pfSessRate(b) : t.rate)}<small>/hr</small></span>
      </header>
      ${typeof pfSessStripHTML === "function" ? pfSessStripHTML(b, { door: false }) : ""}
      ${
        /* while the call runs the strip already says everything; the payment
           line appears once there is a figure to settle */
        typeof pfPayPanel === "function" && pfPhase(b) !== "Running" ? pfPayPanel(b) : ""
      }
      ${b.note ? `<p class="sess-note">${ic("i-file", "sm")} ${esc(b.note)}</p>` : ""}
      <div class="tutor-actions">
        ${door}
        <a class="btn btn-ghost btn-sm" href="${thread}">${ic("i-chat", "sm")} ${unread ? "Reply" : "Conversation"}</a>
        ${role === "tutor" && pfIs(b, "Requested") ? `<button class="btn btn-lime btn-sm" data-accept-here="${b.id}">${ic("i-check", "sm")} Accept</button>` : ""}
        ${role === "student" && phase === "Requested" ? `<button class="btn btn-ghost btn-sm" data-resched="${b.id}">${ic("i-refresh", "sm")} Change slot</button>` : ""}
        ${phase === "Completed" && role === "student" ? `<button class="btn btn-lime btn-sm" data-review="${b.id}">${ic("i-star", "sm")} ${review ? "Your rating: ★" + review.stars : "Leave a review"}</button>` : ""}
        ${phase === "Paid" && role === "tutor" ? `<button class="btn btn-lime btn-sm" data-sess-complete="${b.id}">${ic("i-check", "sm")} Mark completed</button>` : ""}
        <button class="btn btn-ghost btn-sm" data-sess-report="${b.id}">${ic("i-flag", "sm")} Report</button>
      </div>
    </article>`;
}
function sessionCards(list) {
  return (
    list ||
    myBookings()
      .slice()
      .sort((a, b) => (b.ts || 0) - (a.ts || 0))
  ).map(sessCardHTML);
}
/* Four groups, because a list of ten identical cards answers no question.
   What is in the call right now, what is next, what is waiting on somebody,
   and what is finished. */
function sessionGroups() {
  const all = myBookings()
    .slice()
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const live = all.filter((b) => pfIs(b, "Running"));
  const next = all.filter((b) => pfIs(b, "Confirmed") && !pfSessRunning(b));
  const wait = all.filter((b) => pfIs(b, "Requested"));
  const done = all.filter((b) => pfIs(b, ["Ended", "Paid", "Completed"]));
  const closed = all.filter((b) => pfIsClosed(b));
  return [
    [
      "live",
      "In the call now",
      live,
      "The clock is running. Join the call to see it, extend it, or finish and settle."
    ],
    ["next", "Next up", next, "Agreed and waiting for the day. The clock starts when the first of you joins the call."],
    ["wait", "Waiting", wait, "Not confirmed yet — the tutor sets the length when they accept."],
    ["done", "Finished", done, "Sessions that ran. A fee is agreed and signed in the call; payment follows."],
    ["closed", "Closed", closed, "Declined or cancelled. Nothing is due."]
  ];
}
/* The learner's page is a calendar now (calendar.js); a tutor's page stays the
   list below, because a tutor is looking at a queue of requests, not a diary.
   One entry point either way: every repaint in the app calls this. */
function renderMySessions() {
  const box = $("#sessionsBox");
  if (!box) return;
  const role = meRole();
  if (role !== "tutor" && typeof pfCalendarRender === "function") return pfCalendarRender(box);
  return renderMySessionsList(box);
}
function renderMySessionsList(box) {
  box = box || $("#sessionsBox");
  if (!box) return;
  const role = meRole();
  const all = myBookings();
  const conf = all.filter((b) => pfIs(b, ["Confirmed", "Running"])).length;
  const pend = all.filter((b) => pfIs(b, "Requested")).length;
  const done = all.filter((b) => pfIs(b, ["Paid", "Completed"])).length;
  const groups = sessionGroups().filter((g) => g[2].length);
  const total = all.length;
  box.innerHTML = `<div class="page-head">
      <div><span class="eyebrow">${role === "tutor" ? "Teaching" : "Plan"}</span><h2 class="page-title">Sessions &amp; calls</h2>
        <p class="page-sub"><span class="chip lime">${conf} confirmed</span><span class="chip amber">${pend} waiting</span><span class="chip">${done} settled</span></p></div>
      <div class="page-acts"><a class="btn btn-ghost btn-sm" href="${urlFor(role === "tutor" ? "tutor-messages" : "messages")}">${ic("i-chat", "sm")} Messages</a>
        <button class="btn btn-lime btn-sm" data-nav="${role === "tutor" ? "tutor-students" : "tutors"}">${ic("i-cal", "sm")} ${role === "tutor" ? "Open requests" : "Book another session"}</button></div>
    </div>
    <div class="alert-mock" style="margin-bottom:14px">${ic("i-video", "sm")} Every session is a video call. It opens in this browser — no install, works on a phone — and the clock starts when the first of you joins. Slots are the weekly windows the tutor published, so “Sat · 9:00–11:00” means every Saturday.</div>
    ${
      total
        ? groups
            .map(
              (g) => `<section class="sess-group" data-group="${g[0]}">
          <div class="sec-head" style="margin-bottom:8px"><div><h3>${esc(g[1])}</h3><p class="tiny muted">${esc(g[3])}</p></div>
            <span class="chip">${g[2].length}</span></div>
          <div class="sess-grid">${sessionCards(g[2]).join("")}</div>
        </section>`
            )
            .join("")
        : `<div class="empty">${ic("i-video")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:6px">No sessions yet</b>
        <p class="small" style="max-width:420px;margin:0 auto 16px">${role === "tutor" ? "Accept a request and the call opens here." : "Ask a verified tutor for a session and it appears here, ready to join on the day."}</p>
        <button class="btn btn-lime" data-nav="${role === "tutor" ? "tutor-students" : "tutors"}">${role === "tutor" ? "See requests" : "Find a tutor"}</button></div>`
    }`;
  wireSessionBox(box);
  reveal();
}

/* Shared wiring for anything that renders session cards (this page and the
   tutors/students pages use the same handlers). */
function wireSessionBox(box) {
  if (!box) return;
  if (typeof pfPayWire === "function") pfPayWire(box);
  if (typeof pfSessWire === "function") pfSessWire(box);
  /* one report flow for both directions, from any page that shows a session */
  $$("[data-report], [data-sess-report]", box).forEach((b) =>
    b.addEventListener("click", () => {
      const id = b.dataset.sessReport || b.dataset.report;
      const bk = S.bookings.find((x) => String(x.id) === String(id));
      if (!bk) return;
      const t = (PF_TUTORS || []).find((x) => x.id === bk.tutorId);
      if (meRole() === "tutor") reportPersonModal({ kind: "learner", name: bk.learner || "Learner", bookingId: bk.id });
      else reportPersonModal({ kind: "tutor", id: bk.tutorId, name: t ? t.name : "Tutor", bookingId: bk.id });
    })
  );
  $$("[data-resched]", box).forEach((b) => b.addEventListener("click", () => rescheduleModal(+b.dataset.resched)));
  $$("[data-review]", box).forEach((b) => b.addEventListener("click", () => reviewModal(+b.dataset.review)));
  $$("[data-sess-complete]", box).forEach((b) =>
    b.addEventListener("click", () => {
      const bk = (S.bookings || []).find((x) => String(x.id) === String(b.dataset.sessComplete));
      if (!bk) return;
      if (pfMove(bk, "Completed")) {
        toast("Session completed", "i-check");
        pfSessionPageRepaint();
      }
    })
  );
}

/* Small, defensive counters the sidebar asks for. They must never throw on a
   page that loads the shell before any thread exists. */
function myUnreadCount() {
  try {
    return myUnread();
  } catch (e) {
    return 0;
  }
}
function myConfirmedCount() {
  try {
    return myBookings().filter((b) => pfIs(b, ["Confirmed", "Running"])).length;
  } catch (e) {
    return 0;
  }
}

/* After a shared modal changes a booking, whichever page is open repaints. */
function pfSessionPageRepaint() {
  /* renderTutors repaints whatever container this page uses, so it is asked
     without a selector of its own */
  if (typeof renderTutors === "function") renderTutors();
  if (typeof renderMySessions === "function" && document.getElementById("sessionsBox")) renderMySessions();
  if (typeof renderInbox === "function" && document.getElementById("inboxBox")) renderInbox();
  if (typeof renderRoom === "function" && document.getElementById("roomBox")) renderRoom();
}

/* ---------- learner reviews + reschedule ----------
   A review can only exist for a session the tutor marked complete, and it is
   shown back to the learner (never merged into the tutor's published rating). */
const reviewOf = (b) => (S.reviews || []).find((r) => String(r.bookingId) === String(b.id));

function reviewModal(id) {
  const b = S.bookings.find((x) => x.id === id);
  const t = b && ((typeof findTutor === "function" ? findTutor(b.tutorId) : null) || PF_TUTORS.find((x) => x.id === b.tutorId));
  if (!b || !t) return;
  if (b.status !== "Completed") {
    toast("You can review a session once it is marked complete", "i-info");
    return;
  }
  const prev = reviewOf(b);
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">${tutorAvatar(t, 44)}
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">How was the session?</h3><p class="tiny muted">${esc(b.subject)} · ${esc(t.name)} · ${esc(b.slot)}</p></div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div><div class="divider"></div>
    <label class="flab">Your rating</label>
    <div class="prog-chips" id="rvStars" style="margin-bottom:6px">${[1, 2, 3, 4, 5].map((n) => `<button class="quiz-opt${prev && prev.stars === n ? " sel" : ""}" data-star="${n}" aria-label="${n} star${n > 1 ? "s" : ""}">★ ${n}</button>`).join("")}</div>
    <label class="flab" for="rvText" style="margin-top:10px">Anything other learners should know? (optional)</label>
    <textarea class="input" id="rvText" rows="3" maxlength="200" placeholder="Was the explanation clear? Did they keep time?">${esc(prev ? prev.text : "")}</textarea>
    <div class="alert-mock" style="margin-top:12px;font-size:12.5px">${ic("i-info", "sm")} Reviews are shown to you and kept on this device. They never include contact details, and ratings stay separate from the tutor's published score until a moderator reviews them.</div>
    <div style="display:flex;gap:10px;margin-top:16px"><button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-lime" id="rvSave" style="margin-left:auto">${ic("i-check", "sm")} Save review</button></div>`);
  let stars = prev ? prev.stars : 0;
  $$("#rvStars [data-star]").forEach((btn) =>
    btn.addEventListener("click", () => {
      stars = +btn.dataset.star;
      $$("#rvStars [data-star]").forEach((x) => x.classList.toggle("sel", x === btn));
    })
  );
  $("#rvSave").addEventListener("click", () => {
    if (!stars) {
      toast("Pick a rating first", "i-info");
      return;
    }
    S.reviews = (S.reviews || []).filter((r) => String(r.bookingId) !== String(b.id));
    S.reviews.unshift({
      id: "r" + Date.now(),
      bookingId: b.id,
      tutorId: b.tutorId,
      stars,
      text: $("#rvText").value.trim(),
      ts: Date.now()
    });
    if (typeof push === "function") push("review", S.reviews[0]);
    save();
    closeModal();
    pfSessionPageRepaint();
    if (typeof addNote === "function")
      addNote({
        to: "tutor",
        kind: "message",
        from: "Learner review",
        title: `${stars}★ review from ${b.learner || "a learner"}`,
        body: ($("#rvText").value.trim() || "(no comment)") + " · " + b.subject,
        link: "tspace"
      });
    toast("Review saved", "i-star");
  });
}

function rescheduleModal(id) {
  const b = S.bookings.find((x) => x.id === id);
  const t = b && ((typeof findTutor === "function" ? findTutor(b.tutorId) : null) || PF_TUTORS.find((x) => x.id === b.tutorId));
  if (!b || !t) return;
  const slots = t.slots || [];
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">${tutorAvatar(t, 44)}
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">Change the slot</h3><p class="tiny muted">${esc(b.subject)} · ${esc(t.name)}</p></div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div><div class="divider"></div>
    <label class="flab">Pick another published slot</label>
    <div class="prog-chips" id="rsSlots" style="margin-bottom:4px">${slots.map((s, i) => `<button class="quiz-opt${s.d === (b.slot || "").slice(0, 3) && i === 0 ? " sel" : ""}" data-rs="${i}">${esc(s.d)} · ${esc(s.t)}</button>`).join("")}</div>
    <p class="tiny muted" style="margin-top:8px">Your request goes back to ${esc(t.name.split(" ")[0])} for approval. The chat and your note stay exactly as they are.</p>
    <div style="display:flex;gap:10px;margin-top:16px"><button class="btn btn-ghost" data-close>Keep current slot</button>
      <button class="btn btn-lime" id="rsSave" style="margin-left:auto">${ic("i-check", "sm")} Request change</button></div>`);
  let pick = -1;
  $$("#rsSlots [data-rs]").forEach((btn) =>
    btn.addEventListener("click", () => {
      pick = +btn.dataset.rs;
      $$("#rsSlots [data-rs]").forEach((x) => x.classList.toggle("sel", x === btn));
    })
  );
  $("#rsSave").addEventListener("click", () => {
    if (pick < 0) {
      toast("Pick a slot first", "i-info");
      return;
    }
    const label = `${slots[pick].d} ${slots[pick].t}`;
    b.slot = label;
    b.status = "Requested";
    b.ts = Date.now();
    S.msgs[b.id] = S.msgs[b.id] || [];
    S.msgs[b.id].push({ from: "me", text: `Could we move the session to ${label}?`, ts: Date.now() });
    save();
    closeModal();
    pfSessionPageRepaint();
    if (typeof addNote === "function")
      addNote({
        to: "tutor",
        kind: "request",
        from: "Learner · " + (b.learner || "Learner"),
        title: "Slot change requested",
        body: `${b.subject} · now ${label}. Approve or decline it in your workspace.`,
        link: "tspace"
      });
    toast("Slot change requested", "i-refresh");
  });
}
