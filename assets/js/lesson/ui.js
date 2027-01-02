/* What the call is for. The old text room kept this list under the session and
   it was the one thing in there worth keeping: a learner and a tutor sit down
   with four things to get through, not a blank page. It is filled from the
   subject when the lobby opens. */
const LESSON_AGENDA = {
  Mathematics: ["Algebra and indices", "Trigonometry identities", "Statistics and probability", "Calculus basics"],
  Physics: ["Circuits and Ohm's law", "Waves and sound", "Electromagnetism", "Practical write-up"],
  Chemistry: ["Organic reaction schemes", "Mole calculations", "Practical titration", "Periodic trends"],
  Biology: ["Genetics crosses", "Transport in plants", "Ecology and adaptation", "Practical drawing"],
  English: ["Comprehension strategy", "Essay structure", "Set-text quotes", "Grammar and punctuation"],
  Kiswahili: ["Insha structure", "Fasihi na mazoezi", "Ufahamu", "Sarufi"],
  "Computer Studies": ["Data representation", "Algorithms and flowcharts", "Databases", "Networks"],
  Business: ["Ledger entries", "Ratio analysis", "Business structures", "Case study answers"]
};
function lessonAgenda(subject) {
  const hit = Object.keys(LESSON_AGENDA).find((k) =>
    String(subject || "")
      .toLowerCase()
      .includes(k.toLowerCase())
  );
  return (
    LESSON_AGENDA[hit] || ["Walk through the topic", "Mark my attempt", "Fix the weak step", "Plan what to revise next"]
  );
}
/* The agenda this lesson actually has: the tutor's own lines when they were
   set (lesson_brief carries them), the subject's starting list otherwise. It
   lives on LSN so the lobby, the room and an edit in one place all read the
   same array. */
const AGENDA_MAX = 8;
function agendaClean(items) {
  return (Array.isArray(items) ? items : [])
    .map((t) => String(t == null ? "" : t).trim().slice(0, 120))
    .filter(Boolean)
    .slice(0, AGENDA_MAX);
}
function agendaSet(items) {
  LSN.agenda = agendaClean(items);
  return LSN.agenda.length > 0;
}
function agendaNow() {
  if (typeof LSN !== "undefined" && Array.isArray(LSN.agenda) && LSN.agenda.length) return LSN.agenda;
  const b = (typeof LSN !== "undefined" && LSN.brief) || {};
  return lessonAgenda(b.subject);
}
function uiAgenda(subject) {
  const list = document.getElementById("lobbyAgenda");
  if (!list) return;
  const b = (typeof LSN !== "undefined" && LSN.brief) || {};
  const fromServer = Array.isArray(b.agenda) && b.agenda.length;
  if (fromServer && !(Array.isArray(LSN.agenda) && LSN.agenda.length)) agendaSet(b.agenda);
  const items = fromServer || (Array.isArray(LSN.agenda) && LSN.agenda.length) ? agendaNow() : lessonAgenda(subject);
  list.innerHTML = items
    .map((t) => `<li>${String(t).replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c])}</li>`)
    .join("");
  list.hidden = false;
  /* the tutor may edit the list here, before the call starts */
  const edit = document.getElementById("agendaEditBtn");
  if (edit) edit.hidden = !(typeof LSN !== "undefined" && LSN.role === "tutor");
  const head = document.getElementById("agendaHead");
  if (head) head.textContent = fromServer || (Array.isArray(LSN.agenda) && LSN.agenda.length) ? "Set by your tutor" : "What to get through";
}

/* ============================================================
   Live lesson — everything you can see.

   Kept apart from app.js on purpose: the screen can be repainted from any state,
   and every paint is guarded, so a missing button never throws in the middle of
   joining a lesson. The join button and the camera preview have to work even if
   something cosmetic is wrong.
   ============================================================ */

const UI = {
  tiles: {},
  chatRendered: new Set(),
  handPeople: {},
  net: "connecting",
  startedAt: 0
};

/* Call-7 / Call-18: the other person's name comes from the booking before any
   fallback, and "You" never doubles into "You (you)". */
function callOtherName() {
  const b = (typeof LSN !== "undefined" && LSN.brief) || {};
  return b.role === "tutor" ? b.learner_name || "Learner" : b.tutor_name || "Tutor";
}
function callSelfLabel() {
  const name = (typeof LSN !== "undefined" && LSN.brief && LSN.brief.my_name) || "You";
  return name === "You" ? "You" : name + " (you)";
}

/* ---------- lobby ---------- */
/* Lobby-5: the brief may not carry a name. Walk the saved account and profile
   first, then fall back to a role word — never leave the field blank. */
function lobbySavedName(isTutor) {
  try {
    const sess = JSON.parse(localStorage.getItem("pf-session-v1") || "null");
    const state = JSON.parse(localStorage.getItem("pf-state-v1") || "null");
    const name =
      (state && state.profile && state.profile.name) ||
      (sess && sess.name) ||
      (sess && sess.user && sess.user.name) ||
      "";
    if (String(name).trim()) return String(name).trim().slice(0, 40);
  } catch (e) {}
  return isTutor ? "Tutor" : "Learner";
}
function uiLobby(brief) {
  const b = brief || {};
  const isTutor = b.role === "tutor";
  const who = isTutor ? b.learner_name : b.tutor_name;
  setText("#lobbyEyebrow", isTutor ? "Your lesson" : "Lesson with " + (b.tutor_name || "a tutor"));
  setText("#lessonTitle", b.subject || "Lesson");
  setText(
    "#lessonMeta",
    [b.slot_label, b.mode_label, who ? (isTutor ? "Learner: " + who : "Tutor: " + who) : ""].filter(Boolean).join(" · ")
  );
  uiAgenda(b.subject);
  uiLobbyCount(UI.lobbyPeople || Number(b.in_room || 0));
  setText("#lobbyRole", isTutor ? "You are the tutor" : "You are the learner");
  if (b.group) setText("#lobbyEyebrow", "Group lesson" + (isTutor ? "" : " with " + (b.tutor_name || "a tutor")));
  const nameInput = document.getElementById("joinName");
  if (nameInput && !nameInput.value) nameInput.value = b.my_name || lobbySavedName(isTutor);
  setText(
    "#joinNote",
    isTutor
      ? "Joining opens the room for the learner. Ending it closes the room for both of you."
      : "Joining turns your camera and microphone on. You can switch either off at any time."
  );
  setLeaveLabel(isTutor);
}

/* "0 of 2 in the room". It used to be painted once, from a field the database
   never sends, so it said 0 with the other person sitting there waiting. It is
   now whatever presence says at this second: a list of people, or a number before
   the channel has answered. */
function uiLobbyCount(who) {
  const people = Array.isArray(who) ? who : null;
  if (people) UI.lobbyPeople = people;
  const b = (typeof LSN !== "undefined" && LSN.brief) || {};
  const seats = Number(b.people_total || b.seats_total || 2) || 2;
  const n = people ? people.length : Number(who) || 0;
  const line = n + " of " + Math.max(seats, n) + " in the room";
  setText("#roomCountText", line);
  setText("#lobbyRoomCount", line);
  const pill = document.getElementById("lobbyRoomCount");
  if (pill) {
    pill.dataset.count = String(n);
    pill.title = people && n ? people.map((p) => p.name).join(", ") + (n === 1 ? " is" : " are") + " in the room" : "";
  }
}

function uiChecks(result) {
  const set = (sel, ok, label, tone) => {
    const el = document.querySelector(sel);
    if (!el) return;
    el.classList.toggle("is-bad", tone === "bad");
    el.classList.toggle("is-warn", tone === "warn");
    const text = el.lastChild;
    if (text && text.nodeType === 3) text.textContent = " " + label;
    else el.appendChild(document.createTextNode(" " + label));
  };
  if (!result) return;
  set("#checkCam", result.cam, result.cam ? "Camera ready" : "No camera", result.cam ? "" : "warn");
  set("#checkMic", result.mic, result.mic ? "Microphone ready" : "No microphone", result.mic ? "" : "warn");
}

function uiNetCheck(ok) {
  const set = (sel, label, tone) => {
    const el = document.querySelector(sel);
    if (!el) return;
    el.classList.toggle("is-bad", tone === "bad");
    el.classList.toggle("is-warn", tone === "warn");
    const text = el.lastChild;
    if (text && text.nodeType === 3) text.textContent = " " + label;
    else el.appendChild(document.createTextNode(" " + label));
  };
  set("#checkNet", ok ? "Connection good" : "Connection is slow", ok ? "" : "warn");
}

function uiMicMeter(level) {
  const bars = $$("#micMeter i");
  if (!bars.length) return;
  const lit = Math.round(level * bars.length);
  bars.forEach((bar, i) => {
    const hot = i < lit;
    bar.style.height = (hot ? 6 + i * 2.2 : 4) + "px";
    bar.classList.toggle("is-hot", hot && lit >= bars.length - 1);
  });
}

function uiLobbyCamOff(off) {
  toggle("#previewOff", off);
  const v = document.getElementById("selfPreview");
  if (v) v.style.visibility = off ? "hidden" : "visible";
}

/* The leave button says what it does, and says it shorter on a phone. */
function setLeaveLabel(isTutor) {
  setText("#leaveLabel", isTutor ? "End lesson" : "Leave");
  setText("#leaveLabelShort", "End");
}

/* ---------- the room ---------- */
function uiLive(brief) {
  const b = brief || {};
  const isTutor = b.role === "tutor";
  setText("#liveTitle", b.subject || "Lesson");
  setText(
    "#liveMeta",
    [
      b.slot_label,
      b.role === "tutor" ? (b.learner_name ? "with " + b.learner_name : "") : b.tutor_name ? "with " + b.tutor_name : ""
    ]
      .filter(Boolean)
      .join(" · ")
  );
  setText("#mainVideoName", isTutor ? b.learner_name || "Learner" : b.tutor_name || "Tutor");
  setLeaveLabel(isTutor);
}

/* Remote cameras: the first one is the big picture, the rest are tiles, and your
   own camera is the small one in the corner so you can see what they see.

   A picture is always one of three things: a camera, a still,
   or the person's initials. "Camera off" is something said under a name, not a
   name — the big box used to be titled with it. */
function uiStill(which) {
  const st = typeof LSN !== "undefined" && LSN.brief && LSN.brief.stills;
  return (st && st[which]) || "";
}
function uiPicture(box, opt) {
  const video = box.querySelector("video");
  const img = box.querySelector("img");
  const off = box.querySelector(".fc-off, .fc-tile-off");
  let live = false;
  if (opt.track && video) {
    try {
      opt.track.play(video);
      live = true;
    } catch (e) {}
  }
  if (video) video.style.visibility = live ? "visible" : "hidden";
  const still = !live && opt.still ? opt.still : "";
  if (img) {
    if (still && img.getAttribute("src") !== still) img.setAttribute("src", still);
    img.hidden = !still;
  }
  if (off) {
    off.hidden = live || Boolean(still);
    const text = off.querySelector("span") || off;
    setText(text, initials(opt.name));
  }
  box.classList.toggle("is-camoff", !live && !still);
  return live || Boolean(still);
}

function uiVideo(list) {
  const remotes = Array.isArray(list) ? list : [];
  const mainEl = document.getElementById("mainVideoBox");
  const tileBox = document.getElementById("tileBox");
  if (!mainEl || !tileBox) return;

  const me = (LSN.brief && LSN.brief.my_name) || "You";
  const myCam = Media.cam && LSN.camOn ? Media.cam : null;
  const main = remotes[0] || null;
  /* somebody else is here: with a camera, a still, or simply present */
  const others = (LSN.people || []).filter((p) => String(p.id) !== String((LSN.brief && LSN.brief.my_id) || ""));
  const together = Boolean(main || uiStill("main") || others.length);
  UI.alone = !together;
  if (together) {
    const name = (main && mediaRemoteName(main.uid)) || (others[0] && others[0].name) || callOtherName();
    uiPicture(mainEl, { track: main && main.user && main.user.videoTrack, still: uiStill("main"), name: name });
    setText("#mainVideoName", name);
  } else {
    /* nobody else yet: the big picture is you, so the space is not blank */
    uiPicture(mainEl, { track: myCam, still: LSN.camOn ? uiStill("self") : "", name: me });
    setText("#mainVideoName", callSelfLabel());
  }

  /* Nobody else has joined yet *and* your own camera is off: the waiting card is
     the honest thing to put there. With your camera on you are looking at
     yourself, and that is enough. */
  const waiting = document.getElementById("waiting");
  if (waiting) waiting.hidden = !(!together && !myCam && LSN.joined);

  const wanted = [];
  remotes.slice(1).forEach((r) => wanted.push({ key: "u" + r.uid, user: r.user, name: mediaRemoteName(r.uid) }));
  /* alone, the big picture is already you and a second one would be noise */
  if (together) wanted.push({ key: "self", user: null, name: me, self: true });

  const keep = {};
  wanted.forEach((item) => {
    let el = UI.tiles[item.key];
    if (!el) {
      el = document.createElement("div");
      el.className = "lsn-tile";
      el.innerHTML =
        '<video autoplay playsinline></video><img alt="" hidden /><div class="fc-tile-off" hidden></div><span class="lsn-video-name"></span>';
    }
    el.querySelector("video").muted = Boolean(item.self);
    setText(el.querySelector(".lsn-video-name"), item.self && item.name !== "You" ? item.name.split(" ")[0] + " (You)" : item.name || "");
    keep[item.key] = el;
    uiPicture(el, {
      track: item.self ? myCam : item.user && item.user.videoTrack,
      still: item.self && LSN.camOn ? uiStill("self") : "",
      name: item.name
    });
    el.dataset.key = item.key;
    el.classList.toggle("is-draggable", Boolean(item.self));
    if (!el.parentNode) tileBox.appendChild(el);
  });

  Object.keys(UI.tiles).forEach((key) => {
    if (keep[key]) return;
    const el = UI.tiles[key];
    if (el && el.parentNode) el.parentNode.removeChild(el);
  });
  UI.tiles = keep;
}

/* ---------- chat ---------- */
/* A message the server would not take is marked where it is, not only in a
   toast that disappears: the row stays on screen, so an unmarked row would look
   delivered to the person who wrote it and to nobody else. */
function uiChatUnsent(id) {
  const list = document.getElementById("chatList");
  const key = String(id || "").replace(/"/g, "");
  if (!list || !key) return false;
  const row = list.querySelector('.lsn-msg[data-id="' + key + '"]');
  if (!row) return false;
  row.classList.add("is-unsent");
  const main = row.querySelector(".lsn-msg-main");
  if (main && !main.querySelector(".lsn-msg-unsent")) {
    const tag = document.createElement("span");
    tag.className = "lsn-msg-unsent";
    tag.textContent = "Not saved — only on this screen";
    main.appendChild(tag);
  }
  return true;
}

function uiChatSent(id) {
  const list = document.getElementById("chatList");
  const key = String(id || "").replace(/"/g, "");
  if (!list || !key) return false;
  const row = list.querySelector('.lsn-msg[data-id="' + key + '"]');
  if (!row) return false;
  row.classList.remove("is-unsent");
  const tag = row.querySelector(".lsn-msg-unsent");
  if (tag) tag.remove();
  return true;
}

/* ---------- a file row in the room ----------
   The room loads none of the shell's chat code, so the card is drawn here with
   the sprite this page already has (ms-down, ms-clip, ms-check). It keeps the
   same shape as the inbox card so a file looks the same in both places:
   an icon, the name, the kind and size, and a door that opens it.
   The url is minted on demand and lives a minute — a button, not a link, so a
   dead url can never be followed. */
const UI_FILE_KINDS = {
  pdf: "PDF", doc: "Word", docx: "Word", ppt: "Slides", pptx: "Slides",
  xls: "Sheet", xlsx: "Sheet", txt: "Text", png: "Image", jpg: "Image", jpeg: "Image", zip: "Zip"
};
function uiFileSize(b) {
  const n = Number(b) || 0;
  if (!n) return "";
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return Math.round(n / 1024) + " KB";
  return (n / (1024 * 1024)).toFixed(1) + " MB";
}
function uiFileCardHTML(f) {
  const ext = String(f.name || "").split(".").pop().toLowerCase();
  const kind = UI_FILE_KINDS[ext] || "File";
  const meta = [kind, uiFileSize(f.bytes)].filter(Boolean).join(" · ");
  const ready = f.ready !== false;
  return (
    '<span class="mf-ic"><svg><use href="#ms-clip" /></svg></span>' +
    '<span class="mf-t"><b>' + esc(f.name || "Document") + "</b><span>" + esc(ready ? meta : "Still uploading…") + "</span></span>" +
    (ready
      ? '<button class="mf-a" type="button" data-room-file="' + esc(String(f.id)) + '" aria-label="Open ' + esc(f.name || "file") + '"><svg><use href="#ms-down" /></svg></button>'
      : "")
  );
}
function uiFileCard(slot, f) {
  if (!slot || !f) return;
  const card = document.createElement("div");
  card.className = "lsn-file" + (f.ready === false ? " is-up" : "");
  card.innerHTML = uiFileCardHTML(f);
  slot.replaceChildren(card);
}
/* one handler for the whole room: the file list is rebuilt on every state read */
function uiFileOpen(ev) {
  const btn = ev && ev.target && ev.target.closest ? ev.target.closest("[data-room-file]") : null;
  if (!btn) return;
  const id = btn.getAttribute("data-room-file");
  if (!id || btn.classList.contains("is-up")) return;
  btn.classList.add("is-up");
  if (typeof apiChatFileUrl !== "function") return;
  apiChatFileUrl(Number(id))
    .then((url) => {
      btn.classList.remove("is-up");
      if (url && /^https?:\/\//i.test(url)) window.open(url, "_blank", "noopener");
    })
    .catch((e) => {
      btn.classList.remove("is-up");
      if (typeof toast === "function")
        toast((e && e.message) || "That file cannot be opened right now — ask them to send it again.", "warn");
    });
}
/* A file the room sent: the placeholder row was drawn before the server had
   answered, so its id is local and its file id is 0. When the server's row
   arrives the same element takes the server's id — no second bubble — and the
   card is redrawn with the file it can actually open. */
function uiChatReconcileFile(localId, row) {
  const list = document.getElementById("chatList");
  const key = String(localId || "").replace(/"/g, "");
  if (!list || !key || !row) return false;
  const el = list.querySelector('.lsn-msg[data-id="' + key + '"]');
  if (!el) return false;
  UI.chatRendered.delete(key);
  if (row.id) {
    el.dataset.id = String(row.id);
    UI.chatRendered.add(String(row.id));
  }
  const slot = el.querySelector(".lsn-msg-file");
  if (slot && row.file_id) {
    uiFileCard(slot, {
      id: row.file_id,
      name: String(row.file_name || row.name || "Document"),
      bytes: row.file_bytes,
      ready: row.file_ready !== false
    });
  }
  return true;
}

function uiChatAdd(message) {
  if (!message || !message.id) return false;
  if (UI.chatRendered.has(String(message.id))) return false;
  UI.chatRendered.add(String(message.id));
  const list = document.getElementById("chatList");
  if (!list) return true;
  /* Call-19: "No messages yet" is a placeholder, not the first message. */
  const empty = list.querySelector(":scope > p.lsn-sub");
  if (empty) empty.remove();
  const mine = String(message.from_id) === String((LSN.brief && LSN.brief.my_id) || "");
  const row = document.createElement("div");
  row.className = "lsn-msg" + (mine ? " is-mine" : "");
  row.dataset.id = String(message.id);
  /* "Mr. David Ochieng · 14:18" — the name, the minute, then the words */
  const said = message.at || message.created_at || Date.now();
  const when = new Date(typeof said === "number" ? said : Date.parse(said) || Date.now());
  const clock = message.clock || String(when.getHours()).padStart(2, "0") + ":" + String(when.getMinutes()).padStart(2, "0");
  const name = String(message.name || "Someone");
  /* A row can carry a file. The words are the caption (or the file name when
     there is no caption); the card under them is the file, drawn by the same
     code the messages page uses, so the room and the inbox look the same. The
     url is minted on demand — a signed url from a minute ago is dead. */
  /* a row sent from this phone has no file id yet (0) but does have a name:
     the card is drawn straight away and its door appears when the server's id
     lands in uiChatReconcileFile */
  const file = message.file_name
    ? {
        fileId: message.file_id || 0,
        name: String(message.file_name),
        ready: message.file_ready !== false && Number(message.file_id) > 0
      }
    : null;
  const words = message.body || (file ? file.name : "");
  row.innerHTML =
    '<div class="lsn-msg-main"><b>' +
    esc(mine && name !== "You" ? name.split(" ")[0] + " (You)" : name) +
    " · " +
    esc(clock) +
    "</b><p>" +
    esc(words) +
    "</p>" +
    (file ? '<div class="lsn-msg-file" data-file-id="' + esc(String(file.fileId)) + '"></div>' : "") +
    "</div>";
  list.appendChild(row);
  if (file) {
    const slot = row.querySelector(".lsn-msg-file");
    if (slot)
      uiFileCard(slot, {
        id: file.fileId,
        name: file.name,
        bytes: message.file_bytes,
        ready: message.file_ready
      });
  }
  list.scrollTop = list.scrollHeight;
  uiUnread(!mine);
  return true;
}

/* the amber dot on the chat button: something was said while the panel was shut */
function uiUnread(arrived) {
  const dot = document.getElementById("chatUnread");
  const live = document.getElementById("liveScreen");
  if (!dot || !live) return;
  const pane = document.getElementById("paneChat");
  const reading = live.classList.contains("is-panel") && pane && pane.classList.contains("is-on");
  if (reading) dot.hidden = true;
  else if (arrived) dot.hidden = false;
}

function uiChatLoad(messages) {
  const list = document.getElementById("chatList");
  if (list) list.innerHTML = "";
  UI.chatRendered = new Set();
  (Array.isArray(messages) ? messages : []).forEach((m) => uiChatAdd(m));
  if (!(messages || []).length && list) {
    list.innerHTML = '<p class="lsn-sub" style="padding: 6px 2px">No messages yet. Say hello.</p>';
  }
  if (list) list.scrollTop = list.scrollHeight;
}

/* ---------- people ---------- */
function uiPeople(people) {
  const list = document.getElementById("peopleList");
  const rows = Array.isArray(people) ? people : [];
  LSN.people = rows;
  UI.muted = UI.muted || {};
  const seats = Number((LSN.brief && (LSN.brief.people_total || LSN.brief.seats_total)) || 2) || 2;
  /* Call-8: the people stream lists the *others*; count yourself once joined. */
  const count = Math.max(rows.length, typeof LSN !== "undefined" && LSN.joined ? 1 : 0);
  uiLobbyCount(count);
  /* the header pill and the phone People tab say the same thing in fewer words */
  setText("#peoplePillText", count + " of " + Math.max(seats, count));
  if (!list) return;
  if (!rows.length) {
    list.innerHTML = '<li><span class="lsn-sub">Nobody else is here yet.</span></li>';
    return;
  }
  list.innerHTML = rows
    .map((p) => {
      const isMe = String(p.id) === String((LSN.brief && LSN.brief.my_id) || "");
      const role = p.role === "tutor" ? "Tutor" : "Learner";
      const hand = p.hand ? " · hand raised" : "";
      /* Ask 2: every other person in the room carries a Mute button. Pressing
         it silences them here (the remote audio track is disabled) and tells
         the room; a tutor's press also turns that person's microphone off at
         the microphone itself, which is the only way it works in channel mode
         — the SDK's muteRemote() is P2P-only and is not in this RTC path. */
      const muted = Boolean(UI.muted && UI.muted[String(p.name || p.id)]);
      const btn = isMe
        ? ""
        : '<button class="lsn-mute' +
          (muted ? " is-muted" : "") +
          '" type="button" data-mute-id="' +
          esc(p.id || "") +
          '" data-mute-name="' +
          esc(p.name || "") +
          '" aria-pressed="' +
          String(muted) +
          '" aria-label="' +
          (muted ? "Unmute " : "Mute ") +
          esc(p.name || "this person") +
          '">' +
          (muted ? "Unmute" : "Mute") +
          "</button>";
      return (
        '<li data-person="' +
        esc(p.id || "") +
        '"><span class="lsn-avatar">' +
        esc(initials(p.name)) +
        "</span><span>" +
        esc(p.name || "Someone") +
        (isMe && p.name && p.name !== "You" ? " (you)" : "") +
        '</span><span class="who">' +
        esc((muted ? "Muted · " : "") + role + hand) +
        "</span>" +
        btn +
        "</li>"
      );
    })
    .join("");
  /* the buttons are wired here, once per paint: the list is rebuilt on every
     presence change, so a listener on the list itself survives the rebuild */
  if (!list.dataset.muteWired) {
    list.dataset.muteWired = "1";
    list.addEventListener("click", (ev) => {
      const btn = ev.target.closest && ev.target.closest("[data-mute-name]");
      if (!btn) return;
      const name = btn.dataset.muteName || "";
      const id = btn.dataset.muteId || "";
      const on = !(UI.muted && UI.muted[name]);
      if (typeof lessonMutePerson === "function") lessonMutePerson(id, name, on);
    });
  }
}

/* ---------- notes ---------- */
function uiNotesSet(text) {
  const box = document.getElementById("notesBox");
  if (!box) return;
  if (document.activeElement === box) return;
  box.value = String(text || "");
}

function uiNotesState(text, tone) {
  setText("#notesSaved", text);
  const el = document.getElementById("notesSaved");
  if (el) el.style.color = tone === "bad" ? "#c9382c" : "";
}

/* ---------- controls ---------- */
function uiMic(on) {
  const mic = document.getElementById("ctlMic");
  if (mic) {
    mic.classList.toggle("is-off", !on);
    mic.setAttribute("aria-pressed", String(Boolean(on)));
    const label = mic.querySelector(".lbl");
    const icon = mic.querySelector("use");
    if (label) label.textContent = on ? "Mute" : "Unmute";
    const short = mic.querySelector(".lbl-s");
    if (short) short.textContent = on ? "Mute" : "Unmute";
    if (icon) icon.setAttribute("href", on ? "#ms-mic" : "#ms-micoff");
    mic.setAttribute("aria-label", on ? "Mute" : "Unmute");
  }
  const self = document.getElementById("selfMicBtn");
  if (self) {
    self.classList.toggle("is-off", !on);
    self.setAttribute("aria-pressed", String(Boolean(on)));
    const icon = self.querySelector("use");
    if (icon) icon.setAttribute("href", on ? "#li-mic" : "#li-mic-off");
    /* a screen reader hears the action, not the state */
    const say = on ? "Mute microphone" : "Unmute microphone";
    self.setAttribute("aria-label", say);
    self.title = say;
  }
}

function uiCam(on) {
  const cam = document.getElementById("ctlCam");
  if (cam) {
    cam.classList.toggle("is-off", !on);
    cam.setAttribute("aria-pressed", String(Boolean(on)));
    const icon = cam.querySelector("use");
    if (icon) icon.setAttribute("href", on ? "#ms-cam" : "#ms-camoff");
  }
  const self = document.getElementById("selfCamBtn");
  if (self) {
    self.classList.toggle("is-off", !on);
    self.setAttribute("aria-pressed", String(Boolean(on)));
    const icon = self.querySelector("use");
    if (icon) icon.setAttribute("href", on ? "#li-cam" : "#li-cam-off");
    const say = on ? "Turn the camera off" : "Turn the camera on";
    self.setAttribute("aria-label", say);
    self.title = say;
  }
  uiLobbyCamOff(!on);
}

function uiHand(on) {
  LSN.handRaised = Boolean(on);
  const btn = document.getElementById("ctlHand");
  if (btn) {
    btn.classList.toggle("is-hand", Boolean(on));
    btn.setAttribute("aria-pressed", String(Boolean(on)));
    const label = btn.querySelector(".lbl");
    if (label) label.textContent = on ? "Lower hand" : "Raise hand";
    const short = btn.querySelector(".lbl-s");
    if (short) short.textContent = on ? "Lower" : "Hand";
    btn.setAttribute("aria-label", on ? "Lower hand" : "Raise hand");
  }
  const more = document.querySelector("#moreHand b");
  if (more) more.textContent = on ? "Lower your hand" : "Raise your hand";
  toggle("#handNote", Boolean(on));
}

/* ============================================================
   The connection pill, told from the phone's own answer
   ------------------------------------------------------------
   The pill used to say "4G · Clear" whenever the socket was up — a claim about
   the network made by something that cannot see the network. A learner on 3G in
   Kisumu was being told they had 4G, and the "3G Lite" switch beside it looked
   like decoration because nothing ever suggested turning it on.

   It now reads navigator.connection.effectiveType (Chromium, and most Android
   browsers in Kenya), falls back to navigator.onLine, and says the truth:

       "4G · Clear"  ·  "3G · Fair"  ·  "2G · Slow"  ·  "Offline"

   On 2G or 3G the pill offers 3G Lite, and the room switches to it by itself
   the first time — 240p uses about a third of the data, and on a 2G/3G link
   that is the difference between a lesson and a slideshow. The switch stays in
   the learner's hands: once they turn it off, it is never turned back on for
   them.
   ============================================================ */
function uiConnection() {
  if (typeof navigator === "undefined") return { type: "", label: "", tone: "", slow: false };
  const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
  const type = c && c.effectiveType ? String(c.effectiveType) : "";
  const offline = navigator.onLine === false;
  if (offline) return { type: "offline", label: "Offline", tone: "bad", slow: false, offline: true };
  /* A browser that will not report the bearer is not a browser that is on 4G.
     "Online" is the one thing that is certainly true there. */
  if (!type) return { type: "unknown", label: "Online", tone: "", slow: false };
  if (type === "4g") return { type, label: "4G", tone: "", slow: false };
  if (type === "3g") return { type, label: "3G", tone: "warn", slow: true };
  if (type === "2g") return { type, label: "2G", tone: "bad", slow: true };
  return { type, label: "Slow", tone: "bad", slow: true };
}

function uiNet(state) {
  UI.net = state;
  const pill = document.getElementById("netPill");
  const text = document.getElementById("netPillText");
  /* Two facts in one glance: what the phone says the link is, and what the room
     is doing with it. Either half can be missing and the pill still reads. */
  const map = {
    CONNECTED: ["HD", ""],
    CONNECTING: ["Connecting", ""],
    RECONNECTING: ["Weak signal", "warn"],
    DISCONNECTED: ["Offline", "bad"],
    DISCONNECTING: ["Leaving", "warn"],
    SUBSCRIBED: ["HD", ""],
    CHANNEL_ERROR: ["Weak signal", "warn"],
    TIMED_OUT: ["Weak signal", "warn"],
    CLOSED: ["Offline", "bad"]
  };
  const hit = map[String(state || "").toUpperCase()] || ["Connecting", ""];
  const conn = uiConnection();
  const tone = hit[1] === "bad" || conn.tone === "bad" ? "bad" : hit[1] === "warn" || conn.tone === "warn" ? "warn" : "";
  const lite = typeof LSN !== "undefined" && LSN.lite;
  /* "4G · HD", or "3G Lite" once the data switch is on — a phone has room for
     the first word only */
  const words = conn.offline ? "Offline" : lite && hit[0] === "HD" ? "3G Lite" : (conn.label ? conn.label + " · " : "") + hit[0];
  if (text) text.textContent = words;
  setText("#netPillShort", conn.offline ? "Offline" : lite ? "3G Lite" : tone && hit[0] !== "HD" ? "Weak" : conn.label || "Online");
  if (pill) {
    pill.classList.toggle("is-warn", tone === "warn");
    pill.classList.toggle("is-bad", tone === "bad");
    pill.dataset.net = conn.type || "unknown";
    pill.title = conn.slow
      ? conn.label + " connection — 3G Lite is " + (lite ? "on (240p)" : "off; turn it on to use about a third of the data")
      : "Connection and room options";
  }
  /* the suggestion, not a decision: on a slow link, say so once and offer it */
  if (conn.slow && typeof lessonSetLite === "function" && typeof LSN !== "undefined" && !LSN.lite && !UI.liteNudged) {
    UI.liteNudged = true;
    if (typeof say === "function") say("This looks like a " + (conn.label || "slow") + " connection — 3G Lite is on the right if the video stutters");
  }
  const line = document.getElementById("roomMoreLine");
  if (line)
    line.textContent =
      (/CONNECTED|SUBSCRIBED/.test(String(state || "").toUpperCase())
        ? "The room is connected"
        : "The room is not fully connected yet") +
      (conn.label ? " on " + conn.label : "") +
      ". Sound goes first: if the picture stutters, your voice still gets through.";
}

/* Watch the phone's own report: a link that drops from 4G to 3G changes the
   pill while the call keeps going, which is exactly when a person wants to
   know why the picture broke up. */
(function uiNetWatch() {
  if (typeof window === "undefined" || !window.addEventListener) return;
  const c = (typeof navigator !== "undefined" && (navigator.connection || navigator.mozConnection)) || null;
  if (c && c.addEventListener)
    c.addEventListener("change", () => {
      if (typeof LSN !== "undefined" && LSN.joined) uiNet(UI.net);
    });
  window.addEventListener("online", () => {
    if (typeof LSN !== "undefined" && LSN.joined) uiNet(UI.net);
  });
  window.addEventListener("offline", () => {
    if (typeof LSN !== "undefined" && LSN.joined) uiNet(UI.net);
  });
})();

/* The pill is on screen before anybody joins, so it is painted from the device
   at boot and not only when the socket reports something. A learner sitting in
   the lobby on 3G should see 3G, not a blank chip. */
(function uiNetBoot() {
  if (typeof document === "undefined") return;
  let painted = false;
  const paint = () => {
    if (painted) return;
    /* the markup ships the word "Connecting"; replacing it here is the point,
       so this must not be guarded on the chip being empty */
    if (!document.getElementById("netPillText")) return;
    painted = true;
    uiNet(typeof UI !== "undefined" ? UI.net : "");
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paint);
  else paint();
})();

/* ---------- tabs ---------- */
function uiPane(which) {
  const panes = { agenda: "paneAgenda", notes: "paneNotes", chat: "paneChat" };
  const tabs = { agenda: "tabAgenda", notes: "tabNotes", chat: "tabChat" };
  /* "people" is who is in the room, and that list sits under the agenda */
  const key = which === "people" ? "agenda" : panes[which] ? which : "chat";
  Object.keys(panes).forEach((k) => {
    const el = document.getElementById(panes[k]);
    if (el) el.classList.toggle("is-on", k === key);
    const btn = document.getElementById(tabs[k]);
    if (btn) {
      btn.classList.toggle("is-on", k === key);
      btn.setAttribute("aria-selected", String(k === key));
    }
  });
  uiUnread(false);
}

/* ---------- the agenda in the room ----------
   Four things to get through, ticked off together. The ticks belong to the
   lesson, so they are kept with it and said to the other side. */
const ROOM_AGENDA = [
  "Review mistakes from last mock",
  "Solve 2 past-paper questions together",
  "Check exam technique & common traps",
  "Set homework target for next week"
];
/* The room shows the same list as the lobby: the tutor's when they set one,
   the subject's list when they have not. ROOM_AGENDA is the last fallback for
   a lesson whose subject has no list at all. */
function roomAgendaItems() {
  const items = agendaNow();
  return items && items.length ? items : ROOM_AGENDA;
}
function uiAgendaKey() {
  return "pf-lesson-agenda-" + ((typeof LSN !== "undefined" && LSN.bookingId) || "0");
}
function uiAgendaSig() {
  return roomAgendaItems().join("\u0001");
}
function uiAgendaDone() {
  const v = readJSON(uiAgendaKey());
  const sig = uiAgendaSig();
  /* the list is kept with the ticks: an edited agenda starts with a clean
     slate rather than carrying yesterday's ticks onto new lines */
  if (Array.isArray(v)) return v;
  if (v && Array.isArray(v.done) && v.sig === sig) return v.done;
  return [];
}
function uiRoomAgenda() {
  const list = document.getElementById("liveAgenda");
  if (!list) return;
  const done = uiAgendaDone();
  const items = roomAgendaItems();
  /* the tutor may still adjust the list from here until the lesson ends */
  const edit = document.getElementById("liveAgendaEdit");
  if (edit) edit.hidden = !(typeof LSN !== "undefined" && LSN.role === "tutor");
  const head = document.getElementById("liveAgendaHead");
  if (head) head.textContent = items.length ? "What to get through" : "No agenda yet";
  list.innerHTML = items
    .map(
      (t, i) =>
        '<li><button type="button" data-agenda="' +
        i +
        '" aria-pressed="' +
        String(done.indexOf(i) >= 0) +
        '"><svg><use href="#ms-check" /></svg><span>' +
        esc(t) +
        "</span></button></li>"
    )
    .join("");
  if (list.dataset.wired === "1") return;
  list.dataset.wired = "1";
  list.addEventListener("click", (ev) => {
    const btn = ev.target.closest && ev.target.closest("[data-agenda]");
    if (!btn) return;
    const i = Number(btn.dataset.agenda);
    const on = btn.getAttribute("aria-pressed") !== "true";
    uiAgendaTick(i, on);
    roomSend({ t: "agenda", i: i, done: on });
  });
}
function uiAgendaTick(i, on) {
  const next = uiAgendaDone().filter((x) => x !== i);
  if (on) next.push(i);
  try {
    localStorage.setItem(uiAgendaKey(), JSON.stringify({ sig: uiAgendaSig(), done: next }));
  } catch (e) {}
  const btn = document.querySelector('#liveAgenda [data-agenda="' + i + '"]');
  if (btn) btn.setAttribute("aria-pressed", String(on));
}

/* ---------- editing the agenda (the tutor, before or during the call) ----------
   One sheet, one line per item: the same text the lobby prints. Saving repaints
   both places, tells the other side on the fast path, and writes the lesson's
   row. */
function agendaOpenEditor() {
  const modal = document.getElementById("agendaModal");
  const box = document.getElementById("agendaText");
  if (!modal || !box) return;
  modal.hidden = false;
  /* start from the list that is already on screen — the tutor's own edits when
     there are any, the subject's starting list otherwise — so saving untouched
     keeps what the learner can already see */
  box.value = agendaNow().join("\n");
  setText("#agendaErr", "");
  const err = document.getElementById("agendaErr");
  if (err) err.hidden = true;
  const first = document.getElementById("agendaSave");
  if (first) first.disabled = false;
  setTimeout(() => {
    try {
      box.focus();
    } catch (e) {}
  }, 30);
}
function agendaCloseEditor() {
  const modal = document.getElementById("agendaModal");
  if (modal) modal.hidden = true;
}
function agendaPickedSaved() {
  const box = document.getElementById("agendaText");
  const items = agendaClean(String((box && box.value) || "").split("\n"));
  if (!items.length) {
    const err = document.getElementById("agendaErr");
    setText("#agendaErr", "Write at least one line — one thing per line.");
    if (err) err.hidden = false;
    return null;
  }
  agendaSet(items);
  agendaCloseEditor();
  /* both places that print it, on whichever screen is showing */
  try {
    uiAgenda((LSN.brief && LSN.brief.subject) || "");
  } catch (e) {}
  try {
    uiRoomAgenda();
  } catch (e) {}
  if (typeof LSN !== "undefined" && LSN.brief) LSN.brief.agenda = LSN.agenda.slice();
  /* the other side first (fast), the row after (the record) */
  if (typeof roomSend === "function") roomSend({ t: "agenda_set", items: LSN.agenda.slice() });
  if (typeof LSN !== "undefined" && typeof apiSaveAgenda === "function") {
    apiSaveAgenda(LSN.bookingId, LSN.agenda).catch(() => {
      if (typeof toast === "function") toast("The agenda is on this call only — it could not be saved.", "warn");
    });
  }
  return items;
}
function agendaApplyRemote(items) {
  if (!agendaSet(items)) return;
  if (typeof LSN !== "undefined" && LSN.brief) LSN.brief.agenda = LSN.agenda.slice();
  try {
    uiAgenda((LSN.brief && LSN.brief.subject) || "");
  } catch (e) {}
  try {
    uiRoomAgenda();
  } catch (e) {}
}

/* ---------- clock ---------- */
function uiClock(ms) {
  setText("#lessonClock", fmtClock(ms));
}

/* ---------- ended ---------- */
function uiEnded(stats) {
  const s = stats || {};
  setText("#endedTitle", s.title || "Lesson ended");
  setText("#endedText", s.text || "The room is closed. Your notes and the board were saved with this lesson.");
  setText("#endedTime", s.time || "—");
  setText("#endedPeople", s.people || "—");
  setText("#endedFee", s.fee || "—");
  screenOn("endedScreen");
}
