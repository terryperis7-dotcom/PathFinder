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
function uiAgenda(subject) {
  const list = document.getElementById("lobbyAgenda");
  if (!list) return;
  list.innerHTML = lessonAgenda(subject)
    .map((t) => `<li>${t.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c])}</li>`)
    .join("");
  list.hidden = false;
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

/* ---------- lobby ---------- */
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
  const room = Number(b.in_room || 0);
  const total = Number(b.people_total || 2);
  setText("#roomCountText", (room || 0) + " of " + total + " in the room");
  setText("#lobbyRoomCount", (room || 0) + " of " + total + " in the room");
  setText("#lobbyRole", isTutor ? "You are the tutor" : "You are the learner");
  if (b.group) setText("#lobbyEyebrow", "Group lesson" + (isTutor ? "" : " with " + (b.tutor_name || "a tutor")));
  const nameInput = document.getElementById("joinName");
  if (nameInput && !nameInput.value) nameInput.value = b.my_name || "";
  setText(
    "#joinNote",
    isTutor
      ? "Joining opens the room for the learner. Ending it closes the room for both of you."
      : "Joining turns your camera and microphone on. You can switch either off at any time."
  );
  setLeaveLabel(isTutor);
  toggle("#clearBoard", isTutor);
  if (!isTutor)
    document.getElementById("clearBoard") && document.getElementById("clearBoard").setAttribute("hidden", "hidden");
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
  setText("#leaveLabelShort", isTutor ? "End" : "Leave");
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
  toggle("#clearBoard", isTutor);
  toggle("#litePill", Boolean(LSN.lite));
}

/* Remote cameras: the first one is the big video, the rest are tiles, and your
   own camera is a small tile so you can see what everyone else sees. */
function uiVideo(list) {
  const remotes = Array.isArray(list) ? list : [];
  const mainBox = document.getElementById("mainVideo");
  const tileBox = document.getElementById("tileBox");
  if (!mainBox || !tileBox) return;

  const main = remotes[0] || null;
  if (main && main.user && main.user.videoTrack) {
    try {
      main.user.videoTrack.play(mainBox);
    } catch (e) {}
    setText("#mainVideoName", mediaRemoteName(main.uid) || "In the room");
    mainBox.style.visibility = "visible";
  } else {
    /* nobody else has a camera on: show your own, so the space is not blank */
    if (Media.cam && LSN.camOn) {
      try {
        Media.cam.play(mainBox);
      } catch (e) {}
      setText("#mainVideoName", ((LSN.brief && LSN.brief.my_name) || "You") + " (you)");
      mainBox.style.visibility = "visible";
    } else {
      mainBox.style.visibility = "hidden";
      setText("#mainVideoName", "Camera off");
    }
  }

  /* Nobody else has joined yet *and* your own camera is off: then the stage
     would be an empty card, and the waiting card is the honest thing to put in
     it. With your camera on you are looking at yourself, and that is enough. */
  const waiting = document.getElementById("waiting");
  if (waiting) {
    const alone = remotes.length === 0;
    const dark = !(typeof LSN !== "undefined" && LSN.camOn && Media.cam);
    waiting.hidden = !(alone && dark && typeof LSN !== "undefined" && LSN.joined);
  }

  const wanted = [];
  remotes.slice(1).forEach((r) => wanted.push({ key: "u" + r.uid, user: r.user, name: mediaRemoteName(r.uid) }));
  /* nobody else on screen: the big video is you, and a second view of you would
     be noise. Somebody else on screen: you get the small corner view. */
  if (remotes.length) {
    wanted.push({ key: "self", user: null, name: (LSN.brief && LSN.brief.my_name) || "You", self: true });
  }

  const keep = {};
  wanted.forEach((item) => {
    let el = UI.tiles[item.key];
    if (!el) {
      el = document.createElement("div");
      el.className = "lsn-tile";
      const video = document.createElement("video");
      video.autoplay = true;
      video.playsInline = true;
      video.muted = Boolean(item.self);
      const label = document.createElement("span");
      label.className = "lsn-video-name";
      el.appendChild(video);
      el.appendChild(label);
    }
    el.querySelector("video").muted = Boolean(item.self);
    setText(el.querySelector(".lsn-video-name"), item.name || "");
    keep[item.key] = el;
    if (item.self) {
      if (Media.cam && LSN.camOn) {
        try {
          Media.cam.play(el.querySelector("video"));
        } catch (e) {}
        el.style.display = "";
      } else {
        el.style.display = "none";
      }
    } else if (item.user && item.user.videoTrack) {
      try {
        item.user.videoTrack.play(el.querySelector("video"));
      } catch (e) {}
      el.style.display = "";
    }
    el.dataset.key = item.key;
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
function uiChatAdd(message) {
  if (!message || !message.id) return false;
  if (UI.chatRendered.has(String(message.id))) return false;
  UI.chatRendered.add(String(message.id));
  const list = document.getElementById("chatList");
  if (!list) return true;
  const mine = String(message.from_id) === String((LSN.brief && LSN.brief.my_id) || "");
  const row = document.createElement("div");
  row.className = "lsn-msg" + (mine ? " is-mine" : "");
  row.dataset.id = String(message.id);
  row.innerHTML =
    '<div class="lsn-avatar">' +
    esc(initials(message.name)) +
    '</div><div class="lsn-msg-main"><b>' +
    esc(message.name || "Someone") +
    "</b><p>" +
    esc(message.body || "") +
    "</p></div>";
  list.appendChild(row);
  const pane = document.getElementById("paneChat");
  if (pane) pane.scrollTop = pane.scrollHeight;
  return true;
}

function uiChatLoad(messages) {
  const list = document.getElementById("chatList");
  if (list) list.innerHTML = "";
  UI.chatRendered = new Set();
  (Array.isArray(messages) ? messages : []).forEach((m) => uiChatAdd(m));
  if (!(messages || []).length && list) {
    list.innerHTML = '<p class="lsn-sub" style="padding: 6px 2px">No messages yet. Say hello.</p>';
  }
  const pane = document.getElementById("paneChat");
  if (pane) pane.scrollTop = pane.scrollHeight;
}

/* ---------- people ---------- */
function uiPeople(people) {
  const list = document.getElementById("peopleList");
  const rows = Array.isArray(people) ? people : [];
  LSN.people = rows;
  const seats = Number((LSN.brief && (LSN.brief.people_total || LSN.brief.seats_total)) || 2) || 2;
  setText("#roomCountText", rows.length + " of " + Math.max(seats, rows.length) + " in the room");
  /* the header pill says the same thing in fewer words */
  setText("#peoplePillText", rows.length + " of " + Math.max(seats, rows.length));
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
      return (
        '<li><span class="lsn-avatar">' +
        esc(initials(p.name)) +
        "</span><span>" +
        esc(p.name || "Someone") +
        (isMe ? " (you)" : "") +
        '</span><span class="who">' +
        esc(role + hand) +
        "</span></li>"
      );
    })
    .join("");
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
    if (icon) icon.setAttribute("href", on ? "#li-mic" : "#li-mic-off");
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
    if (icon) icon.setAttribute("href", on ? "#li-cam" : "#li-cam-off");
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
  }
  toggle("#handNote", Boolean(on));
}

function uiNet(state) {
  UI.net = state;
  const pill = document.getElementById("netPill");
  const text = document.getElementById("netPillText");
  /* A person on a Kenyan mobile connection thinks in bearer and quality, not in
     socket states: "4G · Clear" says both in one glance, and "Weak signal" is
     the same sentence as "Reconnecting" without the jargon. */
  const map = {
    CONNECTED: ["4G · Clear", ""],
    CONNECTING: ["Connecting", ""],
    RECONNECTING: ["Weak signal", "warn"],
    DISCONNECTED: ["Offline", "bad"],
    DISCONNECTING: ["Leaving", "warn"],
    SUBSCRIBED: ["4G · Clear", ""],
    CHANNEL_ERROR: ["Weak signal", "warn"],
    TIMED_OUT: ["Weak signal", "warn"],
    CLOSED: ["Offline", "bad"]
  };
  const hit = map[String(state || "").toUpperCase()] || ["Connecting", ""];
  if (text) text.textContent = hit[0];
  if (pill) {
    pill.classList.toggle("is-warn", hit[1] === "warn");
    pill.classList.toggle("is-bad", hit[1] === "bad");
    pill.title = hit[1] === "bad" ? "The room lost its connection — tap for detail" : "Connection detail";
  }
  /* the same words, small, on the video itself */
  const q = document.getElementById("ovQuality");
  if (q) {
    q.dataset.q = hit[1] || "ok";
    const label = q.querySelector("i");
    q.textContent = "";
    if (label) q.appendChild(label);
    q.appendChild(document.createTextNode(" " + hit[0]));
  }
}

/* ---------- tabs ---------- */
function uiPane(which) {
  const panes = { chat: "paneChat", notes: "paneNotes", people: "panePeople" };
  Object.keys(panes).forEach((key) => {
    const el = document.getElementById(panes[key]);
    if (el) el.classList.toggle("is-on", key === which);
  });
  const compose = document.getElementById("chatCompose");
  if (compose) compose.style.display = which === "chat" ? "" : "none";
  [
    ["#tabChat", "chat"],
    ["#tabNotes", "notes"],
    ["#tabPeople", "people"]
  ].forEach(([sel, key]) => {
    const btn = document.querySelector(sel);
    if (!btn) return;
    btn.classList.toggle("is-on", key === which);
    btn.setAttribute("aria-selected", String(key === which));
  });
}

function uiMobileView(which) {
  const live = document.getElementById("liveScreen");
  if (!live) return;
  ["board", "chat", "notes"].forEach((key) => live.classList.toggle("is-" + key, key === which));
  [
    ["#mTabBoard", "board"],
    ["#mTabChat", "chat"],
    ["#mTabNotes", "notes"]
  ].forEach(([sel, key]) => {
    const btn = document.querySelector(sel);
    if (btn) btn.classList.toggle("is-on", key === which);
  });
  if (which === "chat") uiPane("chat");
  if (which === "notes") uiPane("notes");
  if (which === "board") setTimeout(boardResize, 30);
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
