/* ============================================================
   Chat — one conversation code, two surfaces.

   The messages page mounts this in its right-hand pane, so the conversation
   is a page and not a pop-up. Every other screen that offers a quick reply
   (a session card, the tutor workspace, the class room) mounts the same code
   in a modal — same stream, same composer, same stored messages.

   Attachments are limited to what this pilot can honestly do:
     • documents keep the real name, type and size, and reopen in the tab that
       picked them; nothing is uploaded to a server that is not switched on;
     • a link that arrives in a thread is shown as a card, and only a plain
       web address becomes clickable.

   Every message, document caption and link still passes safety.js before it
   is stored, and a blocked attempt is logged rather than silently dropped.
   ============================================================ */

/* ---------- what can be attached ---------- */
const PF_DOC_MAX = 10 * 1024 * 1024;
const PF_DOC_KINDS = {
  pdf: "PDF",
  doc: "Word",
  docx: "Word",
  ppt: "Slides",
  pptx: "Slides",
  xls: "Sheet",
  xlsx: "Sheet",
  txt: "Text",
  png: "Image",
  jpg: "Image",
  jpeg: "Image",
  zip: "Zip"
};
const PF_DOC_ACCEPT = Object.keys(PF_DOC_KINDS)
  .map((k) => "." + k)
  .join(",");
/* object URLs live for this tab only — a reload leaves the card, not the file */
const PF_BLOB = {};
let PF_CHAT = null;
let PF_MSG_SEQ = 0;

function pfDocKind(name) {
  const ext = String(name || "")
    .split(".")
    .pop()
    .toLowerCase();
  return PF_DOC_KINDS[ext] || "";
}
function pfDocSize(bytes) {
  const b = Number(bytes) || 0;
  if (!b) return "";
  if (b < 1024) return b + " B";
  if (b < 1024 * 1024) return Math.round(b / 1024) + " KB";
  return (b / (1024 * 1024)).toFixed(1) + " MB";
}
function pfDocCheck(name, bytes) {
  const kind = pfDocKind(name);
  if (!kind)
    return {
      ok: false,
      why: "That file type is not allowed — send a PDF, Word, Slides, Sheet, text file, image or zip"
    };
  if (Number(bytes) > PF_DOC_MAX) return { ok: false, why: "Keep attachments under 10 MB" };
  return { ok: true, kind };
}
/* ---------- the open conversation ---------- */
function pfMyName() {
  return (typeof SESSION !== "undefined" && SESSION && SESSION.name) || (S.profile && S.profile.name) || "Guest";
}
function pfRestrictedNow() {
  return typeof isRestricted === "function" ? isRestricted(pfMyName()) : null;
}
function pfChatMsgs() {
  if (!PF_CHAT) return [];
  if (PF_CHAT.kind === "team") {
    const th = (S.threads || []).find((x) => x.id === PF_CHAT.threadId);
    return th ? th.msgs || [] : [];
  }
  S.msgs = S.msgs || {};
  if (!S.msgs[PF_CHAT.bid]) S.msgs[PF_CHAT.bid] = [];
  /* a conversation is a person: read every session's rows with them, oldest
     first. Only the write target is the booking in hand. */
  const ids = PF_CHAT.bids && PF_CHAT.bids.length ? PF_CHAT.bids : [PF_CHAT.bid];
  if (ids.length === 1) return S.msgs[PF_CHAT.bid];
  const all = [];
  ids.forEach((id) => (S.msgs[id] || []).forEach((m) => all.push(m)));
  return all.sort((a, b) => (a.ts || 0) - (b.ts || 0));
}
function pfChatMine(m) {
  if (!PF_CHAT || !m) return false;
  if (PF_CHAT.kind === "team") return msgSide(m, "person") === "me";
  return PF_CHAT.side === "tutor" ? m.from === "tutor" : m.from === "me" || m.from === "learner";
}
function pfChatCanSend() {
  const r = pfRestrictedNow();
  if (!r) return true;
  toast("Your account is restricted while a report is reviewed — you can read but not send", "i-shield", true);
  return false;
}

/* ---------- rendering ---------- */
function pfChatDocHTML(m) {
  const d = m.doc || {};
  const url = PF_BLOB[m.id];
  const meta = [d.kind || "File", d.size].filter(Boolean).join(" · ");
  const inner = `<span class="mf-ic">${ic("i-file", "sm")}</span>
    <span class="mf-t"><b>${esc(d.name || "Document")}</b><span>${esc(meta)}</span></span>`;
  return url
    ? `<a class="msg-file" href="${esc(url)}" download="${esc(d.name || "document")}">${inner}<span class="mf-a">${ic("i-download", "sm")}</span></a>`
    : `<div class="msg-file" data-no-file="${esc(d.name || "")}" role="note">${inner}<span class="mf-a">Sent</span></div>`;
}
function pfChatLinkHTML(m) {
  const l = m.link || {};
  const label = esc(l.label || l.host || l.url || "Link");
  const inner = `<span class="ml-ic">${ic("i-link", "sm")}</span>
    <span class="ml-t"><b>${label}</b><span>${esc(l.host || l.url || "")}</span></span>`;
  if (l.internal)
    return `<button class="msg-link" type="button" data-open-link="${esc(l.url || "")}">${inner}<span class="ml-a">${ic("i-arr", "sm")}</span></button>`;
  const web = /^https?:\/\//i.test(l.url || "");
  /* anything that is not a plain web address is shown, never linked */
  if (!web) return `<span class="msg-link">${inner}<span class="ml-a">Sent</span></span>`;
  return `<a class="msg-link" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${inner}<span class="ml-a">${ic("i-ext", "sm")}</span></a>`;
}
/* The bubble carries the hour only: the day divider above it says which day, so
   repeating the date under every bubble would say it eleven times. */
function pfChatWhen(ts) {
  return new Date(ts || Date.now()).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}
function pfChatMsgHTML(m) {
  if (!m) return "";
  if (m.from === "sys") return `<div class="msg sys">${ic("i-shield", "sm")} ${esc(m.text || "")}</div>`;
  const mine = pfChatMine(m);
  const who = mine ? "You" : PF_CHAT.kind === "team" ? "PathFinder team" : PF_CHAT.otherName;
  const time = pfChatWhen(m.ts);
  const body = [
    m.doc ? pfChatDocHTML(m) : "",
    m.link ? pfChatLinkHTML(m) : "",
    m.text ? `<span class="msg-text">${esc(m.text)}</span>` : ""
  ]
    .filter(Boolean)
    .join("");
  const att = m.doc || m.link ? " has-att" : "";
  /* a message that never reached the server says so, under the text, in the
     place a person looks — not in a toast that has already gone */
  const miss = m.failed
    ? `<small class="msg-unsent">${ic("i-info", "sm")} Not sent — this device only. It goes through when the session reaches the server.</small>`
    : "";
  /* Ask 10: the sender's face, when the row or thread carries one.
     Only on their side — your own face beside your own words is decoration. */
  const avUrl = !mine && PF_CHAT && PF_CHAT.kind !== "team" ? m.avatar || PF_CHAT.otherAvatar || "" : "";
  const face = avUrl ? `<span class="msg-face" aria-hidden="true">${pfFaceHTML(who, avUrl, 28)}</span>` : "";
  return `<div class="msg ${mine ? "me" : "tutor"}${att}${m.failed ? " is-unsent" : ""}${face ? " has-face" : ""}">${face}<div class="msg-in">${body}${miss}<small>${esc(who)} · ${time}</small></div></div>`;
}
function pfChatPreview(m) {
  if (!m) return "No messages yet";
  if (m.doc) return (m.text ? m.text + " · " : "") + "Document · " + (m.doc.name || "file");
  if (m.link) return (m.text ? m.text + " · " : "") + "Link · " + (m.link.host || m.link.label || m.link.url || "");
  return m.text || "";
}
/* A day divider, so a thread that reaches back a month reads as a diary rather
   than one long afternoon. */
function pfChatDayLabel(ts) {
  const d = new Date(ts || Date.now());
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Today";
  const yest = new Date(now.getTime() - 864e5);
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  const day = d.getDate() + " " + d.toLocaleDateString([], { month: "short" });
  return d.getFullYear() === now.getFullYear() ? day : day + " " + d.getFullYear();
}
function pfChatStreamHTML() {
  const msgs = pfChatMsgs();
  if (!msgs.length)
    return `<p class="ms-hint">${ic("i-chat", "sm")} No messages yet — say hello, or send the first document.</p>`;
  let out = "";
  let day = "";
  let prevSys = "";
  msgs.forEach((m) => {
    /* When merging multiple sessions with the same person, collapse consecutive
       identical status pills ("Session completed." × 5) so they don't flood the stream. */
    if (m && m.from === "sys") {
      const stxt = String(m.text || "").trim();
      if (stxt && stxt === prevSys) return;
      prevSys = stxt;
    } else {
      prevSys = "";
    }
    const d = new Date((m && m.ts) || Date.now()).toDateString();
    if (d !== day) {
      day = d;
      out += `<div class="ms-day"><span>${esc(pfChatDayLabel(m && m.ts))}</span></div>`;
    }
    out += pfChatMsgHTML(m);
  });
  return out;
}
function pfChatPaint() {
  const box = $("#chatMsgs");
  if (!box) return;
  box.innerHTML = pfChatStreamHTML();
  box.scrollTop = box.scrollHeight;
  /* one frame later the columns have their real height — stay at the newest */
  if (typeof requestAnimationFrame === "function")
    requestAnimationFrame(() => {
      const b = $("#chatMsgs");
      if (b) b.scrollTop = b.scrollHeight;
    });
}

/* ---------- the composer ---------- */
function pfChatQuickHTML() {
  const list =
    PF_CHAT.kind === "team"
      ? ["Thank you", "Please explain", "I need help with this"]
      : PF_CHAT.side === "tutor"
        ? [
            "Hi! Received your request — checking my schedule.",
            "Please attempt questions 1–5 before we meet.",
            "I have attached the work for Saturday."
          ]
        : [
            "Hello! Looking forward to the session.",
            "Can we focus on past papers?",
            "What should I revise before we meet?"
          ];
  return list
    .map((q) => `<button type="button" data-q="${esc(q)}">${esc(q.length > 34 ? q.slice(0, 31) + "…" : q)}</button>`)
    .join("");
}
/* One tool on the composer: the paperclip. Anything else lives in the thread. */
function pfChatComposerHTML() {
  return `<div class="chat-compose">
      <div class="compose-tools">
        <button class="cmp-btn" id="chatAttach" type="button" aria-label="Attach a document" title="Attach a document">${ic("i-clip", "sm")}</button>
        <input type="file" id="chatFile" accept="${PF_DOC_ACCEPT}" hidden>
      </div>
      <textarea class="input" id="chatText" rows="1" maxlength="600" placeholder="Write a message…" aria-label="Message"></textarea>
      <button class="send-btn" id="chatSend" type="button" aria-label="Send message">${ic("i-send")}</button>
    </div>`;
}
function pfChatPanelHTML() {
  const restricted = pfRestrictedNow();
  return `<div class="ms-safety">${ic("i-shield", "sm")} Filtered before sending: no phone numbers, chat-app links or abuse — every attempt is logged.</div>
    <div class="chat-msgs ms-stream" id="chatMsgs" role="log" aria-label="Conversation"></div>
    ${
      restricted
        ? `<div class="ms-readonly">${typeof restrictedNotice === "function" ? restrictedNotice() : ""}</div>`
        : `${
            /* Starters are for an empty conversation. Once somebody has written,
               they are just clutter above the box — and they push the newest
               bubble out of view. */
            pfChatMsgs().length ? "" : `<div class="quick-chips" id="chatQuick">${pfChatQuickHTML()}</div>`
          }${pfChatComposerHTML()}`
    }`;
}

/* ---------- sending ---------- */
function pfChatLog(text, reasons) {
  S.safetyLog = S.safetyLog || [];
  S.safetyLog.push({
    ts: Date.now(),
    by: pfMyName(),
    tutor: PF_CHAT ? PF_CHAT.otherName : "",
    text: String(text || "").slice(0, 80),
    reasons
  });
}
function pfChatBlocked(text, reasons) {
  pfChatLog(text, reasons);
  if (PF_CHAT && PF_CHAT.kind === "booking") {
    const msgs = pfChatMsgs();
    msgs.push({
      from: "sys",
      text: `Message not sent — it contained: ${reasons.join(", ")}. Contact outside PathFinder is not allowed.`,
      ts: Date.now()
    });
    if (typeof addNote === "function")
      addNote({
        to: "student",
        kind: "safety",
        from: "Safeguarding",
        title: "A message was blocked",
        body: "It contained " + reasons.join(", ") + ". Nothing was sent and the attempt is logged.",
        link: "tutors"
      });
  }
  save();
  pfChatPaint();
  toast("Blocked: " + reasons.join(", ") + " — keep it on PathFinder", "i-shield", true);
  return false;
}
function pfChatPush(extra) {
  const msgs = pfChatMsgs();
  const entry = Object.assign(
    { id: "pm" + Date.now() + "-" + ++PF_MSG_SEQ, ts: Date.now(), read: true, text: "" },
    extra
  );
  if (PF_CHAT.kind === "team") entry.from = "person";
  else entry.from = PF_CHAT.side === "tutor" ? "tutor" : "me";
  msgs.push(entry);
  save();
  /* the conversation is no longer empty, so the starters go */
  const quick = $("#chatQuick");
  if (quick) quick.remove();
  pfChatPaint();
  return entry;
}
/* A message the server would not take. The local copy is the last one with that
   text on that booking, and it is marked — not deleted, because the person may
   want to copy it and try again. */
function pfChatMarkFailed(row, why) {
  const bid = row && row.booking_id;
  const body = row && row.body;
  if (!bid || !body) return;
  const list = (S.msgs && S.msgs[bid]) || [];
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i] && list[i].text === body && pfChatMine(list[i])) {
      list[i].failed = true;
      list[i].why = why || "";
      break;
    }
  }
  save();
  pfChatPaint();
  toast("That message was not delivered — " + (why || "the server refused it"), "i-info", true);
}

/* Keep the open thread fresh. One timer, restarted rather than duplicated, and
   silent: a reload that finds nothing new must not repaint, scroll or toast. */
let PF_CHAT_TIMER = null;
function pfChatStopWatch() {
  if (PF_CHAT_TIMER) {
    clearInterval(PF_CHAT_TIMER);
    PF_CHAT_TIMER = null;
  }
}
function pfChatWatch() {
  pfChatStopWatch();
  if (!PF_CHAT || PF_CHAT.kind !== "booking") return;
  if (typeof sb === "undefined" || !sb.live || !sb.live()) return;
  const bid = PF_CHAT.bid;
  PF_CHAT_TIMER = setInterval(() => {
    if (!PF_CHAT || PF_CHAT.bid !== bid) return pfChatStopWatch();
    if (typeof document !== "undefined" && document.hidden) return;
    if (typeof pfChatReload === "function") pfChatReload().catch(() => {});
    if (typeof flushSync === "function") flushSync();
  }, 8000);
}
if (typeof window !== "undefined") {
  window.addEventListener("focus", () => {
    if (typeof pfChatReload === "function" && PF_CHAT && PF_CHAT.kind === "booking") pfChatReload().catch(() => {});
  });
}

/* The other half of the chat: the messages the other person actually sent.
   Until v37 the thread only ever held what this device typed, so a real learner
   and a real tutor could not have a conversation at all. session_messages
   carries the body and the sender's side, filtered to the two participants. */
async function pfChatReload() {
  if (!PF_CHAT || PF_CHAT.kind !== "booking") return false;
  if (typeof sb === "undefined" || !sb.live() || !SESSION || SESSION.demo) return false;
  if (typeof sessionMessagesLoad !== "function") return false;
  const ids = PF_CHAT.bids && PF_CHAT.bids.length ? PF_CHAT.bids : [PF_CHAT.bid];
  let changed = false;
  for (const bid of ids) {
    const bk = (S.bookings || []).find((x) => String(x.id) === String(bid));
    if (bk && bk.localPending && !bk.serverId) continue;
    const dbId = (bk && (bk.serverId || bk.id)) || bid;
    let rows = [];
    try {
      rows = await sessionMessagesLoad(dbId);
    } catch (e) {
      continue;
    }
    if (!rows.length) continue;
    S.msgs = S.msgs || {};
    const list = (S.msgs[bid] = S.msgs[bid] || []);
    rows.forEach((r) => {
      if (list.some((m) => m.sid === r.id)) return;
      const from = r.from_learner ? "me" : "tutor";
      const ts = Date.parse(r.created_at) || Date.now();
      const twin = list.find((m) => !m.sid && m.text === r.body && Math.abs((m.ts || 0) - ts) < 12e4);
      if (twin) {
        /* the row this device already drew is the same row the server kept */
        twin.sid = r.id;
        return;
      }
      if (!pfChatMine({ from }) && r.sender_avatar && PF_CHAT && !PF_CHAT.otherAvatar) {
        PF_CHAT.otherAvatar = r.sender_avatar;
      }
      list.push({ sid: r.id, from, text: r.body, ts, read: true, avatar: r.sender_avatar || "" });
      changed = true;
    });
    list.sort((a, b) => (a.ts || 0) - (b.ts || 0));
  }
  if (changed) {
    save();
    if (typeof pfChatRefreshHead === "function") pfChatRefreshHead();
    if (typeof pfChatPaint === "function") pfChatPaint();
    if (typeof msRefreshRows === "function") msRefreshRows();
    if (typeof renderShell === "function") renderShell();
  }
  return changed;
}

function pfChatAutoReply() {
  if (!PF_CHAT || PF_CHAT.kind !== "booking") return;
  /* A real deployment never answers on somebody's behalf. The canned reply is
     demonstration behaviour and stays behind the demo account. */
  if (typeof pfLiveDeploy === "function" && pfLiveDeploy() && !(SESSION && SESSION.demo)) return;
  const bid = PF_CHAT.bid;
  setTimeout(() => {
    if (!PF_CHAT || PF_CHAT.bid !== bid) return;
    const r =
      PF_CHAT.side === "tutor"
        ? ["Got it — noted.", "Asante! See you then."]
        : ["Okay, thank you!", "Noted — I'll do that.", "Great, see you then."];
    S.msgs[bid] = S.msgs[bid] || [];
    S.msgs[bid].push({
      from: PF_CHAT.side === "tutor" ? "me" : "tutor",
      text: r[Math.floor(Math.random() * r.length)],
      ts: Date.now()
    });
    save();
    pfChatPaint();
    if (typeof msRefreshRows === "function") msRefreshRows();
  }, 1600);
}
function chatSendText(raw) {
  const text = String(raw || "").trim();
  if (!text) return false;
  if (!pfChatCanSend()) return false;
  const bad = typeof safetyCheck === "function" ? safetyCheck(text) : [];
  if (bad.length) return pfChatBlocked(text, bad);
  const entry = pfChatPush({ text });
  if (typeof msRefreshRows === "function") msRefreshRows();
  /* the browser filter above is a courtesy; the server runs its own and decides
     whether the row is blocked. Queued when offline, sent at once when not.
     `push` needs the row's *database* id: a booking made on this device has a
     local string/timestamp id until it syncs, and sending a local timestamp to
     send_message would be rejected as "not yours". */
  if (PF_CHAT.kind === "booking" && typeof push === "function") {
    const row = (S.bookings || []).find((x) => String(x.id) === String(PF_CHAT.bid));
    if (row && row.localPending && !row.serverId && typeof bookingPush === "function") {
      if (!Array.isArray(row._pendingMsgs)) {
        Object.defineProperty(row, "_pendingMsgs", { value: [], writable: true, configurable: true });
      }
      row._pendingMsgs.push(text);
      bookingPush(row).then((ok) => {
        if (!ok && entry) {
          entry.failed = true;
          save();
          pfChatPaint();
        }
      });
    } else {
      const serverId = (row && (row.serverId || row.id)) || PF_CHAT.bid;
      const queued = push("message", { text }, serverId);
      if (queued) {
        /* and send it now, not at the next page load: the queue used to wait for
           a flush that only happened on DOMContentLoaded */
        if (typeof flushSync === "function") flushSync();
        if (typeof pfEvent === "function") pfEvent("message_queued");
      } else if (entry && typeof sb !== "undefined" && sb.live && sb.live() && !(SESSION && SESSION.demo)) {
        /* it is on the screen and on this device, and that is all it is */
        entry.failed = true;
        save();
        pfChatPaint();
        toast("Sent on this device only — the session has not reached the server yet", "i-info", true);
      }
    }
  }
  if (typeof pfEvent === "function" && PF_CHAT.kind === "booking") pfEvent("message_sent");
  if (PF_CHAT.kind === "team" && typeof addNote === "function")
    addNote({
      to: "admin",
      kind: "message",
      from: PF_CHAT.side === "tutor" ? "Tutor" : "Learner",
      title: "New reply from " + pfMyName(),
      body: text.slice(0, 90),
      link: "admin-messages"
    });
  pfChatAutoReply();
  return true;
}
/* Documents: checked by type and size, stored with the caption, reopened while
   this tab is open. */
function chatSendDoc(info) {
  const o = info || {};
  const bytes = typeof o.size === "number" ? o.size : Number(String(o.size || "").replace(/[^\d]/g, "")) || 0;
  const check = pfDocCheck(o.name, bytes);
  if (!check.ok) {
    toast(check.why, "i-file", true);
    return false;
  }
  if (!pfChatCanSend()) return false;
  const entry = pfChatPush({
    doc: { name: String(o.name || "document").slice(0, 120), kind: check.kind, size: pfDocSize(bytes) },
    text: String(o.caption || "")
      .trim()
      .slice(0, 200)
  });
  if (o.file && typeof URL !== "undefined" && URL.createObjectURL) {
    try {
      PF_BLOB[entry.id] = URL.createObjectURL(o.file);
    } catch (e) {
      /* no object URLs (very old browser) — the card still carries the name */
    }
  }
  return true;
}
/* ---------- wiring ---------- */
function pfChatWire() {
  const text = $("#chatText");
  const send = $("#chatSend");
  const fire = () => {
    if (text && chatSendText(text.value)) {
      text.value = "";
      text.rows = 1;
    }
  };
  if (send) send.addEventListener("click", fire);
  if (text) {
    text.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        fire();
      }
    });
    text.addEventListener("input", () => {
      text.rows = Math.min(4, Math.max(1, Math.ceil(text.value.length / 34)));
    });
  }
  $$("#chatQuick [data-q]").forEach((q) =>
    q.addEventListener("click", () => {
      chatSendText(q.dataset.q);
    })
  );
  const attach = $("#chatAttach");
  const file = $("#chatFile");
  if (attach && file) {
    attach.addEventListener("click", () => file.click());
    file.addEventListener("change", () => {
      const f = file.files && file.files[0];
      if (f) chatSendDoc({ name: f.name, size: f.size, file: f });
      file.value = "";
    });
  }
  /* the stream is repainted constantly, so its cards are handled by delegation */
  const box = $("#chatMsgs");
  if (box)
    box.addEventListener("click", (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      const noFile = t.closest("[data-no-file]");
      if (noFile) {
        toast("That document was sent from another device — ask them to send it again", "i-file");
        return;
      }
      const openLink = t.closest("[data-open-link]");
      if (openLink) {
        const u = openLink.getAttribute("data-open-link");
        if (u) location.href = u;
      }
    });
}

/* ---------- the two surfaces ----------
   host = a selector → paint into that pane (the messages page).
   host = true       → a quick dialog (the class room keeps the lesson on screen).
   host = undefined  → go to the messages page for this thread. */
function pfChatPageUrl(params) {
  const view = typeof meRole === "function" && meRole() === "tutor" ? "tutor-messages" : "messages";
  return typeof urlFor === "function" ? urlFor(view, params) : "../student/messages.html";
}
/* The strip across the top of a conversation: who you are talking to, what the
   session is, and the single door that does something about it. The verbs are
   the call's — join it, return to it, or settle the fee it produced. */
function pfChatHeadHTML(o) {
  const o2 = o || {};
  const act = o2.call
    ? `<a class="btn btn-lime btn-sm ms-room" href="${esc(o2.call)}">${ic("i-video", "sm")} <span>${esc(o2.callLabel || "Join the call")}</span></a>`
    : "";
  return `<div class="ms-head">
      ${o2.host ? `<button class="ms-back" id="msBack" type="button" aria-label="Back to messages">${ic("i-back", "sm")}</button>` : ""}
      <span class="ms-av">${o2.avatar || esc(initials(o2.name || "?"))}</span>
      <div class="ms-who"><b>${esc(o2.name || "Conversation")}</b>
        <span>${esc(o2.sub || "")}${
          o2.status
            ? ` <span class="status-pill ${pfIs(o2, "Confirmed") ? "conf" : pfIsClosed(o2) ? "dec" : "req"}">${esc(
                pfPhaseWord(pfPhase(o2))
              )}</span>`
            : ""
        }</span>
      </div>
      <div class="ms-head-acts">
        ${act}
        ${o2.report ? `<button class="btn btn-ghost btn-sm" data-chat-report type="button" title="${esc(o2.report)}" aria-label="${esc(o2.report)}">${ic("i-flag", "sm")}</button>` : ""}
        ${o2.host ? "" : `<button class="modal-x" data-close type="button" aria-label="Close">${ic("i-x")}</button>`}
      </div>
    </div>`;
}

/* Older sessions with the same person, folded into one line. A conversation
   should not fill up with the paperwork of last month's lesson, but nothing is
   deleted either: open the line and the history is there. */
function pfChatHistoryHTML(bookings, current, side) {
  const past = (bookings || []).filter((b) => !current || String(b.id) !== String(current.id));
  if (!past.length) return "";
  const row = (b) =>
    `<li><span class="hist-when">${esc(
      new Date(b.endedAt || b.startedAt || b.ts || Date.now()).toLocaleDateString("en-KE", {
        day: "numeric",
        month: "short"
      })
    )}</span>
      <span class="hist-what">${esc(b.subject || "Session")}${
        b.endedAt
          ? ` · ${esc(String(Math.max(1, Math.round(((b.endedAt || 0) - (b.startedAt || b.endedAt || 0)) / 60000))))} min`
          : ""
      }</span>
      <span class="chip ${pfIsPaid(b) ? "green" : pfIsClosed(b) ? "red" : "lav"}">${esc(
        pfIsPaid(b) ? "Settled" : pfIsClosed(b) ? pfPhaseWord(pfPhase(b)) : pfPhaseWord(pfPhase(b))
      )}</span></li>`;
  return `<details class="ms-history">
      <summary>${ic("i-clock", "sm")} ${past.length} earlier session${past.length === 1 ? "" : "s"} with this ${
        side === "tutor" ? "learner" : "tutor"
      }</summary>
      <ul>${past.slice().reverse().map(row).join("")}</ul>
      <a class="ms-history-all" href="${typeof urlFor === "function" ? urlFor("sessions") : "../student/sessions.html"}">See every session</a>
    </details>`;
}

function pfChatRefreshHead() {
  if (!PF_CHAT || PF_CHAT.kind !== "booking") return;
  const b = (S.bookings || []).find((x) => String(x.id) === String(PF_CHAT.bid));
  if (!b) return;
  if (PF_CHAT.side === "tutor") {
    const lp = typeof pfLearnerPhotoOf === "function" ? pfLearnerPhotoOf(b.learner, b) : b.learnerAvatar || "";
    if (lp) PF_CHAT.otherAvatar = lp;
    const avEl = $(".ms-head .ms-av");
    if (avEl && lp && typeof pfFaceHTML === "function") avEl.innerHTML = pfFaceHTML(b.learner || "L", lp, 40);
  } else {
    const found =
      (typeof findTutor === "function" ? findTutor(b.tutorId) : null) ||
      (PF_TUTORS || []).find((x) => String(x.id) === String(b.tutorId));
    const t = found
      ? b.tutorAvatar && !found.avatarUrl
        ? Object.assign({}, found, { avatarUrl: b.tutorAvatar })
        : found
      : { id: b.tutorId, name: b.tutorName || PF_CHAT.otherName || "Tutor", avatarUrl: b.tutorAvatar || "" };
    const tp = typeof tutorPhoto === "function" ? tutorPhoto(t) : t.avatarUrl || "";
    if (tp) PF_CHAT.otherAvatar = tp;
    const avEl = $(".ms-head .ms-av");
    if (avEl && typeof tutorAvatar === "function") avEl.innerHTML = tutorAvatar(t, 40);
  }
}

function openChat(bid, side, host) {
  const b = (S.bookings || []).find((x) => String(x.id) === String(bid));
  /* a real tutor is not in the sample list: the directory is the only source of
     tutor records, and the board carries the name, so a live thread opens even
     before the directory has loaded */
  const foundTut =
    b &&
    ((typeof findTutor === "function" ? findTutor(b.tutorId) : null) ||
      (PF_TUTORS || []).find((x) => String(x.id) === String(b.tutorId)));
  const t = b
    ? foundTut
      ? b.tutorAvatar && !foundTut.avatarUrl
        ? Object.assign({}, foundTut, { avatarUrl: b.tutorAvatar })
        : foundTut
      : b.tutorName
        ? { id: b.tutorId, name: b.tutorName, subjects: [b.subject], avatarUrl: b.tutorAvatar || "" }
        : null
    : null;
  if (!b || !t) return;
  const tutorSide = side === "tutor";
  /* every session with this one person, so the thread reads as one conversation
     and the older sessions can be folded away underneath it */
  /* the pair, and only the pair: a tutor never sees the sessions the learner
     had with somebody else, and a learner never sees another learner's */
  const withPerson = (S.bookings || [])
    .filter((x) =>
      tutorSide
        ? x.tutorId === b.tutorId && (x.learner || "Learner") === (b.learner || "Learner")
        : x.tutorId === b.tutorId && (!x.learner || !b.learner || x.learner === b.learner)
    )
    .sort((x, y) => (x.ts || 0) - (y.ts || 0));
  const mergedTutorAv = t.avatarUrl || withPerson.map((x) => x.tutorAvatar).find(Boolean) || "";
  if (mergedTutorAv && !t.avatarUrl) t.avatarUrl = mergedTutorAv;
  const mergedLearnerAv =
    (typeof pfLearnerPhotoOf === "function" ? pfLearnerPhotoOf(b.learner, b) : "") ||
    withPerson.map((x) => x.learnerAvatar).find(Boolean) ||
    "";
  const otherAvatar = tutorSide
    ? mergedLearnerAv
    : typeof tutorPhoto === "function"
      ? tutorPhoto(t)
      : mergedTutorAv;
  PF_CHAT = {
    kind: "booking",
    side: tutorSide ? "tutor" : "learner",
    bid: b.id,
    bids: withPerson.map((x) => x.id),
    otherName: tutorSide ? b.learner || "Learner" : t.name,
    otherAvatar: otherAvatar || "",
    subject: b.subject || "Session",
    status: b.status || "Requested",
    slot: b.slot || ""
  };
  /* opening the thread marks the other side's messages read */
  (pfChatMsgs() || []).forEach((m) => {
    if (tutorSide ? m.from === "me" || m.from === "learner" : m.from === "tutor") m.read = true;
  });
  save();
  const pane = typeof host === "string" && !!host;
  const call =
    typeof urlFor === "function" ? urlFor("lesson", { b: typeof pfCallId === "function" ? pfCallId(b) : b.id }) : "";
  const st = typeof pfSessState === "function" ? pfSessState(b) : "idle";
  const callLabel =
    st === "running" || st === "overtime" ? "Return to the call" : st === "ended" ? "Agree the fee" : "Join the call";
  const head = pfChatHeadHTML({
    host: pane,
    name: PF_CHAT.otherName,
    /* how many sessions sit behind this conversation is a fact worth keeping —
       it lives in the header, where a messaging app puts what it knows about the
       person, rather than in a chip on every row of the list */
    sub: [PF_CHAT.subject, PF_CHAT.slot, withPerson.length > 1 ? withPerson.length + " sessions" : ""]
      .filter(Boolean)
      .join(" · "),
    status: PF_CHAT.status,
    /* Ask 10: the learner's picture if the session row carries one, otherwise
       the initials it always showed */
    avatar: tutorSide
      ? mergedLearnerAv
        ? pfFaceHTML(b.learner || "L", mergedLearnerAv, 40)
        : esc(initials(b.learner || "L"))
      : tutorAvatar(t, 40),
    report: tutorSide ? "Report learner" : "Report tutor",
    call: typeof pfIsClosed === "function" && pfIsClosed(b) ? "" : call,
    callLabel
  });
  /* what the session is doing, and the one door: the call owns the clock, so
     nothing here offers to start or end it */
  const strip = typeof pfSessStripHTML === "function" ? pfSessStripHTML(b, { door: false }) : "";
  const history = pfChatHistoryHTML(withPerson, b, tutorSide ? "tutor" : "learner");
  const inner = `${head}${strip}${history}${pfChatPanelHTML()}`;
  if (pane) {
    const el = $(host);
    if (!el) return;
    el.innerHTML = inner;
  } else if (host === true) openModal(inner);
  else {
    location.href = pfChatPageUrl({ b: b.id });
    return;
  }
  pfChatWire();
  pfChatPaint();
  /* what the other person has said, from the database, once the thread is up —
     and then every few seconds while it is open. A conversation that only asks
     once is a conversation where the other half arrives on the next page load. */
  if (typeof pfChatReload === "function") pfChatReload();
  pfChatWatch();
  const rep = $("[data-chat-report]");
  if (rep)
    rep.addEventListener("click", () => {
      if (!pane) closeModal();
      if (tutorSide) reportPersonModal({ kind: "learner", name: b.learner || "Learner", bookingId: b.id });
      else reportPersonModal({ kind: "tutor", id: t.id, name: t.name, bookingId: b.id });
    });
}

function openTeamThread(threadId, host) {
  const th = (S.threads || []).find((x) => String(x.id) === String(threadId));
  if (!th) return;
  PF_CHAT = {
    kind: "team",
    side: "person",
    threadId: th.id,
    otherName: "PathFinder team",
    subject: th.subject || "Message from the team",
    status: "",
    slot: ""
  };
  (th.msgs || []).forEach((m) => {
    if (msgSide(m, "person") === "them") m.read = true;
  });
  save();
  const pane = typeof host === "string" && !!host;
  const head = pfChatHeadHTML({
    host: pane,
    name: "PathFinder team",
    sub: th.subject || "Message from the team",
    avatar: `<span class="tile lav">${ic("i-shield", "sm")}</span>`,
    report: "Report the team"
  });
  const inner = `${head}${pfChatPanelHTML()}`;
  if (pane) {
    const el = $(host);
    if (!el) return;
    el.innerHTML = inner;
  } else if (host === true) openModal(inner);
  else {
    location.href = pfChatPageUrl({ t: th.id });
    return;
  }
  pfChatWire();
  pfChatPaint();
  const rep = $("[data-chat-report]");
  if (rep)
    rep.addEventListener("click", () => {
      if (!pane) closeModal();
      reportPersonModal({ kind: "team", name: "the PathFinder team", bookingId: "" });
    });
}

/* Kept for the pages that already call reportModal(tutorId): the real work is
   in reportPersonModal(), which handles learner → tutor and tutor → learner. */
function reportModal(tid) {
  const t = (typeof findTutor === "function" ? findTutor(tid) : null) || PF_TUTORS.find((x) => x.id === tid);
  if (!t) return;
  if (typeof reportPersonModal === "function") return reportPersonModal({ kind: "tutor", id: t.id, name: t.name });
  openModal(
    `<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">${tutorAvatar(t, 44)}<div style="flex:1;min-width:0"><h3 style="font-size:18px">Report ${esc(t.name.split(" ")[0])}</h3><p class="tiny muted">Reports go straight to the admin safety queue. Your identity stays private.</p></div><button class="modal-x" data-close>${ic("i-x")}</button></div>
  <label class="flab" for="repReason">What happened?</label>
  <select class="input" id="repReason"><option>Asked for my phone number / socials</option><option>Inappropriate or offensive language</option><option>Unprofessional behaviour</option><option>Missed or cancelled without notice</option><option>Asked for payment outside PathFinder</option><option>Other</option></select>
  <label class="flab" for="repDetails" style="margin-top:12px">Details (optional)</label>
  <textarea class="input" id="repDetails" rows="3" placeholder="Briefly describe what happened…"></textarea>
  <div class="alert-violet" style="margin-top:12px;font-size:13px">${ic("i-shield", "sm")} An admin can suspend this tutor immediately. If you are in danger, contact a guardian or the police first.</div>
  <div style="display:flex;gap:10px;margin-top:16px"><button class="btn btn-ghost" data-close>Cancel</button><button class="btn btn-danger" id="repSend" style="margin-left:auto">${ic("i-flag", "sm")} Submit report</button></div>`
  );
  $("#repSend").addEventListener("click", () => {
    if (typeof addNote === "function")
      addNote({
        to: "admin",
        kind: "safety",
        from: "Learner report",
        title: "New safety report on " + t.name,
        body: $("#repReason").value + ". Open the queue to dismiss or suspend.",
        link: "admin-safety"
      });
    S.reports.unshift({
      id: Date.now(),
      tutorId: t.id,
      tutor: t.name,
      by: SESSION ? SESSION.name : "Guest learner",
      reason: $("#repReason").value,
      details: $("#repDetails").value.trim(),
      ts: Date.now(),
      status: "open"
    });
    if (sb.enabled()) queueSync("reports", [{ tutor_id: t.id, reason: $("#repReason").value }]);
    save();
    closeModal();
    toast("Report submitted — the safety team will review it", "i-shield");
  });
}
