/* ============================================================
   Live lesson — the shared state and the small helpers.
   No framework, no build step: the module order in lesson/index.html is the
   dependency order, and every helper here is safe to call before a screen has
   been drawn.

   The rule this file exists to enforce: never touch an element before it is
   there. `setText()` and `setHTML()` do nothing when the element is missing, so
   a cosmetic update can never stop the camera prompt from appearing.
   ============================================================ */

const LSN = {
  bookingId: null,
  /* "tutor" | "learner" — decided by the database, never by the URL */
  role: null,
  brief: null,
  lite: false,
  joinedAt: 0,
  people: [],
  handRaised: false,
  micOn: true,
  camOn: true,
  joined: false,
  /* true when the call is running on this device with no account and no
     server — see lessonDemoOffer() in app.js */
  demo: false,
  leaving: false,
  renewTimer: 0,
  clockTimer: 0,
  chatSeen: new Set(),
  strokes: []
};

function $(sel, root) {
  try {
    return (root || document).querySelector(sel);
  } catch (e) {
    return null;
  }
}

function $$(sel, root) {
  try {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  } catch (e) {
    return [];
  }
}

/* Escape everything that came from a person: names, messages, notes. */
function esc(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* The guarded writers. A missing element is not an error; it is a page that has
   not drawn that part yet, or a screen that does not have it at all. */
function setText(sel, text) {
  const el = typeof sel === "string" ? $(sel) : sel;
  if (el) el.textContent = String(text == null ? "" : text);
}

function setHTML(sel, html) {
  const el = typeof sel === "string" ? $(sel) : sel;
  if (el) el.innerHTML = html;
}

function on(sel, event, fn, opts) {
  const el = typeof sel === "string" ? $(sel) : sel;
  if (el) el.addEventListener(event, fn, opts);
  return el;
}

function toggle(sel, onNow) {
  const el = typeof sel === "string" ? $(sel) : sel;
  if (el) el.hidden = !onNow;
  return el;
}

function screenOn(id) {
  ["stateScreen", "lobbyScreen", "liveScreen", "endedScreen"].forEach((key) => {
    const el = document.getElementById(key);
    if (!el) return;
    const on = key === id;
    el.hidden = !on;
    el.classList.toggle("is-on", on && key !== "stateScreen");
  });
  document.body.classList.toggle("is-live", id === "liveScreen");
}

/* ---------- the small stuff ---------- */
function toast(message, tone) {
  const host = document.getElementById("toasts");
  if (!host) return;
  const el = document.createElement("div");
  el.className = "lsn-toast" + (tone === "warn" ? " is-warn" : "");
  el.textContent = String(message || "");
  host.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 220);
  }, 3200);
}

/* The green/amber/red strip at the top of the lobby and the state card. */
function bannerText(sel, message, tone) {
  const el = typeof sel === "string" ? $(sel) : sel;
  if (!el) return;
  const text = el.querySelector("span");
  if (text) text.textContent = String(message || "");
  el.classList.toggle("is-on", Boolean(message));
  el.classList.toggle("is-warn", tone === "warn");
  el.classList.toggle("is-info", tone === "info");
}

function showState(title, text, options) {
  const o = options || {};
  setText("#stateTitle", title);
  setText("#stateText", text);
  const retry = document.getElementById("stateRetry");
  if (retry) {
    retry.hidden = !o.retry;
    if (o.retry) {
      retry.textContent = o.retryLabel || "Try again";
      retry.onclick = o.retry;
    }
  }
  const extra = document.getElementById("stateExtra");
  if (extra) {
    extra.hidden = !o.extra;
    extra.innerHTML = o.extra || "";
    if (typeof o.wire === "function") o.wire(extra);
  }
  const back = document.getElementById("stateBack");
  if (back) {
    back.textContent = o.backLabel || "Back to my sessions";
    if (o.backHref) back.setAttribute("href", o.backHref);
  }
  screenOn("stateScreen");
}

/* Camera and microphone only work on https or on the machine itself. Say so
   instead of failing with a blank video box. */
function secureContext() {
  if (window.isSecureContext) return true;
  const host = location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || location.protocol === "file:";
}

function fmtClock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ":" + (s < 10 ? "0" + s : s);
}

function fmtDuration(minutes) {
  const n = Math.max(0, Math.round(minutes));
  if (n < 60) return n + " min";
  const h = Math.floor(n / 60);
  const m = n % 60;
  return h + "h" + (m ? " " + m + "m" : "");
}

function uid(prefix) {
  return (prefix || "id") + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}

function throttle(fn, ms) {
  let last = 0;
  let timer = 0;
  let pending = null;
  return function throttled() {
    const args = arguments;
    const now = Date.now();
    if (now - last >= ms) {
      last = now;
      fn.apply(null, args);
      return;
    }
    pending = args;
    if (timer) return;
    timer = setTimeout(
      () => {
        timer = 0;
        last = Date.now();
        if (pending) fn.apply(null, pending);
        pending = null;
      },
      ms - (now - last)
    );
  };
}

function initials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts[1] ? parts[1][0] : "")).toUpperCase();
}

/* ---------- what the app already stored, read defensively ---------- */
function readJSON(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch (e) {
    return null;
  }
}

function storedSession() {
  const s = readJSON("pf-session-v1");
  return s && typeof s === "object" ? s : null;
}
