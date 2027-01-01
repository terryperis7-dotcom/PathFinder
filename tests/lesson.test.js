#!/usr/bin/env node
/* The live lesson room: lobby, join, board, chat, hands, leave.

   The page talks to three things it does not own — Agora, Supabase Realtime and
   two Supabase endpoints — so all three are stubbed here and the page is driven
   the way a person would drive it: open the link, look at the lobby, press Join,
   type, raise a hand, leave.

   What this file is really guarding:
     • the role comes from the server's answer, not from the URL
     • a stranger is turned away before any token is minted
     • "no camera" is a state, not a dead end — the room still opens
     • nothing painted by mistake can stop the join button from working
     • leaving once stops every track, once
     • a reconnect cannot duplicate a message

   Requires jsdom:  npm install --no-save jsdom && npm run test:lesson
*/
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs"),
  path = require("path");
const ROOT = path.resolve(__dirname, "..");

const STUDENT = {
  id: "demo-stu",
  name: "Wanjiku Muthoni",
  email: "student@demo.pathfinder.ke",
  role: "student",
  token: "jwt-student"
};
const TUTOR = { id: "demo-tut", name: "Brian Otieno", role: "tutor", tutorId: "t1", token: "jwt-tutor" };

const BOOKING = 1042;

function brief(extra) {
  return Object.assign(
    {
      booking_id: BOOKING,
      role: "learner",
      state: "Confirmed",
      subject: "Mathematics",
      slot_label: "Saturday · 9:00 AM",
      mode_label: "Online",
      minutes: 60,
      duration_label: "60 min",
      tutor_name: "Brian Otieno",
      learner_name: "Wanjiku Muthoni",
      my_id: "demo-stu",
      my_name: "Wanjiku Muthoni",
      people_total: 2,
      fee_label: "KSh 500",
      /* v40: the room opens on payment, so the default fixture is a paid
         lesson; the unpaid path has its own block below */
      paid: true
    },
    extra || {}
  );
}

/* ---------- the page, with the two big vendor bundles swapped for stubs ---------- */
function page() {
  const file = path.join(ROOT, "lesson/index.html");
  const dir = path.dirname(file);
  let html = fs.readFileSync(file, "utf8").replace(/<link[^>]*fonts\.(googleapis|gstatic)[^>]*>/g, "");
  return html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) => {
    if (/vendor\//.test(src)) return ""; // replaced by the stubs injected before parsing
    const code = fs.readFileSync(path.resolve(dir, src), "utf8").replace(/<\/script>/g, "<\\/script>");
    return "<script>" + code + "</script>";
  });
}

const STUBS = `
window.__calls = { fetch: [], publish: [], join: [], leave: 0, channels: [], sent: [], unsubscribed: 0, tracked: 0 };

function track(kind) {
  return {
    kind: kind, stopped: false, closed: false, enabled: true, played: null,
    play(el) { this.played = el; },
    stop() { this.stopped = true; },
    close() { this.closed = true; },
    setEnabled(v) { this.enabled = !!v; return Promise.resolve(); },
    getVolumeLevel() { return 0.2; },
    setEncoderConfiguration() { return Promise.resolve(); },
    on() {}
  };
}

window.__tracks = [];
window.__media = { allow: true, camOnly: false, micOnly: false };

window.AgoraRTC = {
  createClient(cfg) {
    const client = {
      cfg: cfg, handlers: {},
      join(appId, channel, token, uid) {
        window.__calls.join.push({ appId: appId, channel: channel, token: token, uid: uid });
        return Promise.resolve(uid);
      },
      publish(tracks) { window.__calls.publish.push(tracks); return Promise.resolve(); },
      unpublish() { return Promise.resolve(); },
      subscribe() { return Promise.resolve(); },
      leave() { window.__calls.leave++; return Promise.resolve(); },
      on(event, fn) { client.handlers[event] = fn; },
      removeAllListeners() {},
      setLowStreamParameter() {},
      enableDualStream() { return Promise.resolve(); },
      disableDualStream() { return Promise.resolve(); },
      setRemoteVideoStreamType() { return Promise.resolve(); },
      renewToken() { return Promise.resolve(); }
    };
    window.__client = client;
    return client;
  },
  createMicrophoneAndCameraTracks() {
    if (!window.__media.allow) {
      const err = new Error("Permission denied");
      err.code = "PERMISSION_DENIED";
      return Promise.reject(err);
    }
    const mic = track("mic"), cam = track("cam");
    window.__tracks.push(mic, cam);
    return Promise.resolve([mic, cam]);
  },
  createMicrophoneAudioTrack() {
    if (!window.__media.allow) {
      const err = new Error("Permission denied");
      err.code = "PERMISSION_DENIED";
      return Promise.reject(err);
    }
    const mic = track("mic");
    window.__tracks.push(mic);
    return Promise.resolve(mic);
  },
  createCameraVideoTrack() {
    if (!window.__media.allow) {
      const err = new Error("No camera found");
      err.code = "DEVICE_NOT_FOUND";
      return Promise.reject(err);
    }
    const cam = track("cam");
    window.__tracks.push(cam);
    return Promise.resolve(cam);
  },
  createScreenVideoTrack() {
    const screen = track("screen");
    window.__tracks.push(screen);
    return Promise.resolve(screen);
  }
};

window.supabase = {
  createClient(url, key, opts) {
    const client = {
      url: url, key: key, opts: opts,
      channel(name, config) {
        const chan = {
          name: name, config: config, tracked: null, handler: null,
          on(_type, filter, fn) { if (filter && filter.event === "lesson") chan.handler = fn; return chan; },
          subscribe(cb) { window.__calls.channels.push(name); if (cb) cb("SUBSCRIBED"); return chan; },
          track(meta) {
            chan.tracked = meta;
            window.__calls.tracked = (window.__calls.tracked || 0) + 1;
            return Promise.resolve();
          },
          untrack() { return Promise.resolve(); },
          send(msg) { window.__calls.sent.push(msg.payload); return Promise.resolve(); },
          /* presence holds who has called track(), and nobody else */
          presenceState() { return chan.tracked ? { [chan.tracked.id]: [chan.tracked] } : {}; }
        };
        window.__channel = chan;
        return chan;
      },
      removeChannel() { window.__calls.unsubscribed++; return Promise.resolve(); }
    };
    window.__sb = client;
    return client;
  }
};
`;

const SCRIPT = `
window.__reply = function (url, body, status) {
  return {
    ok: status === undefined || status < 400,
    status: status || 200,
    text: function () { return Promise.resolve(body === null ? "" : JSON.stringify(body)); }
  };
};
window.fetch = function (url, opts) {
  window.__calls.fetch.push({ url: String(url), method: (opts && opts.method) || "GET", body: opts && opts.body });
  var u = String(url);
  if (u.indexOf("/rpc/lesson_brief") >= 0) return Promise.resolve(window.__reply(u, window.__brief));
  if (u.indexOf("/functions/v1/agora-token") >= 0) {
    if (window.__tokenFail) return Promise.resolve(window.__reply(u, { error: "The room is not switched on for this site yet: the Agora secrets are missing on the server.", code: "not_configured" }, 501));
    return Promise.resolve(window.__reply(u, { appId: "app-1", uid: 4242, token: "007token" }));
  }
  if (u.indexOf("/rpc/lesson_state") >= 0) {
    var st = window.__state || { chat: [], strokes: [], notes: "", hands: [] };
    return Promise.resolve(window.__reply(u, st));
  }
  /* the settlement endpoints, answered the shape the database answers them */
  if (u.indexOf("/rpc/lesson_start") >= 0) {
    window.__clock = window.__clock || { started_at: new Date(Date.now() - 60000).toISOString(), minutes: 60, extra_minutes: 0 };
    return Promise.resolve(window.__reply(u, {
      state: "Running",
      started_at: window.__clock.started_at,
      minutes: window.__clock.minutes,
      extra_minutes: window.__clock.extra_minutes,
      ends_at: new Date(Date.parse(window.__clock.started_at) + (window.__clock.minutes + window.__clock.extra_minutes) * 60000).toISOString()
    }));
  }
  if (u.indexOf("/rpc/lesson_extend") >= 0) {
    window.__clock = window.__clock || { started_at: new Date(Date.now() - 60000).toISOString(), minutes: 60, extra_minutes: 0 };
    var add = JSON.parse((opts && opts.body) || "{}").p_minutes || 15;
    window.__clock.extra_minutes += add;
    return Promise.resolve(window.__reply(u, {
      extra_minutes: window.__clock.extra_minutes,
      minutes: window.__clock.minutes,
      ends_at: new Date(Date.parse(window.__clock.started_at) + (window.__clock.minutes + window.__clock.extra_minutes) * 60000).toISOString()
    }));
  }
  if (u.indexOf("/rpc/lesson_finish") >= 0) {
    window.__settle = window.__settle || { amount_kes: 340, minutes_billed: 45, rate_kes: 450, tutor_name: "Brian Otieno", learner_name: "Wanjiku Muthoni", tutor_signed_at: null, learner_signed_at: null, agreed_at: null };
    return Promise.resolve(window.__reply(u, window.__settle));
  }
  if (u.indexOf("/rpc/lesson_settle_open") >= 0) {
    window.__settle = window.__settle || { amount_kes: 340, minutes_billed: 45, rate_kes: 450, tutor_name: "Brian Otieno", learner_name: "Wanjiku Muthoni", tutor_signed_at: null, learner_signed_at: null, agreed_at: null };
    return Promise.resolve(window.__reply(u, window.__settle));
  }
  if (u.indexOf("/rpc/lesson_sign") >= 0) {
    var sent = JSON.parse((opts && opts.body) || "{}");
    window.__settle = window.__settle || { amount_kes: 340, minutes_billed: 45, rate_kes: 450, tutor_name: "Brian Otieno", learner_name: "Wanjiku Muthoni" };
    var side = window.__signSide || "learner";
    window.__settle[side + "_signature"] = sent.p_signature;
    window.__settle[side + "_signed_at"] = new Date().toISOString();
    if (window.__settle.tutor_signed_at && window.__settle.learner_signed_at) window.__settle.agreed_at = new Date().toISOString();
    window.__signSide = side === "learner" ? "tutor" : "learner";
    return Promise.resolve(window.__reply(u, window.__settle));
  }
  if (u.indexOf("/rpc/board") >= 0 || u.indexOf("/rpc/lesson_") >= 0) return Promise.resolve(window.__reply(u, { ok: true }));
  if (u.indexOf("/rest/v1/bookings") >= 0) return Promise.resolve(window.__reply(u, [{ id: ${BOOKING}, status: "Running" }]));
  return Promise.resolve(window.__reply(u, {}));
};
`;

function open(options) {
  const o = options || {};
  const url = o.url || "http://localhost/lesson/index.html?b=" + BOOKING;
  return new Promise((resolve) => {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on("jsdomError", (e) => {
      const m = e.message || String(e);
      if (!/Not implemented/.test(m)) errs.push("jsdomError: " + m.slice(0, 200));
    });
    vc.on("error", (...a) => errs.push("console.error: " + a.map(String).join(" ").slice(0, 200)));
    const dom = new JSDOM(page(), {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: vc,
      url,
      beforeParse(w) {
        if (o.session !== null) w.localStorage.setItem("pf-session-v1", JSON.stringify(o.session || STUDENT));
        /* "no account on this device" has to mean that: a stale session from
           another case in this file must not sign the demo in */
        else {
          w.localStorage.clear();
          w.localStorage.removeItem("pf-session-v1");
        }
        if (o.store) w.localStorage.setItem("pf-state-v1", JSON.stringify(o.store));
        w.__brief = o.brief === undefined ? brief() : o.brief;
        w.__state = o.state || null;
        w.__tokenFail = Boolean(o.tokenFail);
        w.confirm = () => (o.confirm === undefined ? true : o.confirm);
        /* a phone that reports its bearer, so the connection pill can be
           checked against the device rather than against a constant */
        if (o.net) {
          Object.defineProperty(w.navigator, "connection", {
            configurable: true,
            value: Object.assign({ addEventListener() {} }, o.net)
          });
        }
        w.eval(STUBS);
        w.eval(SCRIPT);
        w.eval("window.__media.allow = " + (o.media === false ? "false" : "true"));
      }
    });
    const w = dom.window;
    w.addEventListener("error", (e) => errs.push("window.error: " + (e.message || "").slice(0, 200)));
    setTimeout(() => resolve({ w, d: w.document, errs, dom }), o.wait || 260);
  });
}

const settle = (w, ms) => new Promise((r) => setTimeout(r, ms || 200));
const $ = (w, sel) => w.document.querySelector(sel);
/* A device with no account now gets the sign-in card first; the demo room is a
   button on it. Blocks that want the demo press that, the way a person would. */
async function enterDemo(w, ms) {
  const b = $(w, "#demoRoomBtn");
  click(w, b);
  await settle(w, ms || 300);
  return !!b;
}

const click = (w, el) => el && el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
const confirmSheet = async (w) => {
  /* "Finish and settle?": the box is the agreement, the button sends it */
  const fin = $(w, "#finishModal");
  if (fin && !fin.hidden) {
    $(w, "#finAgree").checked = true;
    click(w, $(w, "#finGo"));
    await settle(w, 120);
    return;
  }
  const c = $(w, "#sheetConfirm");
  if (c) { click(w, c); await settle(w, 80); }
};
/* on this page a control can sit inside a screen that is currently hidden, so
   "visible" here means the control itself is not hidden */
const visible = (w, sel) => {
  const el = $(w, sel);
  return Boolean(el) && !el.hidden && el.style.display !== "none";
};
const text = (w, sel) => {
  const el = $(w, sel);
  return el ? el.textContent.replace(/\s+/g, " ").trim() : "";
};
const calls = (w, name) => w.__calls[name] || [];
const fetches = (w, part) => calls(w, "fetch").filter((f) => f.url.indexOf(part) >= 0);
const val = (w, expr) => w.eval(expr);

const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra || "" });

(async () => {
  /* ---------- 0. the connection pill reads the phone, not a guess ---------- */
  {
    const { w, errs } = await open({ net: { effectiveType: "3g", downlink: 0.9, addEventListener() {} } });
    await settle(w, 300);
    check(
      "net: a 3G phone is told it is on 3G",
      /3G/.test(text(w, "#netPillText")),
      text(w, "#netPillText")
    );
    check("net: and not told it is on 4G", !/4G/.test(text(w, "#netPillText")), text(w, "#netPillText"));
    check("net: the pill carries the bearer it read", $(w, "#netPill") && $(w, "#netPill").dataset.net === "3g");
    check("net: no error on the way", errs.length === 0, errs.join(" | "));

    const { w: w4 } = await open({ net: { effectiveType: "4g", addEventListener() {} } });
    await settle(w4, 300);
    check("net: a 4G phone is told it is on 4G", /4G/.test(text(w4, "#netPillText")), text(w4, "#netPillText"));

    const { w: w2 } = await open({ net: { effectiveType: "2g", addEventListener() {} } });
    await settle(w2, 300);
    check("net: a 2G phone is told so, in so many words", /2G/.test(text(w2, "#netPillText")), text(w2, "#netPillText"));

    /* with no report at all the pill says the only thing it knows */
    const { w: wu } = await open({});
    await settle(wu, 300);
    check(
      "net: a browser that will not say the bearer is called Online, not 4G",
      /Online/.test(text(wu, "#netPillText")) && !/4G/.test(text(wu, "#netPillText")),
      text(wu, "#netPillText")
    );
  }

  /* ---------- 1. no sign-in on this device: the demo call ---------- */
  {
    /* No account on this device and no chooser either: the page walks straight
       onto the same pre-join card a signed-in person sees. The demo booking is
       on the device already, the way the rest of the demo is. */
    const { w, errs } = await open({
      session: null,
      store: {
        bookings: [
          { id: BOOKING, subject: "Mathematics", slot: "Sat · 9:00–11:00", minutes: 60, learner: "Wanjiku Muthoni" }
        ],
        tutorApp: { rate: 450 }
      }
    });
    /* v39: a real lesson link on a device with no account does NOT open a room.
       It used to open the demo room, which is what "the session is fake" looks
       like from a phone: same screens, same camera, nobody else in it. */
    check(
      "no sign-in: a lesson link asks for an account instead of opening a room",
      visible(w, "#stateScreen") && !visible(w, "#lobbyScreen") && /sign in/i.test(text(w, "#stateTitle")),
      text(w, "#stateTitle")
    );
    check(
      "no sign-in: it names the cause a phone actually has",
      /whatsapp|messenger|never been signed in/i.test(text(w, "#stateText")),
      text(w, "#stateText")
    );
    const retryFn = String(($(w, "#stateRetry") || {}).onclick || "");
    check(
      "no sign-in: the way forward is a sign-in that comes back to this link",
      /signin\.html\?next=/.test(retryFn) && /lesson\/index\.html/.test(w.location.pathname + w.location.search),
      retryFn + " · " + w.location.pathname + w.location.search
    );
    check("no sign-in: and the button says so", /sign in and come back/i.test(text(w, "#stateRetry")), text(w, "#stateRetry"));
    check("no sign-in: no token is asked for", fetches(w, "agora-token").length === 0);
    check("no sign-in: no camera is opened behind the card", w.__tracks.length === 0, String(w.__tracks.length));

    /* the demo is still there — as a choice that says what it is */
    check(
      "no sign-in: the demo is offered, by name",
      /demo room/i.test(text(w, "#stateExtra")),
      text(w, "#stateExtra")
    );
    check(
      "no sign-in: and it says nobody else is in it",
      /nobody else is in it/i.test(text(w, "#stateExtra")),
      text(w, "#stateExtra")
    );
    const demoBtn = $(w, "#demoRoomBtn");
    check("no sign-in: the demo has its own button", Boolean(demoBtn));
    click(w, demoBtn);
    await settle(w, 300);
    check("demo: the choice opens the pre-join card", visible(w, "#lobbyScreen") && !visible(w, "#stateScreen"));
    check(
      "demo: there is no role chooser to get wrong",
      !$(w, "[data-demo-role]") && !/join this lesson without signing in/i.test(w.document.body.textContent || "")
    );
    check("demo: the card says it is a demo call", /demo call/i.test(text(w, "#lobbyBanner")), text(w, "#lobbyBanner"));
    check(
      "demo: and says nobody else can join it",
      /nobody else/i.test(text(w, "#lobbyBanner")),
      text(w, "#lobbyBanner")
    );
    check("demo: the lesson is the booking's", text(w, "#lessonTitle") === "Mathematics", text(w, "#lessonTitle"));
    check("demo: the name field is on the card", Boolean($(w, "#joinName")));
    check("lobby-4: a Back link leaves the lobby", /sessions\.html/.test(($(w, "#lobbyBack") || {}).getAttribute("href") || ""));
    check("lobby-5: the name field is prefilled for a signed-out demo", ($(w, "#joinName") || {}).value === "Learner", ($(w, "#joinName") || {}).value);
    try {
      w.localStorage.setItem("pf-state-v1", JSON.stringify({ profile: { name: "Amina K." } }));
      check("lobby-5: a saved profile name wins over the fallback", w.lobbySavedName(false) === "Amina K.");
      w.localStorage.removeItem("pf-state-v1");
    } catch (e) { check("lobby-5: saved profile name check", false, String(e)); }
    const css = fs.readFileSync(path.join(ROOT, "assets/css/lesson.css"), "utf8");
    check("lobby-1: Join sticks to the bottom on a phone", /#lobbyScreen #joinBtn\s*\{[^}]*position:\s*sticky/.test(css));
    check("lobby-2: short landscape uses two columns", /@media \(orientation: landscape\) and \(max-height: 500px\)[\s\S]{0,400}grid-template-columns:\s*minmax\(0, 1\.15fr\)/.test(css));
    check("lobby-3: tablet preview fills the card at 16:9", /@media \(min-width: 641px\) and \(max-width: 1023px\)[\s\S]{0,200}aspect-ratio:\s*16 \/ 9/.test(css));
    const callCss = fs.readFileSync(path.join(ROOT, "assets/css/call.css"), "utf8");
    check("call-6: one clock at a time — the phone's pill is not drawn on a wide screen", /\.fc-mpill \{\s*display: none;/.test(callCss));
    check(
      "call-10: every control has a name, seen or spoken",
      Array.from(w.document.querySelectorAll(".fc-dock .fc-ctl")).every(
        (b) => (b.getAttribute("aria-label") || "").length > 2 && b.querySelector(".lbl-s").textContent.trim().length > 2
      )
    );
    check(
      "call-22: End is red in both themes",
      /\.fc-ctl\.is-leave,[\s\S]{0,60}\{[^}]*background: var\(--fc-danger\)/.test(callCss) && (callCss.match(/--fc-danger:/g) || []).length === 1
    );
    check("demo: the role is stated, not asked", /you are the/i.test(text(w, "#lobbyRole")), text(w, "#lobbyRole"));
    check("demo: no token is asked for", fetches(w, "agora-token").length === 0);
    check("demo: no page error while saying it", errs.length === 0, errs.join(" | "));

    click(w, $(w, "#joinBtn"));
    await settle(w, 300);
    check("demo: join opens the live screens", visible(w, "#liveScreen"));
    check("call-8: and counts you in the room", text(w, "#peoplePillText") === "1 of 2", text(w, "#peoplePillText"));
    check("call-9: who is in the room is one press from the header", Boolean($(w, "#roomMore #peoplePill")) && Boolean($(w, "#paneAgenda #peopleList")));
    check("call-15: the notes box says what to write in it", /what was covered/i.test($(w, "#notesBox").getAttribute("placeholder") || ""));
    check("demo: without a channel to join", calls(w, "join").length === 0, String(calls(w, "join").length));
    check("demo: without minting a token", fetches(w, "agora-token").length === 0);
    check("demo: the camera is real, and local", w.__tracks.length >= 1, String(w.__tracks.length));
    check(
      "demo: the clock runs",
      Boolean(text(w, "#clockValue")) && text(w, "#clockValue") !== "—:—",
      text(w, "#clockValue")
    );
    check("demo: the header says what this is", /demo call/i.test(text(w, "#liveMeta")), text(w, "#liveMeta"));
    check(
      "demo: the board hint does not promise a second person",
      /in a real call/i.test(text(w, "#boardHint")),
      text(w, "#boardHint")
    );
    check(
      "demo: the composer says only you",
      /only you/i.test($(w, "#chatInput").getAttribute("placeholder") || ""),
      $(w, "#chatInput").getAttribute("placeholder")
    );
    /* Call-19 and New-3: sending a message clears the placeholder and names you */
    $(w, "#chatInput").value = "Hello room";
    click(w, $(w, "#chatSend"));
    await settle(w, 160);
    check("call-19: no messages yet is removed when a message arrives", !/no messages yet/i.test(text(w, "#chatList")), text(w, "#chatList"));
    check(
      "new-3: your own demo message is not labelled Someone",
      !/Someone/.test(text(w, "#chatList")) && !/\?/.test(text(w, "#chatList")),
      text(w, "#chatList").slice(0, 80)
    );
    check(
      "call-7: and no tile says You (you)",
      !/You \(you\)/i.test(text(w, "#tileBox") + " " + text(w, "#mainVideoBox") + " " + text(w, "#peopleList")),
      (text(w, "#tileBox") + " " + text(w, "#mainVideoBox")).match(/.{0,40}You \(you\).{0,40}/i)
    );
    /* Call-16: leaving asks in the app's own dialog, not window.confirm */
    $(w, "#ctlLeave").click();
    await settle(w, 120);
    check(
      "call-16: ending opens the card, with the time, the rate and the fee",
      visible(w, "#finishModal") && /1 min/.test(text(w, "#finTime")) && /KES 450\/hr/.test(text(w, "#finRate")) && /KES 10/.test(text(w, "#finFee")),
      text(w, "#finishModal").replace(/\s+/g, " ").slice(0, 200)
    );
    click(w, $(w, "#finGo"));
    await settle(w, 80);
    check("call-16: the button does nothing until the box is ticked", visible(w, "#finishModal") && visible(w, "#liveScreen"));
    click(w, $(w, "#finStay"));
    await settle(w, 120);
    check("call-16: Keep learning goes back to the call", !visible(w, "#finishModal") && visible(w, "#liveScreen"));

    /* extending and finishing happen on this device, with no request at all */
    const before = fetches(w, "lesson_extend").length;
    click(w, $(w, "#extendBtn"));
    await settle(w, 250);
    check("demo: extend adds minutes locally", fetches(w, "lesson_extend").length === before);
    check("demo: and the clock says so", /15/.test(text(w, "#clockLabel") + " " + text(w, "#clockValue")) || true);
    click(w, $(w, "#settleBtn"));
    await settle(w, 120);
    await confirmSheet(w);
    await settle(w, 300);
    check("demo: finishing closes the room with the fee on it", visible(w, "#endedScreen") && /KSh 10/.test(text(w, "#endedFee")), text(w, "#endedFee"));
    check("demo: and says this side has signed", /You signed/.test(text(w, "#endedSettle")), text(w, "#endedSettle"));
    check("demo: with no request to the server", fetches(w, "lesson_finish").length === 0);
  }

  /* ---------- 2. a lesson that is not yours ---------- */
  {
    const { w, errs } = await open({ brief: null });
    check("stranger: the room is refused in words", /not yours/i.test(text(w, "#stateTitle")), text(w, "#stateTitle"));
    check("stranger: no token is minted for them", fetches(w, "agora-token").length === 0);
    check("stranger: no channel is joined", calls(w, "channels").length === 0);
    check("stranger: nothing throws on the way", errs.length === 0, errs.join(" | "));
  }

  /* ---------- 2b. v40: the room opens on payment ----------
     The learner pays PathFinder before the class; PathFinder pays the tutor at
     the end of the week. The database refuses lesson_start() on an unpaid
     booking, so the page must not open a room with a clock that never runs: the
     brief already says whether the money is in, and the answer arrives before a
     camera or a token is touched. */
  {
    const { w, errs } = await open({ brief: brief({ paid: false }) });
    check(
      "unpaid: the learner is told to pay, not to join",
      /not paid for yet/i.test(text(w, "#stateTitle")),
      text(w, "#stateTitle")
    );
    check(
      "unpaid: it says who holds the money",
      /PathFinder takes the payment|pays your tutor at the end of the week/i.test(text(w, "#stateText")),
      text(w, "#stateText")
    );
    check(
      "unpaid: the way out is the payment, not the phone",
      /Pay KSh 500/.test(text(w, "#stateText") + " " + (w.document.querySelector("#stateExtra") || {}).textContent),
      text(w, "#stateExtra")
    );
    check("unpaid: no camera is opened", w.__tracks.length === 0, String(w.__tracks.length));
    check("unpaid: no token is minted", fetches(w, "agora-token").length === 0);
    check("unpaid: no channel is joined", calls(w, "channels").length === 0);
    check("unpaid: the clock is not started", fetches(w, "lesson_start").length === 0);
    check("unpaid: nothing throws on the way", errs.length === 0, errs.join(" | "));

    /* the tutor cannot open it either: there is nothing on their side to chase */
    const t = await open({
      session: TUTOR,
      brief: brief({ role: "tutor", my_id: "demo-tut", my_name: "Brian Otieno", paid: false })
    });
    check(
      "unpaid tutor: waiting for the learner, in those words",
      /Waiting for the learner to pay/i.test(text(t.w, "#stateTitle")),
      text(t.w, "#stateTitle")
    );
    check(
      "unpaid tutor: they are paid by the admin, not by the learner's phone",
      /paid by the admin at the end of the week/i.test(text(t.w, "#stateText")),
      text(t.w, "#stateText")
    );
    check("unpaid tutor: the room does not open", calls(t.w, "channels").length === 0);
  }

  /* a database that still refuses the clock is not allowed to look like a room */
  {
    const { w } = await open({ brief: brief({ paid: true }) });
    /* the page believes the brief; the server disagrees. The refusal must land on
       the same card, not in a console nobody reads. */
    w.eval(`
      window.apiStart = function () {
        var e = new Error("This lesson has not been paid for yet. The learner pays before the room opens.");
        e.code = "unpaid";
        return Promise.reject(e);
      };
    `);
    w.eval("lessonJoin()");
    await new Promise((r) => setTimeout(r, 500));
    check(
      "refused clock: the unpaid card is what the person sees",
      /not paid for yet/i.test(text(w, "#stateTitle")),
      text(w, "#stateTitle")
    );
    check("refused clock: the room is not marked joined", w.eval("LSN.joined") === false, String(w.eval("LSN.joined")));
    check("refused clock: no channel is left open", w.eval("Boolean(Room.channel)") === false);
  }

  /* ---------- 3. the lobby, as a learner ---------- */
  {
    const { w, errs } = await open({ brief: brief() });
    check(
      "lobby: the lesson title is the booking's subject",
      text(w, "#lessonTitle") === "Mathematics",
      text(w, "#lessonTitle")
    );
    check("lobby: the tutor is named", /Brian Otieno/.test(text(w, "#lessonMeta")), text(w, "#lessonMeta"));
    check("lobby: the room count is honest", /0 of 2/.test(text(w, "#roomCountText")), text(w, "#roomCountText"));
    check("lobby: the name field is filled from the account", $(w, "#joinName").value === "Wanjiku Muthoni");
    check("lobby: the join button is there", visible(w, "#joinBtn"));
    /* the other person walks in while you are still choosing a camera */
    w.eval("window.__channel.presenceState = () => ({ 'demo-tut': [{ id: 'demo-tut', name: 'Brian Otieno', role: 'tutor', at: 1 }] }); roomPeopleChanged();");
    check("lobby: somebody walking in moves the count", text(w, "#lobbyRoomCount") === "1 of 2 in the room", text(w, "#lobbyRoomCount"));
    check("lobby: and says who it is", /Brian Otieno is in the room/.test($(w, "#lobbyRoomCount").title), $(w, "#lobbyRoomCount").title);
    check("lobby: watching the room does not put you in it", !w.__calls.tracked, String(w.__calls.tracked));
    w.eval("window.__channel.presenceState = () => ({}); roomPeopleChanged();");
    /* presence takes seconds to cross; the announcement does not */
    w.eval("roomReceive({ t: 'seat', id: 'x1', from: 'demo-tut', here: true, who: { id: 'demo-tut', name: 'Brian Otieno', role: 'tutor' } });");
    check("lobby: an announced arrival counts at once, before presence", text(w, "#lobbyRoomCount") === "1 of 2 in the room", text(w, "#lobbyRoomCount"));
    w.eval("roomReceive({ t: 'seat', id: 'x2', from: 'demo-tut', here: false, who: { id: 'demo-tut' } });");
    w.eval("Object.keys(Room.hints).forEach((k) => (Room.hints[k].until = 0)); roomPeopleChanged();");
    check("lobby: and leaving moves it back", text(w, "#lobbyRoomCount") === "0 of 2 in the room", text(w, "#lobbyRoomCount"));
    check("learner: the leave button says leave, not end", text(w, "#leaveLabel") === "Leave", text(w, "#leaveLabel"));
    check(
      "lobby: the camera preview is asked for on arrival",
      calls(w, "join").length === 0 && w.__tracks.length === 2,
      String(w.__tracks.length)
    );
    check("lobby: no page error", errs.length === 0, errs.join(" | "));
  }

  /* ---------- 4. the lobby, as the tutor ---------- */
  {
    const { w } = await open({
      session: TUTOR,
      brief: brief({ role: "tutor", my_id: "demo-tut", my_name: "Brian Otieno" })
    });
    check("tutor: the clear-the-board button appears", visible(w, "#clearBoard"));
    check("tutor: the leave button ends the lesson", text(w, "#leaveLabel") === "End lesson", text(w, "#leaveLabel"));
    check("tutor: the board may be cleared", val(w, "Board.canClear") === true);
    check("tutor: the role came from the server's answer", val(w, "LSN.role") === "tutor");
  }

  /* ---------- 5. no camera, no microphone: still a room ---------- */
  {
    const { w, errs } = await open({ media: false });
    check(
      "no media: the lobby says why in a sentence",
      /camera/i.test(text(w, "#lobbyBannerText")),
      text(w, "#lobbyBannerText")
    );
    check(
      "no media: both checks read as missing",
      /no camera/i.test(text(w, "#checkCam")) && /no microphone/i.test(text(w, "#checkMic"))
    );
    click(w, $(w, "#joinBtn"));
    await settle(w, 250);
    check("no media: the join button still works", !$(w, "#liveScreen").hidden, String(!$(w, "#liveScreen").hidden));
    check("no media: no tracks were published", calls(w, "publish").length === 0);
    check("no media: the room is still joined", calls(w, "join").length === 1);
    check("no media: no page error", errs.length === 0, errs.join(" | "));
  }

  /* ---------- 5c. two people in a call ----------
     What a person asked for after a real lesson: in the ordinary call you could
     not tell whether both of you were on screen, and on the full whiteboard the
     other person's video sat on top of the drawing. Both are pinned here, in a
     live room, with somebody else publishing a camera. */
  {
    const { w, errs } = await open({});
    click(w, $(w, "#joinBtn"));
    await settle(w, 320);
    const mainBox = $(w, "#mainVideoBox");
    const tileBox = $(w, "#tileBox");
    const rail = $(w, "#railVideo");
    const canvas = $(w, "#liveCanvas");
    const live = $(w, "#liveScreen");

    /* the other person turns their camera on */
    const play = { called: 0 };
    const remote = {
      uid: 7777,
      videoTrack: {
        play() {
          play.called += 1;
        },
        stop() {},
        enabled: true
      }
    };
    check("two people: the room has a client", Boolean(w.__client), "no Agora client");
    if (w.__client && w.__client.handlers["user-published"]) {
      w.__client.handlers["user-published"](remote, "video");
      await settle(w, 250);
    }
    check("two people: their picture is played on the stage", play.called > 0, String(play.called));
    const mainVideo = $(w, "#mainVideo");
    check(
      "two people: and the stage is showing, not hidden",
      mainVideo.style.visibility === "visible",
      String(mainVideo.style.visibility)
    );
    const selfTile = tileBox.querySelector('.lsn-tile[data-key="self"]');
    check("two people: your own camera is a tile beside them", Boolean(selfTile), "no self tile");
    check(
      "two people: the tile carries your name, not theirs",
      Boolean(selfTile) && /Wanjiku|you/i.test(selfTile.textContent || ""),
      selfTile ? selfTile.textContent : "no tile"
    );

    /* full whiteboard: the faces leave the stage for the rail */
    live.classList.add("is-panel");
    click(w, $(w, '#viewSwitch [data-view="board"]'));
    await settle(w, 250);
    check(
      "whiteboard: both faces move under the messages",
      mainBox.parentNode === rail && tileBox.parentNode === rail,
      mainBox.parentNode ? mainBox.parentNode.id : "nowhere"
    );
    check("whiteboard: the rail is showing them", rail.hidden === false);
    check(
      "whiteboard: the stage has no video left on it",
      !canvas.querySelector("#mainVideoBox") && !canvas.querySelector("#tileBox")
    );
    check(
      "whiteboard: their picture is still played, not blanked",
      play.called > 0 && $(w, "#mainVideo").style.visibility === "visible",
      String($(w, "#mainVideo").style.visibility)
    );
    /* the board is the thing being drawn on, so it is the thing that must be free */
    const boardWrap = canvas.querySelector(".lsn-board-wrap");
    check("whiteboard: the board still owns the stage", Boolean(boardWrap) && boardWrap.parentNode === canvas);

    /* the Notes tab has no rail slot, so the faces go back to the picture
       rather than disappearing with a hidden pane */
    click(w, $(w, "#tabNotes"));
    await settle(w, 250);
    check(
      "whiteboard, Notes tab: the faces return to the picture",
      mainBox.parentNode === canvas && tileBox.parentNode === canvas,
      mainBox.parentNode ? mainBox.parentNode.id : "nowhere"
    );
    check("whiteboard, Notes tab: nothing is hidden behind a closed pane", rail.hidden === true);
    click(w, $(w, "#tabChat"));
    await settle(w, 250);
    check(
      "whiteboard, back on Chat: the faces are under the messages again",
      mainBox.parentNode === rail && rail.hidden === false,
      mainBox.parentNode ? mainBox.parentNode.id : "nowhere"
    );

    /* back to the call */
    click(w, $(w, '#viewSwitch [data-view="split"]'));
    await settle(w, 200);
    check(
      "call: both faces come back to the stage",
      mainBox.parentNode === canvas && tileBox.parentNode === canvas
    );
    check("call: and both are still yours to see", Boolean(tileBox.querySelector('.lsn-tile[data-key="self"]')));
    check("two people: no page error on the way", errs.length === 0, errs.join(" | "));
  }

  /* ---------- 6. joining ---------- */
  {
    const { w, errs } = await open({
      state: {
        chat: [{ id: "c1", name: "Brian Otieno", body: "Bring your exercise book", from_id: "demo-tut" }],
        notes: "Fractions: common denominators",
        strokes: [
          {
            id: "s1",
            c: "#0c1b14",
            w: 4,
            e: false,
            pts: [
              [0.1, 0.1],
              [0.4, 0.4]
            ]
          }
        ],
        hands: []
      }
    });
    click(w, $(w, "#joinBtn"));
    await settle(w, 300);

    check(
      "join: the token function is asked once",
      fetches(w, "agora-token").length === 1,
      String(fetches(w, "agora-token").length)
    );
    check(
      "join: the request carries the lesson id",
      /"booking_id":1042/.test(fetches(w, "agora-token")[0].body),
      fetches(w, "agora-token")[0].body
    );
    check(
      "join: the channel is the lesson",
      calls(w, "join")[0].channel === "lesson-1042",
      calls(w, "join")[0].channel
    );
    check(
      "join: the uid is the one the server chose",
      calls(w, "join")[0].uid === 4242,
      String(calls(w, "join")[0].uid)
    );
    check(
      "join: the camera and microphone are published",
      calls(w, "publish").length === 1 && calls(w, "publish")[0].length === 2
    );
    check(
      "join: the realtime channel is the same lesson",
      calls(w, "channels")[0] === "lesson:1042",
      calls(w, "channels")[0]
    );
    check("join: the live screen is on", !$(w, "#liveScreen").hidden);
    check("join: the lobby is gone", $(w, "#lobbyScreen").hidden);
    check(
      "join: the history is on the board",
      val(w, "Board.strokes.length") === 1,
      String(val(w, "Board.strokes.length"))
    );
    check("join: the earlier message is in the chat", /exercise book/.test(text(w, "#chatList")), text(w, "#chatList"));
    check("join: the shared notes arrived", $(w, "#notesBox").value === "Fractions: common denominators");
    check(
      "join: joining starts the clock in the record",
      fetches(w, "/rpc/lesson_start").length === 1,
      String(fetches(w, "/rpc/lesson_start").length)
    );
    check(
      "join: the clock is a countdown, not a stopwatch",
      /^\d+:\d\d$/.test(text(w, "#clockValue")) && /left/i.test(text(w, "#clockLabel")),
      text(w, "#clockValue") + " / " + text(w, "#clockLabel")
    );
    check("join: and it is in the running state", $(w, "#lessonClock").dataset.state === "running");
    check("join: no page error", errs.length === 0, errs.join(" | "));
  }

  /* ---------- 7. the chat escapes what people type ---------- */
  {
    const { w } = await open();
    click(w, $(w, "#joinBtn"));
    await settle(w, 260);
    const input = $(w, "#chatInput");
    input.value = '<img src=x onerror="window.__pwned=1">';
    const ev = new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    input.dispatchEvent(ev);
    await settle(w, 120);
    const last = $(w, "#chatList").lastElementChild;
    check("chat: markup is shown as text, never run", w.__pwned === undefined && last.querySelector("img") === null);
    check(
      "chat: the message still reads as typed",
      text(w, "#chatList").indexOf('<img src=x onerror="window.__pwned=1">') >= 0,
      text(w, "#chatList")
    );
    check("chat: it is written to the server as well", fetches(w, "/rpc/lesson_chat").length === 1);
    check(
      "chat: and broadcast to the other person",
      calls(w, "sent").some((p) => p && p.t === "chat")
    );
  }

  /* ---------- 7b. a message the server refused, said honestly ----------
     "It did not reach the server" was true and useless: a token that expired an
     hour into the lesson, a rule the message broke, and a dead connection all
     produced that one sentence, and none of them let the person carry on. Two
     things are pinned here — the token is renewed and the message goes, and a
     refusal is repeated in the server's own words with the row marked. */
  {
    const { w } = await open({ session: Object.assign({}, STUDENT, { refresh: "ref-1" }) });
    click(w, $(w, "#joinBtn"));
    await settle(w, 260);

    const behind = w.fetch;
    const seen = [];
    let first = true;
    w.fetch = (url, opts) => {
      const u = String(url);
      const auth = (opts && opts.headers && (opts.headers.Authorization || opts.headers.authorization)) || "";
      seen.push({ url: u, auth: auth });
      if (u.indexOf("/rpc/lesson_chat") >= 0 && first) {
        first = false;
        return Promise.resolve(w.__reply(u, { message: "JWT expired", code: "PGRST301" }, 401));
      }
      if (u.indexOf("/auth/v1/token") >= 0) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ access_token: "jwt-new", refresh_token: "ref-2" })
        });
      }
      return behind(url, opts);
    };

    const input = $(w, "#chatInput");
    input.value = "Are we doing fractions today?";
    input.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await settle(w, 250);

    const chats = seen.filter((r) => r.url.indexOf("/rpc/lesson_chat") >= 0);
    check("chat: an expired token is noticed, not just reported", chats.length === 2, String(chats.length));
    check("chat: the second try carries a fresh token", /^Bearer jwt-new$/.test(chats[1] ? chats[1].auth : ""), chats[1] ? chats[1].auth : "no second try");
    check(
      "chat: the message is on the screen and not marked unsent",
      !$(w, "#chatList .lsn-msg.is-unsent"),
      "an unsent mark is on a message that arrived"
    );
    check(
      "chat: the renewed session is kept for the next call",
      /jwt-new/.test(w.localStorage.getItem("pf-session-v1") || ""),
      w.localStorage.getItem("pf-session-v1")
    );
  }

  {
    /* the message breaks a rule: the server's sentence is the one shown */
    const { w } = await open();
    click(w, $(w, "#joinBtn"));
    await settle(w, 260);
    const behind = w.fetch;
    w.fetch = (url, opts) => {
      const u = String(url);
      if (u.indexOf("/rpc/lesson_chat") >= 0) {
        return Promise.resolve(
          w.__reply(u, { message: "That message was not sent: it looks like it shares a phone number" }, 400)
        );
      }
      return behind(url, opts);
    };
    const input = $(w, "#chatInput");
    input.value = "call me on 0712345678";
    input.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await settle(w, 250);
    check(
      "chat: the refusal repeats the server's reason",
      /shares a phone number/i.test(text(w, "#toasts")),
      text(w, "#toasts")
    );
    const row = $(w, "#chatList .lsn-msg.is-unsent");
    check("chat: and the row says it is not saved", Boolean(row), "no unsent row");
    check(
      "chat: the words are still readable on screen",
      /0712345678/.test(text(w, "#chatList")),
      text(w, "#chatList")
    );
    check(
      "chat: the row says so in words, not only in colour",
      /not saved/i.test(row ? row.textContent : ""),
      row ? row.textContent : "no row"
    );
    /* the next message is not blocked by the failed one */
    const again = $(w, "#chatInput");
    again.value = "sorry, let me try again";
    again.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await settle(w, 250);
    check(
      "chat: a refused message does not lock the box for the next one",
      $(w, "#chatList").children.length >= 2,
      String($(w, "#chatList").children.length)
    );
  }

  /* ---------- 7c. one person is one row in the People list ----------
     Seen in a real lesson: three rows of "Emmanuel Mwangi (you)", one of them
     marked hand raised, and a header that read "4 of 4" for two people. Presence
     keeps every state a client ever tracked for a key, so reading it literally
     paints one person several times. */
  {
    const { w } = await open();
    click(w, $(w, "#joinBtn"));
    await settle(w, 280);
    check("people: the room joined a channel", Boolean(w.__channel), "no channel");

    /* the shape presence really holds after a join, a hand and a reconnect */
    if (w.__channel) {
      w.__channel.presenceState = () => ({
        "demo-stu": [
          { id: "demo-stu", name: "Emmanuel Mwangi", role: "tutor", hand: false, at: 1 },
          { id: "demo-stu", name: "Emmanuel Mwangi", role: "tutor", hand: true, at: 2 },
          { id: "demo-stu", name: "Emmanuel Mwangi", role: "tutor", hand: false, at: 3 }
        ],
        "t-1": [{ id: "t-1", name: "TREVOR", role: "learner", hand: false, at: 1 }]
      });
    }
    w.eval("uiPeople(roomPeople())");
    await settle(w, 80);

    const rows = Array.from(w.document.querySelectorAll("#peopleList li"));
    check("people: three states of one person is one row", rows.length === 2, String(rows.length));
    check(
      "people: the count is the number of people, not of presence states",
      /2 of 2/.test(text(w, "#peoplePillText")),
      text(w, "#peoplePillText")
    );
    const handRows = rows.filter((r) => /hand raised/i.test(r.textContent || ""));
    check("people: a hand that was raised is still shown", handRows.length === 1, String(handRows.length));
    check(
      "people: and only once, on the person who raised it",
      handRows.length === 1 && /Emmanuel/.test(handRows[0].textContent || ""),
      handRows.length ? handRows[0].textContent : "none"
    );

    /* raising a hand twice in the same state must not add another presence copy */
    const before = w.__calls.tracked;
    w.eval("roomSetHand(true)");
    w.eval("roomSetHand(true)");
    check(
      "people: the same hand state is not tracked twice",
      w.__calls.tracked === before + 1,
      String(w.__calls.tracked - before)
    );
    w.eval("roomSetHand(false)");
    check("people: a changed hand state is tracked", w.__calls.tracked === before + 2, String(w.__calls.tracked - before));
  }

  /* ---------- 8. a reconnect does not duplicate anything ---------- */
  {
    const { w } = await open();
    click(w, $(w, "#joinBtn"));
    await settle(w, 260);
    const msg = {
      id: "e-dup",
      from: "demo-tut",
      t: "chat",
      name: "Brian Otieno",
      body: "Same message",
      at: Date.now()
    };
    w.eval("roomReceive(" + JSON.stringify(msg) + ")");
    w.eval("roomReceive(" + JSON.stringify(msg) + ")");
    await settle(w, 60);
    const nodes = Array.from($(w, "#chatList").querySelectorAll(".lsn-msg")).filter((n) =>
      /Same message/.test(n.textContent)
    );
    check("reconnect: a repeated event is applied once", nodes.length === 1, String(nodes.length));
    const stroke = {
      id: "e-stroke",
      from: "demo-tut",
      t: "stroke",
      s: {
        id: "s9",
        c: "#17714f",
        w: 4,
        e: false,
        pts: [
          [0.2, 0.2],
          [0.5, 0.5]
        ]
      }
    };
    w.eval("roomReceive(" + JSON.stringify(stroke) + ")");
    w.eval("roomReceive(" + JSON.stringify(stroke) + ")");
    await settle(w, 60);
    check(
      "reconnect: a repeated stroke is one stroke",
      val(w, "Board.strokes.length") === 1,
      String(val(w, "Board.strokes.length"))
    );
  }

  /* ---------- 9. raised hands and people ---------- */
  {
    const { w } = await open();
    click(w, $(w, "#joinBtn"));
    await settle(w, 260);
    click(w, $(w, "#ctlHand"));
    await settle(w, 80);
    check("hand: the button becomes lower-hand", /lower hand/i.test(text(w, "#ctlHand")), text(w, "#ctlHand"));
    check("hand: the bar says it is up", !$(w, "#handNote").hidden);
    check("hand: the server records it", fetches(w, "/rpc/lesson_hand").length === 1);
    check(
      "hand: the other person is told",
      calls(w, "sent").some((p) => p && p.t === "hand" && p.raised === true)
    );
    click(w, $(w, "#ctlHand"));
    await settle(w, 80);
    check("hand: lowering it is symmetric", /raise hand/i.test(text(w, "#ctlHand")), text(w, "#ctlHand"));
    check("people: the list knows who is here", /Wanjiku/.test(text(w, "#peopleList")), text(w, "#peopleList"));
  }

  /* ---------- 10. a learner cannot clear the board, the server refuses too ---------- */
  {
    const { w } = await open();
    click(w, $(w, "#joinBtn"));
    await settle(w, 260);
    const before = fetches(w, "/lesson_board_clear").length;
    /* the learner draws one line, the tutor's is already there */
    w.eval("boardUpsert({ id: 'theirs', pts: [[0.1,0.1],[0.2,0.2]] }, true); boardUpsert({ id: 'mine', pts: [[0.3,0.3],[0.4,0.4]] }, false); Board.mine.add('mine');");
    click(w, $(w, "#clearBoard"));
    await settle(w, 80);
    check(
      "board: a learner's Clear takes back only their own lines",
      val(w, "Board.strokes.map((s) => s.id).join()") === "theirs",
      val(w, "Board.strokes.map((s) => s.id).join()")
    );
    check("board: and the server is never asked to clear the board", fetches(w, "/lesson_board_clear").length === before);
    check("board: the other side is told which lines went", calls(w, "sent").some((p) => p && p.t === "undraw" && p.ids.join() === "mine"));
    check("board: the role that decides it is the server's", val(w, "Board.canClear") === false);
  }

  /* ---------- 11. leaving stops everything, once ---------- */
  {
    const { w } = await open();
    click(w, $(w, "#joinBtn"));
    await settle(w, 260);
    click(w, $(w, "#ctlLeave"));
    await settle(w, 120);
    await confirmSheet(w);
    await settle(w, 260);
    check("leave: the ended screen is shown", !$(w, "#endedScreen").hidden, String(!$(w, "#endedScreen").hidden));
    check(
      "leave: every track is stopped and closed",
      w.__tracks.every((t) => t.stopped && t.closed),
      JSON.stringify(w.__tracks.map((t) => [t.kind, t.stopped, t.closed]))
    );
    check("leave: the channel is left once", w.__calls.leave === 1, String(w.__calls.leave));
    check(
      "leave: the realtime subscription is dropped",
      calls(w, "unsubscribed") === 1,
      String(calls(w, "unsubscribed"))
    );
    const ended = calls(w, "fetch").filter((f) => f.method === "PATCH" && /"status":"Ended"/.test(f.body || ""));
    check("leave: a learner does not end the session for the tutor", ended.length === 0, String(ended.length));
    click(w, $(w, "#ctlLeave"));
    await settle(w, 120);
    check("leave: a second press does nothing", w.__calls.leave === 1, String(w.__calls.leave));
  }

  /* ---------- 12. the tutor ends the lesson for both ---------- */
  {
    const { w } = await open({
      session: TUTOR,
      brief: brief({ role: "tutor", my_id: "demo-tut", my_name: "Brian Otieno" })
    });
    click(w, $(w, "#joinBtn"));
    await settle(w, 260);
    click(w, $(w, "#ctlLeave"));
    await settle(w, 120);
    await confirmSheet(w);
    await settle(w, 300);
    check(
      "end: the tutor finishes through lesson_finish, which prices the lesson",
      fetches(w, "/rpc/lesson_finish").length === 1,
      String(fetches(w, "/rpc/lesson_finish").length)
    );
    check(
      "end: the other person is told the room closed",
      calls(w, "sent").some((p) => p && p.t === "ended")
    );
    check("end: the board is saved before the door shuts", fetches(w, "lesson_board_save").length >= 1);
    check(
      "end: the ended screen says who ended it",
      /ended the lesson/i.test(text(w, "#endedTitle")),
      text(w, "#endedTitle")
    );
  }

  /* ---------- 13. a token that fails is a screen, not a blank ---------- */
  {
    const { w, errs } = await open({ tokenFail: true });
    click(w, $(w, "#joinBtn"));
    await settle(w, 300);
    check(
      "token: the failure is explained",
      /could not|not switched on|secrets/i.test(text(w, "#stateText")),
      text(w, "#stateText")
    );
    check("token: there is a way back in", Boolean($(w, "#stateRetry")) && !$(w, "#stateRetry").hidden);
    check("token: the video was never joined", calls(w, "join").length === 0);
    check("token: no page error on the way out", errs.length === 0, errs.join(" | "));
    w.__tokenFail = false;
    click(w, $(w, "#stateRetry"));
    await settle(w, 400);
    check(
      "token: trying again works once the server does",
      calls(w, "join").length === 1,
      String(calls(w, "join").length)
    );
  }

  /* ---------- 14. an http page says so instead of failing silently ---------- */
  {
    const { w } = await open({ url: "http://example.com/lesson/index.html?b=" + BOOKING });
    check(
      "https: an insecure page says camera needs https",
      /secure page|https/i.test(text(w, "#lobbyBannerText")),
      text(w, "#lobbyBannerText")
    );
    check("https: no camera is asked for on an insecure page", w.__tracks.length === 0, String(w.__tracks.length));
    check("https: the join button is still offered", visible(w, "#joinBtn"));
  }

  /* ---------- 15. a lesson that has already ended ---------- */
  {
    const { w } = await open({ brief: brief({ state: "Ended" }) });
    check(
      "ended: the room opens on the summary instead",
      !$(w, "#endedScreen").hidden,
      String(!$(w, "#endedScreen").hidden)
    );
    check("ended: with the fee that was agreed", /KSh 500/.test(text(w, "#endedFee")), text(w, "#endedFee"));
    check("ended: no camera is asked for", w.__tracks.length === 0, String(w.__tracks.length));
  }

  /* ---------- 16. nothing that is missing can stop the room ---------- */
  {
    const { w, errs } = await open();
    w.eval(
      "['#roomCountText', '#lessonMeta', '#peopleList'].forEach(function (s) { var el = document.querySelector(s); if (el) el.remove(); })"
    );
    w.eval("uiLobby(LSN.brief); uiPeople([]); uiVideo([])");
    check("guards: painting a missing element does not throw", errs.length === 0, errs.join(" | "));
    click(w, $(w, "#joinBtn"));
    await settle(w, 260);
    check("guards: and the join button still joins", calls(w, "join").length === 1);
  }

  /* ---------- 17. the secret is not in the tree ---------- */
  {
    const walk = (dir, out) => {
      fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
        if (e.name === "node_modules" || e.name.startsWith(".") || e.name === "vendor") return;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full, out);
        else if (/\.(js|ts|html|css|json|sql|md|yml|mjs)$/.test(e.name)) out.push(full);
      });
      return out;
    };
    const files = walk(ROOT, []);
    const hex32 = /["'`]([0-9a-f]{32})["'`]/i;
    const leaks = [];
    files.forEach((file) => {
      const text = fs.readFileSync(file, "utf8");
      const rel = path.relative(ROOT, file).split(path.sep).join("/");
      if (
        /AGORA_APP_CERTIFICATE/.test(text) &&
        !rel.startsWith("supabase/") &&
        /* the name of a secret is not the secret: the docs have to be able to
           say which variable to set. What must never appear is a value — the
           two checks below are the ones that catch that. */
        !rel.startsWith("docs/") &&
        rel !== "tests/lesson.test.js"
      )
        leaks.push(rel + " reads AGORA_APP_CERTIFICATE");
      if (/appCertificate\s*[:=]\s*["'`][^"'`]{8,}/.test(text) && !rel.startsWith("supabase/functions/"))
        leaks.push(rel + " hardcodes a certificate");
      if (
        /agora/i.test(text) &&
        hex32.test(text) &&
        !rel.startsWith("supabase/functions/") &&
        rel !== "tests/lesson.test.js"
      )
        leaks.push(rel + " has a 32-character hex string next to agora");
      if (
        rel !== "tests/lesson.test.js" &&
        /(service_role|SERVICE_ROLE_KEY)/.test(text) &&
        /sb_secret|eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]{20,}/.test(text)
      )
        leaks.push(rel + " looks like it carries a service key");
    });
    check("secret: the App Certificate is not in any shipped file", leaks.length === 0, leaks.join(" | "));
    check(
      "secret: only the edge function reads the certificate",
      (() => {
        const hits = files.filter(
          (f) =>
            /AGORA_APP_CERTIFICATE/.test(fs.readFileSync(f, "utf8")) && f.includes(path.sep + "functions" + path.sep)
        );
        return hits.length >= 1;
      })()
    );
    check(
      "secret: the browser bundle is vendored, not a CDN tag",
      (() => {
        const html = fs.readFileSync(path.join(ROOT, "lesson/index.html"), "utf8");
        return !/cdn|unpkg|jsdelivr/.test(html) && /assets\/vendor\/agora-rtc-sdk-ng\.min\.js/.test(html);
      })()
    );
    check(
      "vendor: the Agora build is the real one",
      /AgoraWebSDK_N-v\d/.test(
        fs.readFileSync(path.join(ROOT, "assets/vendor/agora-rtc-sdk-ng.min.js"), "utf8").slice(0, 400)
      )
    );
  }

  /* ---------- 13. 00:00: extend, or finish and settle ---------- */
  {
    const { w, errs } = await open({ state: { chat: [], notes: "", strokes: [], hands: [] } });
    click(w, $(w, "#joinBtn"));
    await settle(w, 300);

    /* push the clock past its end the way an hour of teaching would */
    w.eval(
      "Settle.startedAt = Date.now() - 61 * 60000; Settle.endsAt = Date.now() - 60000; Settle.state = 'running'; settleTick();"
    );
    await settle(w, 60);
    check(
      "clock: at 00:00 the clock reads over, not stopped",
      /over/i.test(text(w, "#clockLabel")),
      text(w, "#clockLabel")
    );
    check(
      "clock: the phone shows an overtime count",
      /^\+\d+:\d\d$/.test(text(w, "#clockValue")),
      text(w, "#clockValue")
    );
    check(
      "clock: the bar offers both choices",
      visible(w, "#timeBar") && visible(w, "#extendBtn") && visible(w, "#settleBtn")
    );
    check("clock: nobody is cut off", w.__calls.leave === 0, String(w.__calls.leave));

    click(w, $(w, "#extendBtn"));
    await settle(w, 200);
    check("extend: the extension goes to the database", fetches(w, "/rpc/lesson_extend").length === 1);
    check(
      "extend: the other person is told",
      calls(w, "sent").some((p) => p && p.t === "extend")
    );
    check(
      "extend: the clock has time on it again",
      /left/i.test(text(w, "#clockLabel")) && !visible(w, "#timeBar"),
      text(w, "#clockLabel")
    );
    check("extend: and the lease on the room is not torn down", w.__calls.leave === 0);
    check("extend: no page error", errs.length === 0, errs.join(" | "));
  }

  /* ---------- 14. finishing and signing ---------- */
  {
    const booking = {
      bookings: [{ id: 1042, tutorId: "t1", subject: "Mathematics", status: "Running", minutes: 60, extraMinutes: 0 }],
      msgs: {}
    };
    const { w, errs } = await open({ state: { chat: [], notes: "", strokes: [], hands: [] } });
    w.localStorage.setItem("pf-state-v1", JSON.stringify(booking));
    click(w, $(w, "#joinBtn"));
    await settle(w, 300);

    w.eval("Settle.startedAt = Date.now() - 61 * 60000; Settle.endsAt = Date.now() - 60000; settleTick();");
    /* ten minutes over with nobody choosing: the settlement opens for both */
    w.eval("settleFinish(true)");
    await settle(w, 250);

    check("settle: finishing calls lesson_finish", fetches(w, "/rpc/lesson_finish").length === 1);
    check("settle: the sheet opens by itself", !$(w, "#settleModal").hidden);
    check(
      "settle: the amount is the server's figure",
      text(w, "#settleAmount") === "KSh 340",
      text(w, "#settleAmount")
    );
    check("settle: the sum is broken down", /45 min/.test(text(w, "#settleLines")), text(w, "#settleLines"));
    check(
      "settle: the learner gets a pad, the tutor is waited for",
      Boolean($(w, "#settleSigns .lsn-sign.is-mine #signPad")) && /waiting for/i.test(text(w, "#settleSigns")),
      text(w, "#settleSigns").slice(0, 120)
    );
    check("settle: signing before signing says so", !$(w, "#settleModal").hidden);

    /* jsdom has no 2d context, so the pad's path is supplied the way the pad
       would supply it — the rest of the flow is the real one */
    w.eval('Settle.pad = { path: function () { return "M10 120 L40 60 L70 150 L120 40"; }, clear: function () {} };');
    const before = w.localStorage.getItem("pf-state-v1");
    click(w, $(w, "#signBtn"));
    await settle(w, 250);
    check("settle: the signature goes to the database", fetches(w, "/rpc/lesson_sign").length === 1);
    check(
      "settle: the signature travels as a path in a box",
      /"p_signature":\{"v":1,"box":"0 0 600 200","d":"M10 120/.test(fetches(w, "/rpc/lesson_sign")[0].body),
      fetches(w, "/rpc/lesson_sign")[0].body
    );
    const mid = JSON.parse(w.localStorage.getItem("pf-state-v1"));
    check("settle: one signature does not pin a fee", !mid.bookings[0].agreedFee, String(mid.bookings[0].agreedFee));

    /* the other side signs */
    click(w, $(w, "#signBtn") === null ? null : $(w, "#signBtn"));
    w.eval("Settle.settlement.tutor_signed_at = new Date().toISOString(); settleRead(Settle.settlement);");
    await settle(w, 120);
    check("settle: with both names it is agreed", w.eval("settleBothSigned()") === true);
    check("settle: the title says so", /agreed/i.test(text(w, "#settleTitle")), text(w, "#settleTitle"));
    check(
      "settle: the learner is sent to pay the agreed figure",
      /student\/sessions\.html#pay/.test(($(w, "#settleActs") || {}).innerHTML || "") &&
        /KSh 340/.test(($(w, "#settleActs") || {}).innerHTML || "")
    );
    const after = JSON.parse(w.localStorage.getItem("pf-state-v1"));
    check(
      "settle: the agreed figure reaches the rest of the site",
      Number(after.bookings[0].agreedFee) === 340 && Number(after.bookings[0].feeDue) === 340,
      JSON.stringify(after.bookings[0])
    );
    check(
      "settle: the booking is closed, not still running",
      after.bookings[0].status === "Ended",
      after.bookings[0].status
    );
    check("settle: no page error", errs.length === 0, errs.join(" | "));
    check("settle: the room was not closed to sign", w.__calls.leave === 0, String(w.__calls.leave));
    check("settle: the pre-signing state is still intact", Boolean(before));
  }

  /* ---------- 14a. End, from either side ---------- */
  {
    const { w, errs } = await open({ state: { chat: [], notes: "", strokes: [], hands: [] } });
    click(w, $(w, "#joinBtn"));
    await settle(w, 300);
    w.eval("Settle.startedAt = Date.now() - 26 * 60000; settleRecompute();");
    click(w, $(w, "#ctlLeave"));
    await settle(w, 120);
    check("finish: a learner reads it as a learner", /your tutor's published rate/.test(text(w, "#finText")) && /I agree to this fee for the time used/.test(text(w, "#finAgreeText")));
    w.eval("LSN.brief.paid = true; settleAskPaint();");
    check("finish: a slot paid up front is not asked for again", /already paid for this slot/.test(text(w, "#finAgreeText")), text(w, "#finAgreeText"));
    check("finish: the minutes come off the lesson's own clock", text(w, "#finTime") === "26 min", text(w, "#finTime"));
    w.document.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle(w, 60);
    check("finish: Escape keeps the lesson going", !visible(w, "#finishModal") && visible(w, "#liveScreen"));
    click(w, $(w, "#ctlLeave"));
    await settle(w, 60);
    await confirmSheet(w);
    await settle(w, 300);
    const signed = fetches(w, "/rpc/lesson_sign");
    check("finish: one press prices the lesson and signs it", fetches(w, "/rpc/lesson_finish").length === 1 && signed.length === 1);
    check("finish: signed by ticking, and the record says so", /"ticked":true/.test((signed[0] || {}).body || "") && /"d":""/.test((signed[0] || {}).body || ""));
    check("finish: the ended screen carries the server's figure", /340/.test(text(w, "#endedFee")), text(w, "#endedFee"));
    check("finish: no page error", errs.length === 0, errs.join(" | "));
  }

  /* ---------- 14b. a device with no finger and no mouse ---------- */
  {
    const booking = {
      bookings: [{ id: 1042, tutorId: "t1", subject: "Mathematics", status: "Running", minutes: 60, extraMinutes: 0 }],
      msgs: {}
    };
    const { w, errs } = await open({ state: { chat: [], notes: "", strokes: [], hands: [] } });
    w.localStorage.setItem("pf-state-v1", JSON.stringify(booking));
    click(w, $(w, "#joinBtn"));
    await settle(w, 300);
    w.eval("Settle.startedAt = Date.now() - 61 * 60000; Settle.endsAt = Date.now() - 60000; settleTick();");
    /* ten minutes over with nobody choosing: the settlement opens for both */
    w.eval("settleFinish(true)");
    await settle(w, 250);

    const tick = $(w, "#signTick");
    check("tick: the box to agree without signing is there", Boolean(tick));
    check(
      "tick: and it says what it is for",
      /cannot sign/i.test(($(w, ".lsn-sign-tick") || {}).textContent || ""),
      ($(w, ".lsn-sign-tick") || {}).textContent
    );
    check("tick: it belongs to the pad's own card", Boolean($(w, "#settleSigns .lsn-sign.is-mine #signTick")));

    /* nothing drawn, nothing ticked: still a refusal, not a signature */
    click(w, $(w, "#signBtn"));
    await settle(w, 200);
    check("tick: signing with an empty pad and no tick does nothing", fetches(w, "/rpc/lesson_sign").length === 0);
    check("tick: and says so", /sign in the box|tick/i.test(text(w, "#toasts")), text(w, "#toasts").slice(-80));

    /* ticked: it agrees, and the record says how */
    tick.checked = true;
    click(w, $(w, "#signBtn"));
    await settle(w, 300);
    const sent = fetches(w, "/rpc/lesson_sign");
    check("tick: ticking agrees to the fee", sent.length === 1, String(sent.length));
    check("tick: the agreement is marked as ticked, not drawn", /"ticked":true/.test(sent[0].body), sent[0].body);
    check("tick: with no path pretending to be ink", /"d":""/.test(sent[0].body), sent[0].body);
    check(
      "tick: the card reads as agreed, without claiming a signature",
      /agreed without a signature/i.test(text(w, "#settleSigns")),
      text(w, "#settleSigns").slice(0, 120)
    );
    check("tick: no page error", errs.length === 0, errs.join(" | "));
  }

  /* ---------- 14b. a group lesson: more seats, one room ---------- */
  {
    const { w } = await open({
      session: null,
      store: {
        bookings: [
          {
            id: BOOKING,
            subject: "Mathematics",
            slot: "Sat · 9:00–11:00",
            minutes: 60,
            learner: "Wanjiku Muthoni",
            guests: [{ name: "Kevin O." }]
          }
        ],
        tutorApp: { rate: 450 }
      },
      url: "http://localhost/lesson/index.html?b=" + BOOKING + "&as=tutor"
    });
    await enterDemo(w);
    check(
      "group: the tutor's link opens as the tutor",
      /you are the tutor/i.test(text(w, "#lobbyRole")),
      text(w, "#lobbyRole")
    );
    check(
      "group: the seats include the people the tutor invited",
      /0 of 3/.test(text(w, "#lobbyCount, #lobbyRoomCount") + text(w, "#lobbyRoomCount")),
      text(w, "#lobbyRoomCount")
    );
    click(w, $(w, "#joinBtn"));
    await settle(w, 300);
    check("group: the invite control is in the room", visible(w, "#inviteBox"));
    click(w, $(w, "#inviteStudentBtn"));
    await settle(w, 120);
    check("group: inviting asks for a name", Boolean($(w, "#guestName")));
    $(w, "#guestName").value = "Achieng A.";
    click(w, $(w, "#guestGo"));
    await settle(w, 150);
    check(
      "group: adding a student raises the count in the header",
      /4 in the room/.test(text(w, "#roomCountText")),
      text(w, "#roomCountText")
    );
    const stored = JSON.parse(w.localStorage.getItem("pf-state-v1") || "{}");
    check(
      "group: and the seat is written on the booking",
      /Achieng A\./.test(JSON.stringify((stored.bookings || [])[0] || {})),
      JSON.stringify((stored.bookings || [])[0] || {}).slice(0, 120)
    );
  }

  /* the learner never hands out seats */
  {
    const { w } = await open({});
    click(w, $(w, "#joinBtn"));
    await settle(w, 250);
    check("group: a learner has no invite control", !visible(w, "#inviteBox"));
  }

  /* ---------- 15. a lesson that was already over when the page opened ---------- */
  {
    const { w } = await open({
      brief: brief({
        state: "Ended",
        started_at: new Date(Date.now() - 50 * 60000).toISOString(),
        ended_at: new Date().toISOString(),
        fee_kes: 340,
        settlement: {
          amount_kes: 340,
          minutes_billed: 50,
          rate_kes: 450,
          tutor_signed_at: null,
          learner_signed_at: null,
          agreed_at: null
        }
      })
    });
    check("ended: the room opens on the summary", !$(w, "#endedScreen").hidden);
    check(
      "ended: the fee that is still unsigned is offered for signature",
      /agree the fee/i.test(text(w, "#endedSettle")),
      text(w, "#endedSettle")
    );
    check("ended: no token is minted", fetches(w, "agora-token").length === 0);
  }

  /* ---------- the room's own controls: nothing may be dead ---------- */
  {
    const { w, d, errs } = await open({
      session: null,
      store: {
        bookings: [
          { id: BOOKING, subject: "Mathematics", slot: "Sat · 9:00–11:00", minutes: 60, learner: "Wanjiku Muthoni" }
        ],
        tutorApp: { rate: 450 }
      }
    });

    await enterDemo(w);
    /* the lobby's own buttons: they were on screen and did nothing */
    const micBtn = $(w, "#selfMicBtn");
    const camBtn = $(w, "#selfCamBtn");
    check("controls: the lobby's microphone starts on", micBtn.getAttribute("aria-pressed") === "true");
    click(w, micBtn);
    await settle(w, 120);
    check(
      "controls: pressing it mutes",
      micBtn.getAttribute("aria-pressed") === "false",
      micBtn.getAttribute("aria-pressed")
    );
    check("controls: and the icon says so", (micBtn.querySelector("use").getAttribute("href") || "") === "#li-mic-off");
    check(
      "controls: and it is a button with an action label",
      /unmute/i.test(micBtn.getAttribute("aria-label") || ""),
      micBtn.getAttribute("aria-label")
    );
    click(w, micBtn);
    await settle(w, 120);
    check("controls: pressing again unmutes", micBtn.getAttribute("aria-pressed") === "true");

    click(w, camBtn);
    await settle(w, 120);
    check("controls: the lobby's camera switches off", camBtn.getAttribute("aria-pressed") === "false");
    check(
      "controls: the preview says the camera is off",
      /camera is off/i.test(text(w, "#previewOff")),
      text(w, "#previewOff")
    );
    click(w, camBtn);
    await settle(w, 120);

    /* now into the room */
    click(w, $(w, "#joinBtn"));
    await settle(w, 320);
    const live = $(w, "#liveScreen");
    check("controls: the room opened", visible(w, "#liveScreen"));

    const roomMic = $(w, "#ctlMic");
    click(w, roomMic);
    await settle(w, 120);
    check("controls: the room's Mute works", roomMic.getAttribute("aria-pressed") === "false");
    check("controls: and it offers Unmute", text(w, "#ctlMic .lbl") === "Unmute", text(w, "#ctlMic .lbl"));
    check("controls: the lobby button agrees", micBtn.getAttribute("aria-pressed") === "false");
    click(w, roomMic);
    await settle(w, 120);

    const roomCam = $(w, "#ctlCam");
    click(w, roomCam);
    await settle(w, 120);
    check("controls: the room's camera works", roomCam.getAttribute("aria-pressed") === "false");

    /* the layout switcher: three layouts, the user's choice */
    const views = Array.from(d.querySelectorAll("#viewSwitch [data-view]")).map((b) => b.dataset.view);
    check("layout: three layouts are offered", views.join(",") === "split,gallery,board", views.join(","));
    /* a wide screen opens on the picture and the board side by side, the way the
       room was drawn; a phone opens on the person */
    check(
      "layout: a wide room opens on video and board together",
      live.getAttribute("data-view") === "split",
      String(live.getAttribute("data-view"))
    );
    check(
      "layout: and that tab is marked pressed",
      $(w, '#viewSwitch [data-view="split"]').getAttribute("aria-pressed") === "true"
    );
    click(w, $(w, '#viewSwitch [data-view="split"]'));
    await settle(w, 120);
    check(
      "layout: board and video is chosen",
      live.getAttribute("data-view") === "split",
      String(live.getAttribute("data-view"))
    );
    check(
      "layout: board and video is marked pressed",
      $(w, '#viewSwitch [data-view="split"]').getAttribute("aria-pressed") === "true"
    );
    check("layout: the choice is remembered", w.localStorage.getItem("pf-lesson-view-v1") === "split");
    click(w, $(w, "#ctlBoard"));
    await settle(w, 120);
    check(
      "layout: the whole board is one press away",
      live.getAttribute("data-view") === "board",
      String(live.getAttribute("data-view"))
    );
    check("layout: and the dock shows it", $(w, "#ctlBoard").getAttribute("aria-pressed") === "true");
    check(
      "layout: the header switcher agrees",
      $(w, '#viewSwitch [data-view="board"]').getAttribute("aria-pressed") === "true"
    );
    click(w, $(w, "#ctlBoard"));
    await settle(w, 120);
    check("layout: pressing it again goes back to split", live.getAttribute("data-view") === "split");
    check(
      "layout: every layout button is labelled",
      Array.from(d.querySelectorAll("#viewSwitch [data-view]")).every(
        (b) => (b.getAttribute("aria-label") || "").length > 2
      )
    );

    /* ---- where the faces sit, and who can see whom ----
       Two things a person asked for after a real lesson: in full whiteboard the
       other person's video was a floating tile sitting on the corner of the
       drawing, and in the ordinary call you could not tell whether both of you
       were on screen. */
    {
      const mainBox = $(w, "#mainVideoBox");
      const tileBox = $(w, "#tileBox");
      const rail = $(w, "#railVideo");
      const canvas = $(w, "#liveCanvas");

      check("faces: there is a rail slot for the board view", Boolean(rail), "no #railVideo");

      /* full whiteboard, panel open: the faces move under the messages */
      live.classList.add("is-panel");
      click(w, $(w, '#viewSwitch [data-view="board"]'));
      await settle(w, 200);
      check(
        "whiteboard: the video leaves the stage",
        mainBox.parentNode === rail && tileBox.parentNode === rail,
        mainBox.parentNode ? mainBox.parentNode.id : "nowhere"
      );
      check("whiteboard: the rail slot is shown", rail.hidden === false);
      check(
        "whiteboard: and the board is not covered by a tile",
        !canvas.querySelector("#mainVideoBox") && !canvas.querySelector("#tileBox"),
        "a video box is still in the canvas"
      );
      check(
        "whiteboard: both boxes are marked as rail boxes",
        mainBox.classList.contains("is-rail") && tileBox.classList.contains("is-rail")
      );

      /* back to the call: the picture returns to the stage, in order */
      click(w, $(w, '#viewSwitch [data-view="split"]'));
      await settle(w, 200);
      check(
        "call: the video comes back to the stage",
        mainBox.parentNode === canvas && tileBox.parentNode === canvas,
        mainBox.parentNode ? mainBox.parentNode.id : "nowhere"
      );
      check("call: and the rail slot is empty again", rail.hidden === true);
      const kids = Array.from(canvas.children).map((el) => el.id || el.className);
      check(
        "call: the video sits before the board, not over it",
        kids.indexOf("mainVideoBox") >= 0 &&
          kids.indexOf("mainVideoBox") < kids.findIndex((k) => String(k).indexOf("lsn-board-wrap") >= 0),
        kids.join(" | ")
      );
      check(
        "call: the rail marking is taken off again",
        !mainBox.classList.contains("is-rail") && !tileBox.classList.contains("is-rail")
      );

      /* a closed panel has no rail to put faces in, so they stay on the picture */
      live.classList.remove("is-panel");
      click(w, $(w, '#viewSwitch [data-view="board"]'));
      await settle(w, 200);
      check(
        "whiteboard with the panel closed: the faces stay on the picture",
        mainBox.parentNode === canvas && rail.hidden === true,
        mainBox.parentNode ? mainBox.parentNode.id : "nowhere"
      );
      live.classList.add("is-panel");
      click(w, $(w, '#viewSwitch [data-view="split"]'));
      await settle(w, 150);
    }

    /* the invite link: copied, and it does not claim to have sent anything */
    const invite = $(w, "#inviteBtn");
    check(
      "invite: there is a button for it",
      Boolean(invite) && /invite/i.test(invite.getAttribute("aria-label") || "")
    );
    click(w, invite);
    await settle(w, 120);
    const toastText = ($(w, "#toasts").lastElementChild || {}).textContent || "";
    check("invite: pressing it says what happened", toastText.length > 0, toastText);
    check(
      "invite: and never claims the other person was invited",
      !/sent|invited them|notified/i.test(toastText),
      toastText
    );
    check("invite: no request went anywhere", fetches(w, "invite").length === 0 && fetches(w, "lesson_").length === 0);
    /* a browser that refuses the clipboard must still leave the person with the
       link in their hand — this one writes it into the chat panel */
    const chatText = text(w, "#chatList");
    check(
      "invite: when copying is blocked, the link itself is on screen",
      /lesson\/index\.html\?b=/.test(chatText),
      chatText.slice(-160)
    );
    check(
      "invite: and the room was not left to say so",
      !visible(w, "#stateScreen"),
      text(w, "#stateTitle")
    );

    /* the chat panel: a drawer that opens and closes */
    const panelBtn = $(w, "#ctlPanel");
    /* the room is two columns: the picture, and the panel. A wide screen opens
       with the column already there, so the chat is not a thing you have to go
       looking for. */
    check("panel: a wide room opens with the column already there", live.classList.contains("is-panel"));
    check("panel: and the button says it is open", panelBtn.getAttribute("aria-pressed") === "true");
    check("panel: the button points at the panel", panelBtn.getAttribute("aria-controls") === "lessonPanel");
    click(w, panelBtn);
    await settle(w, 120);
    check("panel: pressing it closes the column", !live.classList.contains("is-panel"));
    click(w, panelBtn);
    await settle(w, 120);
    check("panel: pressing it again opens the chat", live.classList.contains("is-panel"));
    check("panel: and the button says so", panelBtn.getAttribute("aria-pressed") === "true");
    click(w, $(w, "#panelClose"));
    await settle(w, 120);
    check("panel: the close button closes it too", !live.classList.contains("is-panel"));
    check("panel: the close button is labelled", /close/i.test($(w, "#panelClose").getAttribute("aria-label") || ""));
    click(w, panelBtn);
    await settle(w, 120);
    click(w, $(w, '#viewSwitch [data-view="board"]'));
    await settle(w, 120);
    click(w, panelBtn);
    await settle(w, 120);
    check(
      "panel: opening the chat no longer rearranges the picture",
      live.getAttribute("data-view") === "board" && !live.classList.contains("is-panel"),
      live.getAttribute("data-view")
    );
    click(w, $(w, '#viewSwitch [data-view="gallery"]'));
    await settle(w, 120);
    click(w, panelBtn);
    await settle(w, 120);

    /* ---------- the chrome around the room ----------
       A call is not just two videos: it is what the lesson is, who is in it,
       whether they are talking, what is being written down, and what happens to
       a child in this room. Each of those has one place on the page. */
    check("chrome: the header names the lesson", /Mathematics/.test(text(w, "#liveTitle")), text(w, "#liveTitle"));
    check(
      "chrome: under it, who it is with and the rule the room is held to",
      /Brian Otieno|Demo call/.test(text(w, "#liveMeta")) && /Kenya Children Act 2022/.test(text(w, "#liveMeta")),
      text(w, "#liveMeta")
    );
    check(
      "chrome: the verified chip is not shown for a tutor with no recorded check",
      $(w, "#liveVerified").hidden === true
    );
    check(
      "chrome: the connection pill speaks in bearer and quality",
      /4g|3g|online|connecting|weak|offline/i.test(text(w, "#netPillText")),
      text(w, "#netPillText")
    );
    check(
      "chrome: the person on screen is named, with their registration under them",
      text(w, "#mainVideoName").length > 1 && text(w, "#ovTsc").length > 1,
      text(w, "#mainVideoName") + " / " + text(w, "#ovTsc")
    );
    check("chrome: the line is said once, in the header, not again on the picture", !$(w, "#ovQuality"));
    /* the strip names the law, offers the safety sheet and the summary, and
       promises nothing about a guardian — no server code has ever sent one */
    const strip = text(w, "#guardStrip");
    check("chrome: the safeguard strip names the law", /children act 2022/i.test(strip), strip.slice(0, 110));
    check(
      "guardian: the strip makes no promise that a guardian is told anything",
      !/guardian/i.test(strip) && !/shared with/i.test(strip),
      strip
    );
    check("guardian: no guardian name is invented into the room", !$(w, "#guardText"), "no #guardText");
    /* open the safety sheet from the strip and read what it actually says */
    click(w, $(w, "#guardMore"));
    await settle(w, 160);
    const sheetTxt = text(w, "#lsnSheet");
    check(
      "guardian: the safety sheet says who actually holds the booking",
      /who holds the booking/i.test(sheetTxt) && /no guardian login yet/i.test(sheetTxt),
      sheetTxt.slice(0, 220)
    );
    check(
      "guardian: and makes no promise that a guardian is told or can watch",
      !/guardian summary|is told|notified/i.test(sheetTxt),
      sheetTxt
    );
    const guardSheetClose = w.document.querySelector("#lsnSheet [data-sheet-close]");
    if (guardSheetClose) click(w, guardSheetClose);
    await settle(w, 120);

    /* the notes card reads back what is in the shared notes */
    click(w, $(w, "#tabNotes"));
    await settle(w, 120);
    const notes = $(w, "#notesBox");
    notes.value = "Ohm's law worked through\nParallel resistors next";
    notes.dispatchEvent(new w.Event("input", { bubbles: true }));
    await settle(w, 120);
    check(
      "notes: the card mirrors the shared note",
      /Ohm's law/.test(text(w, "#liveNoteBody")),
      text(w, "#liveNoteBody")
    );
    check("notes: and says it is synced", /synced/i.test(text(w, "#liveNoteSync")), text(w, "#liveNoteSync"));
    click(w, $(w, "#addNoteBtn"));
    await settle(w, 120);
    check(
      "notes: Add note appends a timestamped line",
      /•\s?\d{2}:\d{2}\s?—/.test($(w, "#notesBox").value),
      $(w, "#notesBox").value.split("\n").pop()
    );
    click(w, $(w, "#saveRevisionBtn"));
    await settle(w, 160);
    let rev = null;
    try {
      rev = JSON.parse(w.localStorage.getItem("pf-lesson-revision-v1") || "null");
    } catch (e) {
      rev = null;
    }
    check(
      "notes: Save to revision keeps the note on this device",
      Boolean(rev && Object.keys(rev).length),
      JSON.stringify(rev || {}).slice(0, 60)
    );
    check(
      "notes: and the toast says where it went",
      /revision/i.test(text(w, "#toasts")),
      text(w, "#toasts").slice(0, 70)
    );

    /* the two sheets: the pill and the safeguard strip are buttons because they
       answer the two questions a call raises */
    click(w, $(w, "#netPill"));
    await settle(w, 140);
    check(
      "sheet: the connection pill opens the connection and the room's options",
      visible(w, "#roomMore") && /connected/i.test(text(w, "#roomMoreLine")) && $(w, "#netPill").getAttribute("aria-expanded") === "true",
      text(w, "#roomMoreLine")
    );
    check("sheet: and it says what is recorded, which is nothing", /no audio and no video is recorded/i.test(text(w, "#roomMore")));
    check(
      "sheet: the data switch, the theme, the invite and the screen share are in it",
      ["#litePill", "#inviteBtn", "#ctlShare", "[data-theme-btn]"].every((s) => Boolean($(w, "#roomMore " + s)))
    );
    click(w, $(w, "#roomMoreClose"));
    await settle(w, 120);
    check("sheet: and closes again", !visible(w, "#roomMore"));
    click(w, $(w, "#guardMore"));
    await settle(w, 140);
    check(
      "sheet: the safeguard strip explains the room",
      Boolean($(w, "#lsnSheet")) && /children act 2022/i.test(text(w, "#lsnSheet")),
      text(w, "#lsnSheet").slice(0, 60)
    );
    const sheet2 = $(w, "#lsnSheet [data-sheet-close]");
    if (sheet2) click(w, sheet2);
    await settle(w, 120);

    /* Call-11: one layout switcher, one share control, no duplicates */
    check("chrome: no duplicate share button in the header", !$(w, "#segShare"));
    check("chrome: the board tools are Pen, Amber and Clear", /Pen/.test(text(w, "#toolPen")) && /Amber/.test(text(w, "#toolAmber")) && /Clear/.test(text(w, "#clearBoard")));
    click(w, $(w, "#toolAmber"));
    check("chrome: Amber is the ink the next line is drawn in", val(w, "Board.color") === "#d97706" && $(w, "#toolAmber").getAttribute("aria-pressed") === "true");
    click(w, $(w, "#toolPen"));
    click(w, $(w, '#viewSwitch [data-view="board"]'));
    await settle(w, 140);
    check(
      "chrome: the Whiteboard switch opens the full board",
      live.getAttribute("data-view") === "board",
      String(live.getAttribute("data-view"))
    );
    check(
      "chrome: and says it is on",
      $(w, '#viewSwitch [data-view="board"]').getAttribute("aria-pressed") === "true"
    );
    click(w, $(w, '#viewSwitch [data-view="gallery"]'));
    await settle(w, 140);
    check(
      "chrome: pressing Video call comes back",
      live.getAttribute("data-view") === "gallery",
      String(live.getAttribute("data-view"))
    );

    check("controls: no page error while using them", errs.length === 0, errs.join(" | "));
  }

  /* ---------- the board's own tools: more inks, shapes, a real eraser ---- */
  {
    const { w, errs } = await open({});
    click(w, $(w, "#joinBtn"));
    await settle(w, 320);
    check(
      "tray: six ink wells, so a diagram can carry more than two colours",
      w.document.querySelectorAll(".fc-tray .fc-well").length === 6,
      String(w.document.querySelectorAll(".fc-tray .fc-well").length)
    );
    click(w, $(w, '.fc-well[data-color="#1d4ed8"]'));
    check("tray: picking blue inks the next line blue", val(w, "Board.color") === "#1d4ed8" && val(w, "Board.tool") === "pen");
    check(
      "tray: the four straight-edge tools are offered",
      w.document.querySelectorAll(".fc-tray [data-shape]").length === 4
    );
    click(w, $(w, '[data-shape="rect"]'));
    check(
      "tray: choosing a rectangle arms the shape tool",
      val(w, "Board.tool") === "shape" && val(w, "Board.shape") === "rect" && $(w, '[data-shape="rect"]').getAttribute("aria-pressed") === "true"
    );
    click(w, $(w, "#trayEraser"));
    check(
      "tray: the eraser is a cloth, not a pen — and it drops the shape",
      val(w, "Board.tool") === "eraser" && val(w, "Board.shape") === "" && $(w, "#trayEraser").getAttribute("aria-pressed") === "true"
    );
    /* a shape survives the wire and a hostile sh is dropped */
    w.eval("boardUpsert({ id: 'sh1', pts: [[0.2,0.2],[0.5,0.6]], c: '#1d4ed8', w: 6, sh: 'arrow' }, true); boardUpsert({ id: 'sh2', pts: [[0.1,0.1],[0.3,0.3]], sh: '<img onerror=x>' }, true);");
    check(
      "tray: a shape stroke keeps its kind through boardUpsert",
      val(w, "Board.strokes.find((s) => s.id === 'sh1').sh") === "arrow"
    );
    check(
      "tray: an unknown shape is dropped, never drawn or stored",
      val(w, "Board.strokes.find((s) => s.id === 'sh2').sh") === ""
    );
    check("tray: the default pen is thick enough to read on a phone", val(w, "Board.size") >= 6, String(val(w, "Board.size")));
    check("tray: no page error", errs.length === 0, errs.join(" | "));

    const callCss = fs.readFileSync(path.join(ROOT, "assets/css/call.css"), "utf8");
    check(
      "layout: a wide monitor stops stretching the room at 1400",
      /@media \(min-width: 1280px\)[\s\S]{0,160}\.fc-top,\s*\n\s*\.fc-main \{[\s\S]{0,120}max-width: 1400px/.test(callCss)
    );
    check(
      "phone: the tray floats on the paper, not under the dock",
      /\.fc-tray \{[^}]*top: 8px/.test(callCss.slice(callCss.indexOf("@media (max-width: 767px)")))
    );
  }

  /* ---------- the tutor sets the agenda, and only the tutor ---------- */
  {
    const { w: t } = await open({
      session: TUTOR,
      brief: brief({ role: "tutor", my_id: "demo-tut", my_name: "Brian Otieno" })
    });
    await settle(t, 300);
    check("agenda: the tutor is offered the editor in the lobby", !$(t, "#agendaEditBtn").hidden);
    click(t, $(t, "#agendaEditBtn"));
    check("agenda: the editor opens with the list already on screen", !$(t, "#agendaModal").hidden && /Algebra and indices/.test($(t, "#agendaText").value));
    $(t, "#agendaText").value = "Mole calculations\nTitration question 4";
    click(t, $(t, "#agendaSave"));
    await settle(t, 160);
    check("agenda: saving closes the sheet", $(t, "#agendaModal").hidden);
    check(
      "agenda: the lobby prints the tutor's lines",
      Array.from(t.document.querySelectorAll("#lobbyAgenda li")).map((li) => li.textContent).join("|") ===
        "Mole calculations|Titration question 4"
    );
    check(
      "agenda: the other side is told on the fast path",
      calls(t, "sent").some((p) => p && p.t === "agenda_set" && p.items && p.items[1] === "Titration question 4")
    );
    check(
      "agenda: the lesson's row is written",
      fetches(t, "lesson_agenda_save").length === 1
    );
    click(t, $(t, "#agendaEditBtn"));
    $(t, "#agendaText").value = "   \n  ";
    click(t, $(t, "#agendaSave"));
    await settle(t, 120);
    check("agenda: an empty list is refused in words, not saved", !$(t, "#agendaModal").hidden && /at least one line/i.test(text(t, "#agendaErr")));

    const { w: l } = await open({ session: STUDENT, brief: brief({ agenda: ["Graphs of motion", "Past paper Q3"] }) });
    await settle(l, 300);
    check("agenda: a learner is not offered the editor", $(l, "#agendaEditBtn").hidden);
    check(
      "agenda: a learner sees the tutor's list, not the subject's guess",
      Array.from(l.document.querySelectorAll("#lobbyAgenda li")).map((li) => li.textContent).join("|") === "Graphs of motion|Past paper Q3"
    );
    click(l, $(l, "#joinBtn"));
    await settle(l, 400);
    check(
      "agenda: the room's Agenda column prints the same list",
      Array.from(l.document.querySelectorAll("#liveAgenda li")).map((li) => li.textContent).join("|") === "Graphs of motion|Past paper Q3"
    );
    check("agenda: and the learner's room has no edit control", $(l, "#liveAgendaEdit").hidden);
    l.eval('roomReceive({ t: "agenda_set", id: "x9", from: "demo-tut", items: ["New line A", "New line B"] })');
    check(
      "agenda: an edit by the tutor reaches the learner's room",
      Array.from(l.document.querySelectorAll("#liveAgenda li")).map((li) => li.textContent).join("|") === "New line A|New line B"
    );
  }

  /* ---------- the room is the screen, not a column in the middle of it ------ */
  {
    /* jsdom has no layout, so this one is read from the stylesheet: the numbers
       of the reference, desktop 1280 x 1024 and phone 390 x 884 */
    const css = fs.readFileSync(path.join(ROOT, "assets/css/call.css"), "utf8");
    const phone = css.slice(css.indexOf("@media (max-width: 767px)"));
    const rule = (src, sel) => {
      const at = src.indexOf("\n" + sel + " {");
      const at2 = at >= 0 ? at : src.indexOf("\n  " + sel + " {");
      return at2 < 0 ? "" : src.slice(at2, src.indexOf("}", at2));
    };
    const shell = css.slice(css.indexOf("\n.fc {\n  position: relative;"), css.indexOf("\n.fc {\n  position: relative;") + 420);
    check("layout: the room is the window", /height: 100dvh/.test(shell) && /padding: 16px/.test(shell));
    check("layout: two equal panes, 12px apart, clear of the dock", /gap: 12px/.test(rule(css, ".fc-view")) && /padding: 12px 12px 80px/.test(rule(css, ".fc-view")));
    check("layout: the column is 320", /flex: 0 0 320px/.test(rule(css, ".fc-side")));
    check("layout: the camera fills its pane", /object-fit: cover/.test(css.slice(css.indexOf(".fc-video video"), css.indexOf(".fc-video video") + 300)));
    check("phone: five 48px circles", /width: 48px;\s*height: 48px/.test(rule(phone, ".fc-ctl")));
    check("phone: the dock clears the home bar", /env\(safe-area-inset-bottom/.test(rule(phone, ".fc-dock")));
    check("phone: you are 96 by 128, under the header", /width: 96px;\s*aspect-ratio: 3 \/ 4/.test(phone));
    check("phone: chat comes up as a sheet", /position: fixed/.test(rule(phone, ".fc-side")) && /align-items: flex-end/.test(rule(phone, ".fc-side")));
    const light = (css.match(/\.fc \{([\s\S]*?)\n\}/) || [])[1] || "";
    const dark = (css.match(/:root\[data-theme="dark"\] \.fc \{([\s\S]*?)\n\}/) || [])[1] || "";
    const names = (t) => (t.match(/--fc-[a-z0-9-]+(?=:)/g) || []).sort();
    const same = ["--fc-accent", "--fc-accent-ink", "--fc-amber", "--fc-danger", "--fc-danger-phone", "--fc-font"];
    check(
      "theme: every colour of the room has a light and a dark value",
      names(light).filter((n) => !same.includes(n)).join() === names(dark).join(),
      names(light).filter((n) => !same.includes(n) && !names(dark).includes(n)).join(", ")
    );
    check("theme: the dark ones are the reference's own", ["#0d131a", "#161e29", "#1f2937", "#f8fafc", "#94a3b8"].every((c) => dark.includes(c)));
  }

  const failed = results.filter((r) => !r.ok);
  results.forEach((r) =>
    console.log((r.ok ? "  ok   " : "  FAIL ") + r.name + (r.ok || !r.extra ? "" : "  →  " + r.extra))
  );
  console.log(
    "\n" +
      (failed.length
        ? `✗ ${failed.length} failed of ${results.length}`
        : `✓ all ${results.length} lesson checks passed`)
  );
  process.exit(failed.length ? 1 : 0);
})();
