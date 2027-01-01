/* ============================================================
   Live lesson — the page itself.

   Order of business, and why:
     1. read the lesson id from ?b=  (the booking is the lesson)
     2. ask the database who I am in it — role comes from lesson_brief(), never
        from the URL, so a learner cannot type their way into a tutor's controls
     3. show the lobby, ask for camera and microphone, and start the preview
     4. only when Join is pressed: token, channel, publish, realtime, board
     5. on the way out: stop every track, leave the channel, drop the realtime
        subscription and clear the timers, once

   Nothing in here is allowed to leave a person on a blank screen: every failure
   ends in a sentence and, where it might work, a Rejoin button.
   ============================================================ */

const Lesson = {
  booted: false,
  joining: false,
  previewStarted: false,
  previewPromise: null,
  meterStop: null,
  notesTimer: 0,
  chatSending: false,
  ended: false
};

function lessonIdFromUrl() {
  const q = new URLSearchParams(location.search);
  const fromQuery = q.get("b") || q.get("booking") || q.get("lesson");
  if (fromQuery) return String(fromQuery).replace(/[^0-9]/g, "");
  const match = location.pathname.match(/lesson\/([0-9]+)/);
  return match ? match[1] : "";
}

function liteStored() {
  try {
    return localStorage.getItem("pf-lesson-lite") === "1";
  } catch (e) {
    return false;
  }
}

function liteSave(on) {
  try {
    localStorage.setItem("pf-lesson-lite", on ? "1" : "0");
  } catch (e) {}
}

/* ---------- boot ---------- */
function lessonBoot() {
  if (Lesson.booted) return;
  Lesson.booted = true;

  apiInit();
  try {
    boardToolbar();
  } catch (e) {}
  lessonWireShell();
  lessonWireLobbyControls();
  lessonWireInvite();

  LSN.bookingId = lessonIdFromUrl();
  LSN.lite = liteStored();

  const liteBox = document.getElementById("liteLobby");
  if (liteBox) {
    liteBox.checked = LSN.lite;
    liteBox.addEventListener("change", () => lessonSetLite(liteBox.checked));
  }

  if (sampleWanted()) {
    lessonSampleEnter();
    return;
  }

  if (!LSN.bookingId) {
    showState(
      "This link has no lesson in it",
      "Open the lesson from your sessions list, or ask for the link again. The address should end in something like ?b=1042.",
      { backHref: "../student/sessions.html" }
    );
    return;
  }

  if (!API.ready) {
    showState(
      "The lesson room is not configured",
      "This copy of the site has no Supabase project set, so a room cannot be opened. Set the URL and the publishable key in assets/js/supabase-config.js.",
      { retry: () => location.reload(), retryLabel: "Reload" }
    );
    return;
  }

  if (!API.jwt) {
    /* No account on this device.
       This used to open the demo room, and that is exactly what "the session is
       fake" looks like from a phone: a WhatsApp link opens in a browser with its
       own storage, signed in as nobody, so the real lesson silently became a
       one-person demonstration — the same screens, the same camera, nobody else
       in the room. A real link now says what is missing and comes back to
       itself after signing in. The demo stays available, as a separate, named
       choice that says out loud that nobody else is in it. */
    /* A demo account is signed in — it just has no token, by design. Sending it
       to "sign in to join" was a dead end on its own sessions page. */
    const demo = storedSession();
    if (demo && demo.demo) lessonDemoEnter(demo.role === "tutor" ? "tutor" : "learner");
    else lessonSignInCard();
    return;
  }

  lessonLoad();
}

/* ---------- the layout, the invite link, the panel ----------
   A meeting app gives you three ways to look at the same room: the board with
   the faces beside it, everyone in a gallery, or the board on its own with the
   faces in a corner. The choice is remembered per device, because a tutor who
   teaches from the board every evening should not have to say so every evening. */
const LSN_VIEW_KEY = "pf-lesson-view-v1";

/* a wide screen, i.e. the two-column room. Older browsers and the test harness
   have no matchMedia, so the width is the fallback. */
function lessonWide() {
  try {
    return window.matchMedia("(min-width: 1024px)").matches;
  } catch (e) {
    return (window.innerWidth || 0) >= 1024;
  }
}

function lessonView() {
  const el = document.getElementById("liveScreen");
  const v = el && el.getAttribute("data-view");
  return v === "gallery" || v === "board" ? v : "split";
}

function lessonSetView(view) {
  const next = view === "gallery" || view === "board" ? view : "split";
  const live = document.getElementById("liveScreen");
  if (live) live.setAttribute("data-view", next);
  document.querySelectorAll("#viewSwitch [data-view]").forEach((btn) => {
    const on = btn.dataset.view === next;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", String(on));
  });
  const full = document.getElementById("boardFull");
  if (full) {
    full.classList.toggle("is-on", next === "board");
    full.setAttribute("aria-pressed", String(next === "board"));
  }
  try {
    localStorage.setItem(LSN_VIEW_KEY, next);
  } catch (e) {}
  /* the canvas has a new box, so it needs a new size */
  setTimeout(boardResize, 40);
  uiVideo(Media.tileList());
}

function lessonRestoreView() {
  let saved = "";
  try {
    saved = localStorage.getItem(LSN_VIEW_KEY) || "";
  } catch (e) {}
  const wide = lessonWide();
  /* A wide screen opens on the picture and the board side by side, with the
     column beside them. A phone opens on the person: the board is one circle in
     the dock, and the chat is the next one. */
  lessonSetView(wide ? saved || "split" : "gallery");
  lessonTogglePanel(wide);
}

/* A tablet turned on its side, or a window dragged narrow: the room takes that
   layout's own opening state, or a phone would open with the chat over a face. */
(function lessonWatchWidth() {
  try {
    window.matchMedia("(min-width: 1024px)").addEventListener("change", () => {
      if (LSN.joined) lessonRestoreView();
    });
  } catch (e) {
    /* no matchMedia: the layout is chosen once, on joining */
  }
})();

function lessonTogglePanel(force) {
  const live = document.getElementById("liveScreen");
  if (!live) return;
  const on = typeof force === "boolean" ? force : !live.classList.contains("is-panel");
  live.classList.toggle("is-panel", on);
  const btn = document.getElementById("ctlPanel");
  if (btn) btn.setAttribute("aria-pressed", String(on));
  uiUnread(false);
  setTimeout(boardResize, 40);
}

/* Share the room. Copying is the quick way; when the browser will not copy —
   which is most phones opened over http, and some Android browsers that only
   allow the clipboard from a real selection — the link is written into the chat
   panel instead, where it can be long-pressed and copied by hand. It never
   leaves the room to say so, and it never claims anybody was invited. */
function lessonCopyInvite() {
  const link = location.href;
  let said = false;
  const done = () => {
    if (said) return;
    said = true;
    toast("Invite link copied — send it to the other person and they join the same lesson.");
  };
  const showInChat = () => {
    if (said) return;
    said = true;
    try {
      uiChatAdd({
        id: "invite-" + Date.now(),
        name: "Invite link",
        body: link,
        from_id: (LSN.brief && LSN.brief.my_id) || ""
      });
      uiPane("chat");
      lessonTogglePanel(true);
    } catch (e) {
      /* nothing to draw into: the bar is still the link */
    }
    toast("This browser will not copy for me — the link is in the chat panel, long-press it.", "warn");
  };
  const manualCopy = () => {
    try {
      const area = document.createElement("textarea");
      area.value = link;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      area.setSelectionRange(0, link.length);
      const ok = document.execCommand && document.execCommand("copy");
      area.remove();
      if (ok) done();
      else showInChat();
    } catch (e) {
      showInChat();
    }
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link).then(done, manualCopy);
    return;
  }
  manualCopy();
}

/* The card a lesson link gets on a device with no account. It names the two
   facts that make a room work — an account, and the same account the lesson
   belongs to — and it returns to this exact link afterwards. */
function lessonSignInCard() {
  const here = location.pathname + location.search;
  const next = encodeURIComponent(here);
  showState(
    "Sign in to join this lesson",
    "A lesson room belongs to the two people in the lesson, so this link needs your account. Sign in and you come straight back to it. (A link opened from WhatsApp or Messenger often lands in a browser that has never been signed in — that is the usual reason a room looks empty.)",
    {
      retry: () => location.assign("../signin.html?next=" + next),
      retryLabel: "Sign in and come back",
      backHref: "../student/sessions.html",
      extra:
        '<button class="lsn-btn is-quiet" id="demoRoomBtn" type="button">Open the demo room instead</button>' +
        '<small>New here? <a href="../signup.html">Create a free account</a>, finish the safety check, then open this link again. The demo room is one phone on its own: nobody else is in it, nothing is recorded, sent or charged.</small>',
      wire: (box) => {
        const b = box && box.querySelector("#demoRoomBtn");
        if (b) b.onclick = () => lessonDemoOffer();
      }
    }
  );
}

/* ---------- the demo call: no sign-in ----------
   There used to be a chooser here — "join as the learner / join as the tutor" —
   on the theory that a device without an account has no role. A person does
   have a role: the whole product is built around it. So the demo now walks
   straight into the same pre-join card a signed-in person sees: their camera,
   their name, one button. The role comes from the link when the link says so
   (?as=tutor), and everyone else arrives as the learner. */
function lessonDemoOffer() {
  let as = "";
  try {
    as = new URLSearchParams(location.search).get("as") || "";
  } catch (e) {
    as = "";
  }
  lessonDemoEnter(as === "tutor" ? "tutor" : "learner");
}

function lessonDemoEnter(role) {
  LSN.demo = true;
  LSN.role = role === "tutor" ? "tutor" : "learner";
  LSN.brief = demoBrief(LSN.bookingId, LSN.role);
  Board.canClear = LSN.role === "tutor";
  screenOn("lobbyScreen");
  try {
    settleBegin(LSN.brief, null);
  } catch (e) {}
  try {
    uiLobby(LSN.brief);
    uiLive(LSN.brief);
  } catch (e) {}
  lessonWireJoin();
  lessonStartPreview();
  bannerText(
    "#lobbyBanner",
    "Demo call — your camera and microphone are real and stay on this device. Nobody else can join this one, and nothing is recorded, sent or charged.",
    "warn"
  );
  lessonWatchRoom();
}

/* the sample: the same lobby and the same room, already furnished */
function lessonSampleEnter() {
  LSN.demo = true;
  LSN.sample = true;
  LSN.role = sampleQuery("as") === "tutor" ? "tutor" : "learner";
  LSN.brief = sampleBrief(LSN.role);
  LSN.bookingId = String(LSN.brief.booking_id);
  Board.canClear = LSN.role === "tutor";
  const straightIn = sampleQuery("live") === "1";
  if (!straightIn) screenOn("lobbyScreen");
  settleBegin(LSN.brief, null);
  uiLobby(LSN.brief);
  uiLive(LSN.brief);
  uiLobbyCamOff(true);
  toggle("#checks", false);
  lessonWireJoin();
  lessonWatchRoom();
  sampleOtherArrives(LSN.brief, straightIn ? 0 : 4000);
  if (straightIn) lessonJoinDemo();
}

/* ---------- who is already in there ----------
   Runs from the moment the lobby is on screen. It opens the lesson's channel and
   listens; it does not take a seat, so "0 of 2" becomes "1 of 2" when the other
   person walks in and never because you are looking. */
function lessonWatchRoom() {
  roomWatch({
    local: LSN.demo,
    url: API.url,
    key: API.key,
    jwt: API.jwt,
    channel: "lesson:" + LSN.bookingId,
    me: { id: LSN.brief.my_id, name: LSN.brief.my_name, role: LSN.role },
    on: { people: (people) => uiLobbyCount(people) }
  });
}

async function lessonLoad() {
  try {
    const brief = await apiBrief(LSN.bookingId);
    if (!brief || !brief.role) {
      showState(
        "This lesson is not yours",
        "You are signed in, but this lesson is not connected to your account. Ask the tutor to send the link again, or sign in with the account that booked it.",
        { backHref: "../student/sessions.html" }
      );
      return;
    }
    LSN.brief = brief;
    LSN.role = brief.role === "tutor" ? "tutor" : "learner";
    /* the board is drawn before Join is pressed, so its permissions are set here
       rather than at the moment the canvas is created */
    Board.canClear = LSN.role === "tutor";

    if (
      brief.state === "Ended" ||
      brief.state === "Completed" ||
      brief.state === "Cancelled" ||
      brief.state === "Declined"
    ) {
      try {
        settleFromBrief(brief);
      } catch (e) {
        /* the ended screen still works without the settlement offer */
      }
      uiEnded({
        title:
          brief.state === "Cancelled" || brief.state === "Declined"
            ? "This lesson was called off"
            : "This lesson has ended",
        text:
          brief.state === "Cancelled" || brief.state === "Declined"
            ? "Nothing was recorded and nobody was charged. Book a new time when you are ready."
            : "The room is closed, but what was covered is saved with the lesson.",
        time: brief.duration_label || "—",
        people: brief.people_total ? String(brief.people_total) : "—",
        fee: brief.fee_label || "—"
      });
      return;
    }

    /* the room opens on payment: no lobby, no camera, no join button on an
       unpaid lesson — the database would refuse the clock anyway */
    if (brief.paid === false && brief.state !== "Running") {
      lessonUnpaidState();
      return;
    }

    screenOn("lobbyScreen");
    try {
      settleBegin(brief, null);
    } catch (e) {
      /* a broken countdown must never stop the join button */
    }
    try {
      uiLobby(brief);
      uiLive(brief);
    } catch (e) {
      /* a cosmetic paint must never stop the join button from appearing */
    }
    lessonWireJoin();
    lessonWatchRoom();
    lessonStartPreview();
  } catch (err) {
    const code = err && err.code;
    if (code === 401 || code === "not_signed_in") {
      const next = encodeURIComponent(location.pathname + location.search);
      showState(
        "Sign in to join this lesson",
        "Your sign-in has expired on this device. Sign in again and the link will work.",
        {
          backLabel: "Go to sign in",
          backHref: "../signin.html?next=" + next
        }
      );
      return;
    }
    showState("The lesson could not be opened", apiErrorText(err), {
      retry: () => location.reload(),
      retryLabel: "Try again",
      backHref: "../student/sessions.html"
    });
  }
}

/* ---------- the lobby: camera and microphone, before joining ---------- */
function lessonStartPreview() {
  if (Lesson.previewPromise) return Lesson.previewPromise;
  Lesson.previewPromise = (async () => {
    Lesson.previewStarted = true;
    if (!secureContext()) {
      bannerText(
        "#lobbyBanner",
        "Camera and microphone need a secure page. Open this link over https to be seen and heard; for now you can join, watch the board and use the chat.",
        "warn"
      );
      uiChecks({ cam: false, mic: false });
      uiLobbyCamOff(true);
      return;
    }
    if (!mediaSupported()) {
      bannerText(
        "#lobbyBanner",
        "The video library did not load. Reload the page; the board and chat still work without it.",
        "warn"
      );
      return;
    }
    let result = null;
    try {
      result = await mediaAcquire(LSN.lite);
    } catch (e) {
      result = { cam: false, mic: false, error: mediaErrorText(e) };
    }
    LSN.micOn = Boolean(result && result.mic);
    LSN.camOn = Boolean(result && result.cam);
    try {
      uiChecks(result);
      uiMic(result && result.mic);
      uiCam(result && result.cam);
      uiLobbyCamOff(!(result && result.cam));
      if (result && result.cam) mediaPlayLocal(document.getElementById("selfPreview"));
    } catch (e) {
      /* cosmetic only */
    }
    if (result && result.error) bannerText("#lobbyBanner", result.error, "warn");
    try {
      uiNetCheck(navigator.onLine !== false);
    } catch (e) {}
    if (result && result.mic) lessonStartMeter();
  })();
  return Lesson.previewPromise;
}

function lessonStartMeter() {
  if (Lesson.meterStop) Lesson.meterStop();
  Lesson.meterStop = mediaMicLevel((level) => uiMicMeter(level));
}

async function lessonSetLite(on) {
  LSN.lite = Boolean(on);
  liteSave(LSN.lite);
  uiNet(UI.net);
  /* the pill is a switch now, not a label that appears out of nowhere: it is
     always there, and it says whether Lite is on */
  const litePill = document.getElementById("litePill");
  if (litePill) {
    litePill.setAttribute("aria-pressed", String(LSN.lite));
    litePill.classList.toggle("is-on", LSN.lite);
    const box = document.getElementById("liteLobby");
    if (box) box.checked = LSN.lite;
  }
  try {
    await mediaSetLite(LSN.lite);
  } catch (e) {}
  if (LSN.joined) toast(LSN.lite ? "3G Lite on: lower quality, less data" : "Full quality video");
}

/* ---------- joining ---------- */
function lessonWireJoin() {
  const btn = document.getElementById("joinBtn");
  if (!btn || btn.dataset.wired === "1") return;
  btn.dataset.wired = "1";
  btn.addEventListener("click", () => lessonJoin());
}

/* ---------- the door is paid for ----------
   The learner pays PathFinder for the slot before the room opens; the database
   refuses lesson_start() on an unpaid booking, so a join that got past this card
   would sit in a room with a clock that never starts. The brief already says
   whether the money is in, so the question is asked before a camera or a token
   is touched. */
function lessonUnpaidState() {
  const mine = LSN.role !== "tutor";
  const fee = (LSN.brief && LSN.brief.fee_label) || "";
  const backHref = mine ? "../student/sessions.html" : "../tutor/sessions.html";
  showState(
    mine ? "This lesson is not paid for yet" : "Waiting for the learner to pay",
    mine
      ? `The room opens once ${fee || "the fee"} is paid. PathFinder takes the payment and pays your tutor at the end of the week — you are not paying the tutor directly, and the tutor is not waiting on your phone.`
      : `The learner pays PathFinder before the room opens, and you are paid by the admin at the end of the week. Check again once they have — there is nothing for you to chase in the room.`,
    {
      retry: () => location.reload(),
      retryLabel: "Check again",
      backHref: backHref,
      extra: mine ? `<a class="btn btn-lime" href="../student/sessions.html">Pay ${fee || "the fee"}</a>` : ""
    }
  );
}

async function lessonJoin() {
  if (Lesson.joining || LSN.joined) return;
  if (LSN.demo) return lessonJoinDemo();
  if (LSN.brief && LSN.brief.paid === false) return lessonUnpaidState();
  Lesson.joining = true;
  const btn = document.getElementById("joinBtn");
  const original = btn ? btn.textContent : "";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Joining…";
  }
  bannerText("#lobbyBanner", "", "");

  try {
    /* media first, so a slow camera prompt does not race the token */
    await lessonStartPreview();
    const name = (document.getElementById("joinName") || {}).value;
    if (name && String(name).trim()) {
      LSN.brief.my_name = String(name).trim().slice(0, 40);
    }

    let ticket;
    try {
      ticket = await apiToken(LSN.bookingId);
    } catch (err) {
      showState("We could not check you into the room", apiErrorText(err), {
        retry: () => lessonRetry(),
        retryLabel: "Rejoin",
        backHref: "../student/sessions.html"
      });
      return;
    }

    /* the channel is the lesson; the uid is the one the server chose, and the
       channel name is derived here the same way the token function derives it */
    try {
      await mediaJoin({
        appId: ticket.appId,
        channel: "lesson-" + LSN.bookingId,
        token: ticket.token,
        uid: Number(ticket.uid)
      });
      await mediaPublish();
    } catch (err) {
      await mediaLeave().catch(() => {});
      showState("The room refused the connection", mediaErrorText(err), {
        retry: () => lessonRetry(),
        retryLabel: "Rejoin",
        backHref: "../student/sessions.html"
      });
      return;
    }

    mediaWireEvents();
    lessonWireControls();
    lessonWireInvite();

    /* history before the live channel, so a late joiner sees the board at once */
    let state = { chat: [], strokes: [], notes: "", hands: [] };
    try {
      state = await apiLessonState(LSN.bookingId);
    } catch (e) {
      /* not fatal: the room still works, the history is just not there */
    }

    try {
      boardInit({
        canClear: LSN.role === "tutor",
        onStroke: (stroke) => roomSend({ t: "stroke", s: stroke }),
        onUndraw: (ids) => roomSend({ t: "undraw", ids: ids }),
        onClear: () => {
          roomSend({ t: "clear" });
          apiBoardClear(LSN.bookingId).catch(() => {});
        }
      });
      boardLoad(state.strokes || []);
    } catch (e) {}

    try {
      if (Array.isArray(state.agenda) && state.agenda.length) agendaSet(state.agenda);
      uiChatLoad(state.chat || []);
      uiNotesSet(state.notes || "");
      const mine = (state.hands || []).find((h) => String(h.person_id) === String(LSN.brief.my_id));
      if (mine) uiHand(Boolean(mine.raised));
    } catch (e) {}

    try {
      roomJoin({
        url: API.url,
        key: API.key,
        jwt: API.jwt,
        channel: "lesson:" + LSN.bookingId,
        me: { id: LSN.brief.my_id, name: LSN.brief.my_name, role: LSN.role },
        on: lessonRoomHandlers()
      });
      /* presence is the people list: paint it now, then let syncs update it */
      roomPeopleChanged();
    } catch (e) {
      toast("Chat and the shared board are offline. Video still works.");
    }

    LSN.joined = true;
    LSN.joinedAt = Date.now();
    uiPeople(LSN.people || []);
    screenOn("liveScreen");
    lessonWireLobbyControls();
    lessonRestoreView();
    /* every session is a timed call: the first person in starts the clock */
    try {
      const started = await apiStart(LSN.bookingId);
      if (started && started.started_at) Settle.startedAt = Date.parse(started.started_at);
      if (started && started.minutes) Settle.minutes = Number(started.minutes);
      if (started && started.extra_minutes !== undefined) Settle.extra = Number(started.extra_minutes);
      Settle.skew = 0;
      settleRecompute();
      settleJoined();
      settleApplyTimer(state && state.timer ? state.timer : null);
    } catch (e) {
      /* the database refused to start an unpaid lesson: say so, do not pretend
         the clock is running */
      const why = String((e && e.message) || "");
      if (/not been paid/i.test(why)) {
        await mediaLeave().catch(() => {});
        try {
          roomLeave();
        } catch (_) {}
        LSN.joined = false;
        lessonUnpaidState();
        return;
      }
      settleJoined();
    }
    try {
      uiLive(LSN.brief);
      uiPane("chat");
      uiRoomAgenda();
      uiVideo(Media.tileList());
      uiNet("CONNECTED");
      uiHand(LSN.handRaised);
      uiMic(LSN.micOn);
      uiCam(LSN.camOn);
    } catch (e) {
      /* cosmetic */
    }
    boardResize();
    lessonStartClock();
    lessonStartBoardSave();
    lessonScheduleRenew(ticket.expires_in);
    lessonMarkRunning();
  } catch (err) {
    showState("The lesson could not start", mediaErrorText(err), {
      retry: () => lessonRetry(),
      retryLabel: "Rejoin",
      backHref: "../student/sessions.html"
    });
  } finally {
    Lesson.joining = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = original || "Join session";
    }
  }
}

/* The demo call: the same screens, without a channel.
   There is no token to fetch and no channel to join — a room is a server
   channel, and the server only mints a token for a signed-in person. So the
   camera, the board, the notes, the chat and the clock all run here, and the
   page says whose company is missing. */
async function lessonJoinDemo() {
  if (Lesson.joining || LSN.joined) return;
  Lesson.joining = true;
  const btn = document.getElementById("joinBtn");
  const original = btn ? btn.textContent : "";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Joining…";
  }
  try {
    /* the sample never asks for a camera: its two people are photographs */
    if (!LSN.sample) await lessonStartPreview();
    const name = (document.getElementById("joinName") || {}).value;
    if (name && String(name).trim()) LSN.brief.my_name = String(name).trim().slice(0, 40);

    try {
      boardInit({
        canClear: LSN.role === "tutor",
        onStroke: (stroke) => roomSend({ t: "stroke", s: stroke }),
        onUndraw: (ids) => roomSend({ t: "undraw", ids: ids }),
        onClear: () => roomSend({ t: "clear" })
      });
      boardLoad([]);
    } catch (e) {}
    try {
      uiChatLoad([]);
      uiNotesSet("");
      if (LSN.sample) sampleDress(LSN.brief);
    } catch (e) {}

    /* two tabs on one device are two people: the same room code, with the
       browser carrying it instead of the server */
    roomJoin({
      local: true,
      channel: "lesson:" + LSN.bookingId,
      me: { id: LSN.brief.my_id, name: LSN.brief.my_name || "You", role: LSN.role },
      on: lessonRoomHandlers()
    });

    lessonWireControls();
    lessonWireInvite();

    LSN.joined = true;
    LSN.joinedAt = Date.now();
    uiPeople(LSN.people || []);
    screenOn("liveScreen");
    lessonWireLobbyControls();
    lessonRestoreView();

    /* the clock is the local one: it starts on joining, exactly as the real one
       does, so the countdown and the fee behave the same way tonight and later */
    try {
      Settle.demo = true;
      Settle.rate = Math.max(0, Math.round(Number(LSN.brief.rate_kes) || 0));
      Settle.minutes = Math.max(15, Math.round(Number(LSN.brief.minutes) || 60));
      Settle.extra = Math.max(0, Math.round(Number(LSN.brief.extra_minutes) || 0));
      settleSetStart(Date.now());
      if (LSN.sample) sampleClock();
      settleRecompute();
      settleJoined();
    } catch (e) {
      settleJoined();
    }

    try {
      uiLive(LSN.brief);
      uiPane("chat");
      uiRoomAgenda();
      uiVideo(Media.tileList());
      uiNet("CONNECTED");
      if (!LSN.sample) {
        /* two pieces of copy assume a second person; in this room there is none */
        setText("#boardHint", "Draw here — in a real call you both see the same board.");
        const composer = document.getElementById("chatInput");
        if (composer) {
          composer.placeholder = "Message (demo — only you)";
          composer.setAttribute("aria-label", "Message (demo — only you)");
        }
      }
      uiHand(LSN.handRaised);
      uiMic(LSN.micOn);
      uiCam(LSN.camOn);
    } catch (e) {}
    boardResize();
    lessonStartClock();
    if (!LSN.sample) toast("Demo call — only you are in this room. Nothing is recorded, sent or charged.");
  } catch (err) {
    showState("The demo call could not start", mediaErrorText(err), {
      retry: () => lessonRetry(),
      retryLabel: "Try again",
      backHref: "../student/sessions.html"
    });
  } finally {
    Lesson.joining = false;
    if (btn) {
      btn.disabled = false;
      btn.textContent = original || "Join session";
    }
  }
}

/* Rejoin from a state card: back to the lobby with fresh media. */
function lessonRetry() {
  if (LSN.joined) return;
  screenOn("lobbyScreen");
  lessonStartPreview().then(() => lessonJoin());
}

/* The clock moves through lesson_start(), which both people may call and which
   quietly turns a request into a running lesson. This stays as a fallback for
   an older database that has not run the settlement migration yet. */
function lessonMarkRunning() {
  if (LSN.demo || !LSN.brief || LSN.brief.state !== "Confirmed") return;
  if (LSN.brief.paid === false) return;
  if (Settle.startedAt) return;
  apiMoveLesson(LSN.bookingId, "Running").catch(() => {});
}

/* ---------- the realtime handlers ---------- */
function lessonRoomHandlers() {
  return {
    status: (status) => {
      uiNet(status);
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") toast("Reconnecting the chat…", "warn");
    },
    resync: async () => {
      try {
        const state = await apiLessonState(LSN.bookingId);
        (state.chat || []).forEach((m) => uiChatAdd(m));
        (state.strokes || []).forEach((s) => boardUpsert(s, true));
        boardRepaint();
        uiNotesSet(state.notes || "");
      } catch (e) {}
    },
    chat: (p) => {
      uiChatAdd({ id: p.id, name: p.name, body: p.body, from_id: p.from });
    },
    stroke: (p) => boardUpsert(p.s, true),
    undraw: (p) => boardUndraw(p.ids),
    agenda: (p) => uiAgendaTick(Number(p.i), Boolean(p.done)),
    /* the tutor edited the list: the room and the lobby follow */
    agenda_set: (p) => {
      agendaApplyRemote(p.items || []);
      toast("Your tutor updated the agenda");
    },
    clear: () => {
      if (LSN.role === "tutor") return;
      boardClear(false);
      toast("The board was cleared by the tutor");
    },
    hand: (p) => {
      handPaint(p.from, p.name, p.raised);
      if (p.raised) toast((p.name || "Someone") + " raised a hand");
    },
    notes: (p) => {
      const box = document.getElementById("notesBox");
      if (box && document.activeElement === box) return;
      uiNotesSet(p.body || "");
      uiNotesState("Notes updated by " + (p.name || "someone"), "ok");
    },
    people: (people) => {
      uiPeople(people);
      uiVideo(Media.tileList());
    },
    /* Ask 2: somebody pressed Mute on this person. Two levels, both honest:
       a tutor's mute (force) turns this device's microphone off at the source,
       so the room really stops hearing you; anyone's mute is applied on the
       other side by their own mediaMuteRemote() against the remote track. */
    mute: (p) => {
      const b = LSN.brief || {};
      const myId = String(b.my_id || "");
      const myName = String(b.my_name || "").trim().toLowerCase();
      const mine =
        (p.to && myId && String(p.to) === myId) ||
        (!p.to && p.toName && myName && String(p.toName).trim().toLowerCase() === myName);
      if (!mine) return;
      if (p.on && p.force) {
        LSN.remoteMuted = true;
        if (LSN.micOn) {
          LSN.micOn = false;
          Promise.resolve(typeof mediaSetMic === "function" ? mediaSetMic(false) : null).catch(() => {});
          uiMic(false);
        }
        toast((p.by || "The tutor") + " muted your microphone", "warn");
      } else if (!p.on) {
        LSN.remoteMuted = false;
        toast("You can speak again");
      }
    },
    ended: () => lessonOtherEnded(),
    extend: (p) => settleOnEvent(p),
    settle: (p) => settleOnEvent(p)
  };
}

function handPaint(personId, name, raised) {
  UI.handPeople[personId] = { name, raised };
  $$("#tileBox .lsn-tile").forEach((tile) => {
    const isSelf = tile.dataset.key === "self";
    if (isSelf && String(personId) === String(LSN.brief.my_id)) tile.classList.toggle("is-hand", Boolean(raised));
  });
  if (raised && LSN.role === "tutor") uiPeople(Room.on.people ? roomPeople() : LSN.people);
}

function lessonOtherEnded() {
  if (Lesson.ended) return;
  Lesson.ended = true;
  const mins = LSN.joinedAt ? (Date.now() - LSN.joinedAt) / 60000 : 0;
  lessonTeardown();
  uiEnded({
    title: "The tutor ended the lesson",
    text: "The room is closed for everyone. Your notes and the board are saved with this lesson.",
    time: fmtDuration(mins),
    people: LSN.demo ? "1 (demo)" : String(LSN.people.length || 2),
    fee: (LSN.brief && LSN.brief.fee_label) || "—"
  });
  settleRefresh();
}

/* ---------- controls ---------- */
/* One microphone, one camera, two sets of buttons (the lobby preview and the
   room's control bar). They used to be wired separately, which is how the lobby's
   buttons ended up doing nothing: the handler only ever knew the room's ids. */
async function lessonToggleMic() {
  const next = !LSN.micOn;
  if (LSN.sample) {
    LSN.micOn = next;
    uiMic(next);
    return true;
  }
  if (!Media.mic) {
    toast("There is no microphone on this device — you can still listen and chat.", "warn");
    return false;
  }
  const ok = await mediaSetMic(next);
  if (!ok) {
    toast("The microphone could not be switched", "warn");
    return false;
  }
  LSN.micOn = next;
  uiMic(next);
  if (next && typeof mediaMicLevel === "function" && !Lesson.meterStop) lessonStartMeter();
  return true;
}

/* ---------- muting another person (Ask 2) ----------
   The mute button in the People list. It does the thing a person expects —
   that participant is silent in your ears — and, when a tutor presses it, it
   also turns their microphone off at their end over the room broadcast.
   Channel mode has no server-side mute (the SDK's muteRemote() is P2P-only), so
   this is the only mechanism that exists; the toast says exactly which half
   happened rather than claiming more. */
async function lessonMutePerson(id, name, on) {
  const who = String(name || "This person");
  UI.muted = UI.muted || {};
  UI.muted[who] = Boolean(on);
  let local = false;
  try {
    if (typeof mediaMuteRemote === "function") local = await mediaMuteRemote(who, Boolean(on), id);
  } catch (e) {
    local = false;
  }
  const tutor = LSN.role === "tutor";
  roomSend({ t: "mute", to: id || "", toName: who, on: Boolean(on), force: tutor, by: (LSN.brief && LSN.brief.my_name) || "" });
  uiPeople(LSN.people || []);
  if (on) {
    if (tutor) toast(who + " is muted — their microphone is off for this room");
    else if (local) toast(who + " is muted for you");
    else toast(who + " has been asked to mute", "warn");
  } else {
    toast(who + " can be heard again");
  }
  return local;
}

async function lessonToggleCam() {
  const next = !LSN.camOn;
  if (LSN.sample) {
    LSN.camOn = next;
    uiCam(next);
    uiLobbyCamOff(true);
    uiVideo(Media.tileList());
    return true;
  }
  if (!Media.cam) {
    toast("There is no camera on this device — you can still be heard and see the board.", "warn");
    return false;
  }
  const ok = await mediaSetCam(next);
  if (!ok) {
    toast("The camera could not be switched", "warn");
    return false;
  }
  LSN.camOn = next;
  uiCam(next);
  uiVideo(Media.tileList());
  return true;
}

/* the lobby's own buttons: wired at boot, so they work before joining */
function lessonWireLobbyControls() {
  const wire = (sel, fn) => {
    const el = document.getElementById(sel);
    if (!el || el.dataset.wired === "1") return;
    el.dataset.wired = "1";
    el.addEventListener("click", fn);
  };
  wire("selfMicBtn", () => lessonToggleMic());
  wire("selfCamBtn", () => lessonToggleCam());
  /* Lobby-4: leaving the lobby must switch the camera and microphone off, not
     just navigate away and leave the browser's recording light on. */
  wire("lobbyBack", async () => {
    if (Lesson.meterStop) {
      try { Lesson.meterStop(); } catch (e) {}
      Lesson.meterStop = null;
    }
    await mediaLeave();
    Lesson.previewPromise = null;
    Lesson.previewStarted = false;
  });
  wire("inviteBtn", () => lessonCopyInvite());
  wire("ctlPanel", () => lessonTogglePanel());
  wire("panelClose", () => lessonTogglePanel(false));
  wire("boardToVideo", () => lessonSetView(lessonWide() ? "split" : "gallery"));
  document.querySelectorAll("#viewSwitch [data-view]").forEach((btn) => {
    if (btn.dataset.wired === "1") return;
    btn.dataset.wired = "1";
    btn.addEventListener("click", () => lessonSetView(btn.dataset.view));
  });
  lessonWireAgenda();
}

/* ---------- the agenda editor ----------
   Two ways in (the lobby row and the room's Agenda column), one sheet, one save.
   Wired once; the buttons stay hidden for everyone but the tutor. */
function lessonWireAgenda() {
  const wire = (sel, fn) => {
    const el = document.getElementById(sel);
    if (!el || el.dataset.wired === "1") return;
    el.dataset.wired = "1";
    el.addEventListener("click", fn);
  };
  wire("agendaEditBtn", () => agendaOpenEditor());
  wire("liveAgendaEdit", () => agendaOpenEditor());
  wire("agendaSave", () => agendaPickedSaved());
  wire("agendaClose", () => agendaCloseEditor());
  wire("agendaCancel", () => agendaCloseEditor());
  const modal = document.getElementById("agendaModal");
  if (modal && modal.dataset.wired !== "1") {
    modal.dataset.wired = "1";
    modal.addEventListener("click", (ev) => {
      if (ev.target === modal) agendaCloseEditor();
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && !modal.hidden) agendaCloseEditor();
    });
  }
}

/* ---------- group lessons ----------
   A tutor may bring more than one learner into the same room. The seats live on
   the booking, so the lobby, the header count and the People tab all read the
   same number, and the link is the invitation: whoever opens it lands in this
   lesson. */
function lessonGuests() {
  return Array.isArray(LSN.brief && LSN.brief.guests) ? LSN.brief.guests : [];
}
function lessonGuestNames() {
  const st = typeof demoState === "function" ? demoState() : {};
  const mine = (st.bookings || []).find((b) => String(b.id) === String(LSN.bookingId)) || {};
  const out = [];
  (Array.isArray(mine.guests) ? mine.guests : []).forEach((g) => {
    const name = typeof g === "string" ? g : g && g.name;
    if (name) out.push(name);
  });
  return out;
}
function lessonAddGuest(name) {
  const clean = String(name || "")
    .trim()
    .slice(0, 40);
  if (clean.length < 2) return false;
  try {
    const st = demoState();
    st.bookings = Array.isArray(st.bookings) ? st.bookings : [];
    let b = st.bookings.find((x) => String(x.id) === String(LSN.bookingId));
    if (!b) {
      st.bookings.push({ id: LSN.bookingId, subject: (LSN.brief && LSN.brief.subject) || "Group lesson", guests: [] });
      b = st.bookings[st.bookings.length - 1];
    }
    b.guests = Array.isArray(b.guests) ? b.guests : [];
    if (!b.guests.some((g) => (typeof g === "string" ? g : g.name) === clean)) b.guests.push({ name: clean });
    localStorage.setItem("pf-state-v1", JSON.stringify(st));
  } catch (e) {
    return false;
  }
  LSN.brief.guests = lessonGuestNames().map((n) => ({ name: n }));
  LSN.brief.group = LSN.brief.guests.length > 0;
  LSN.brief.people_total = 2 + LSN.brief.guests.length;
  uiLobby(LSN.brief);
  uiPeople(LSN.people || []);
  return true;
}
function lessonInviteModal() {
  const modal = document.getElementById("inviteModal");
  if (!modal) return;
  const list = document.getElementById("inviteList");
  const already = lessonGuestNames();
  setHTML(list, already.length ? "Already invited: " + esc(already.join(", ")) : "");
  setText("#inviteTitle", already.length ? "Invite another student" : "Invite a student");
  modal.hidden = false;
  const input = document.getElementById("guestName");
  if (input) {
    input.value = "";
    input.focus();
  }
}
function lessonInviteClose() {
  const modal = document.getElementById("inviteModal");
  if (modal) modal.hidden = true;
}
function lessonInviteAdd() {
  const input = document.getElementById("guestName");
  if (!lessonAddGuest(input && input.value)) {
    toast("Type the student's name first", "warn");
    return false;
  }
  lessonInviteClose();
  toast("Student added — send them the lesson link to join this room");
  return true;
}

function lessonWireInvite() {
  const box = document.getElementById("inviteBox");
  const btn = document.getElementById("inviteStudentBtn");
  if (!box) return;
  /* only the tutor hands out seats */
  const tutor = Boolean(LSN.brief && LSN.brief.role === "tutor");
  box.hidden = !tutor;
  if (!tutor) return;
  setText(
    "#inviteHint",
    LSN.brief.group
      ? "Group lesson — everyone you invited is in this same room."
      : "Invite a classmate and the same board and call open for them."
  );
  if (btn && btn.dataset.wired !== "1") {
    btn.dataset.wired = "1";
    btn.addEventListener("click", () => lessonInviteModal());
  }
  const go = document.getElementById("guestGo");
  if (go && go.dataset.wired !== "1") {
    go.dataset.wired = "1";
    go.addEventListener("click", () => lessonInviteAdd());
  }
  ["inviteClose", "inviteCancel"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el || el.dataset.wired === "1") return;
    el.dataset.wired = "1";
    el.addEventListener("click", () => lessonInviteClose());
  });
  const modal = document.getElementById("inviteModal");
  if (modal && modal.dataset.wired !== "1") {
    modal.dataset.wired = "1";
    modal.addEventListener("click", (ev) => {
      if (ev.target === modal) lessonInviteClose();
    });
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && !modal.hidden) lessonInviteClose();
    });
  }
  const input = document.getElementById("guestName");
  if (input && input.dataset.wired !== "1") {
    input.dataset.wired = "1";
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") lessonInviteAdd();
    });
  }
}

function lessonWireControls() {
  /* Call-14: screen sharing needs getDisplayMedia, which phones do not have.
     Never offer a button that can only produce an error. */
  const share = document.getElementById("ctlShare");
  const canShare =
    typeof navigator !== "undefined" &&
    navigator.mediaDevices &&
    typeof navigator.mediaDevices.getDisplayMedia === "function" &&
    !(typeof window.matchMedia === "function" && window.matchMedia("(max-width: 640px)").matches);
  if (share) share.hidden = !canShare;
  const wire = (sel, fn) => {
    const el = document.getElementById(sel);
    if (!el || el.dataset.wired === "1") return;
    el.dataset.wired = "1";
    el.addEventListener("click", fn);
  };

  wire("ctlMic", () => lessonToggleMic());
  wire("ctlCam", () => lessonToggleCam());

  wire("ctlHand", () => {
    const next = !LSN.handRaised;
    uiHand(next);
    roomSetHand(next);
    roomSend({ t: "hand", name: LSN.brief.my_name, raised: next });
    if (!LSN.demo)
      apiSetHand(LSN.bookingId, next).catch((e) =>
        toast("The other side may not see the hand: " + apiWhy(e, "it did not reach the server."), "warn")
      );
  });

  wire("ctlShare", async () => {
    const btn = document.getElementById("ctlShare");
    try {
      if (Media.sharing) {
        await mediaShareStop();
        if (btn) btn.classList.remove("is-off");
        toast("Screen sharing stopped");
      } else {
        await mediaShareStart();
        if (btn) btn.classList.add("is-off");
        toast("You are sharing your screen");
      }
    } catch (err) {
      toast("Screen sharing did not start on this device", "warn");
    }
  });

  wire("ctlLeave", () => lessonLeave());

  wire("chatSend", () => lessonSendChat());
  const input = document.getElementById("chatInput");
  if (input && input.dataset.wired !== "1") {
    input.dataset.wired = "1";
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        lessonSendChat();
      }
    });
  }

  const notes = document.getElementById("notesBox");
  if (notes && notes.dataset.wired !== "1") {
    notes.dataset.wired = "1";
    notes.addEventListener("input", () => {
      uiNotesState("Saving…");
      if (Lesson.notesTimer) clearTimeout(Lesson.notesTimer);
      Lesson.notesTimer = setTimeout(() => {
        const body = notes.value;
        if (LSN.demo) {
          uiNotesState("Kept on this device (demo)", "ok");
        } else {
          apiSaveNotes(LSN.bookingId, body)
            .then(() => uiNotesState("Saved just now", "ok"))
            .catch((e) =>
              uiNotesState("Not saved — " + apiWhy(e, "the notes are kept on this screen."), "bad")
            );
        }
        roomSend({ t: "notes", name: LSN.brief.my_name, body });
      }, 800);
    });
  }
}

function lessonSendChat() {
  const input = document.getElementById("chatInput");
  if (!input) return;
  const body = String(input.value || "").trim();
  if (!body || Lesson.chatSending) return;
  Lesson.chatSending = true;
  input.value = "";
  const mine = {
    id: uid("m"),
    name: LSN.brief.my_name || "You",
    body,
    from_id: LSN.brief.my_id
  };
  uiChatAdd(mine);
  roomSend({ id: mine.id, t: "chat", name: mine.name, body });
  if (LSN.demo) {
    Lesson.chatSending = false;
    return;
  }
  apiSendChat(LSN.bookingId, body)
    .then(() => uiChatSent(mine.id))
    .catch((e) => {
      /* Say what the server said. "That message did not reach the server" was true
         and useless: six under-age-shaped causes produced that one sentence, and
         the person could not tell a lost connection from a rule they broke. */
      uiChatUnsent(mine.id);
      toast(apiWhy(e, "That message did not reach the server.") + " It is on this screen only.", "warn");
    })
    .finally(() => {
      Lesson.chatSending = false;
    });
}

function lessonWireShell() {
  const tabs = [
    ["#tabAgenda", "agenda"],
    ["#tabNotes", "notes"],
    ["#tabChat", "chat"]
  ];
  tabs.forEach(([sel, key]) => on(sel, "click", () => uiPane(key)));
  /* on a phone the column is a sheet: a tap on the dimmed room puts it away */
  on("#fcSide", "click", (ev) => {
    if (ev.target === document.getElementById("fcSide")) lessonTogglePanel(false);
  });
  on("#stateRetry", "click", (ev) => {
    if (!document.getElementById("stateRetry").onclick) ev.preventDefault();
  });
  window.addEventListener("beforeunload", () => {
    lessonTeardown(true);
  });
}

function mediaWireEvents() {
  Media.on.tiles = () => uiVideo(Media.tileList());
  Media.on.net = (state) => uiNet(state);
  Media.on.renew = () => lessonRenew();
  Media.on.people = () => uiVideo(Media.tileList());
}

/* ---------- the clock and the token ---------- */
/* The tutor's board is written every half minute, so a closed tab or a dead
   battery costs at most thirty seconds of drawing, not the lesson. */
function lessonStartBoardSave() {
  if (LSN.boardTimer) clearInterval(LSN.boardTimer);
  LSN.boardTimer = setInterval(() => {
    if (LSN.role !== "tutor" || !LSN.joined || LSN.demo) return;
    if (Board.strokes.length === LSN.boardSavedAt) return;
    const count = Board.strokes.length;
    apiBoardSave(LSN.bookingId, Board.strokes)
      .then(() => {
        LSN.boardSavedAt = count;
      })
      .catch(() => {});
  }, 25000);
}

function lessonStartClock() {
  /* the room's clock is the countdown in settle.js, not a stopwatch: a learner
     paying for an hour should see the hour running out */
  if (LSN.clockTimer) clearInterval(LSN.clockTimer);
  LSN.clockTimer = 0;
  try {
    settleStartClock();
  } catch (e) {}
}

function lessonScheduleRenew(expiresIn) {
  const seconds = Number(expiresIn) > 0 ? Number(expiresIn) : 3600;
  const at = Math.max(60, seconds - 300);
  if (LSN.renewTimer) clearTimeout(LSN.renewTimer);
  LSN.renewTimer = setTimeout(lessonRenew, at * 1000);
}

async function lessonRenew() {
  if (LSN.demo || !LSN.joined || !Media.client) return;
  try {
    const ticket = await apiToken(LSN.bookingId);
    await Media.client.renewToken(ticket.token);
    lessonScheduleRenew(ticket.expires_in);
  } catch (e) {
    toast("The connection pass could not be renewed. If the video stops, leave and rejoin.", "warn");
  }
}

/* ---------- leaving ---------- */
/* Call-16: a browser confirm() cannot be styled, is blocked in some embedded
   browsers, and has no place in the room's own visual language. */
async function lessonConfirm(message, yesLabel) {
  if (typeof LiveUI !== "undefined" && typeof LiveUI.confirmSheet === "function")
    return LiveUI.confirmSheet(message, yesLabel || "Yes");
  return typeof window.confirm !== "function" || window.confirm(message);
}
/* End → "Finish and settle?". One card, one box, one button: it stops the clock
   for both people, prices the time used, and signs this side of the fee. Leaving
   without finishing — to change rooms, to fix the Wi-Fi — is the back arrow. */
async function lessonLeave() {
  if (LSN.leaving) return;
  if (!(await settleAsk())) return;

  LSN.leaving = true;
  const isTutor = LSN.role === "tutor";
  const mins = LSN.joinedAt ? (Date.now() - LSN.joinedAt) / 60000 : 0;
  const people = String(Math.max(1, (LSN.people || []).length));

  if (!LSN.demo && isTutor) {
    try {
      await apiBoardSave(LSN.bookingId, Board.strokes);
    } catch (e) {}
  }
  let signed = false;
  try {
    signed = await settleFinishSigned();
  } catch (e) {
    toast("The lesson ended here, but the record could not be updated. Refresh your sessions to check.", "warn");
  }
  roomSend({ t: isTutor ? "ended" : "settle" });

  const fee = Settle.amount ? stKes(Settle.amount) : (LSN.brief && LSN.brief.fee_label) || "—";
  const used = Settle.billed ? fmtDuration(Settle.billed) : fmtDuration(mins);
  lessonTeardown();
  uiEnded({
    title: "You ended the lesson",
    text: signed
      ? "The clock is stopped and your side of the fee is signed. The board and the notes are saved with this lesson."
      : "The clock is stopped. The board and the notes are saved with this lesson, and the fee is on your sessions page.",
    time: used,
    people: people,
    fee: fee
  });
  settleEndedOffer();
}

function lessonTeardown(sync) {
  if (LSN.clockTimer) clearInterval(LSN.clockTimer);
  try {
    settleTeardown();
  } catch (e) {}
  if (LSN.renewTimer) clearTimeout(LSN.renewTimer);
  if (LSN.boardTimer) clearInterval(LSN.boardTimer);
  if (Lesson.notesTimer) clearTimeout(Lesson.notesTimer);
  if (Lesson.meterStop) Lesson.meterStop();
  LSN.clockTimer = 0;
  LSN.renewTimer = 0;
  LSN.boardTimer = 0;
  Lesson.meterStop = null;

  /* A page that is going away cannot wait for a request, so this one is
     fire-and-forget and only on the unload path. The leave button has already
     awaited its own save. */
  if (sync && !LSN.demo && LSN.role === "tutor" && LSN.joined && Board.strokes && Board.strokes.length) {
    apiBoardSave(LSN.bookingId, Board.strokes).catch(() => {});
  }

  mediaLeave().catch(() => {});

  if (LSN.sample) sampleOtherLeaves();
  try {
    roomLeave();
  } catch (e) {}
  LSN.joined = false;
  LSN.joinedAt = 0;
  Media.on = {};
}

/* ---------- go ---------- */
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", lessonBoot);
} else {
  lessonBoot();
}
