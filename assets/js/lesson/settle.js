/* ============================================================
   Live lesson — the clock and the settlement.

   A lesson is a timed call. This file owns the two things that follow from
   that, and nothing else:

     1. THE CLOCK. The lesson starts when the first person joins, and the
        database stamps that moment. The countdown on screen is only a reading
        of (started_at + minutes + extensions), corrected for the difference
        between the phone's clock and the server's, so two phones in two houses
        show the same seconds.

        At 00:00 nobody is cut off. Both people see two choices: extend by
        fifteen minutes, or finish and settle. If neither picks in ten minutes
        the settlement opens on its own, because a room left open is a bill
        left open.

     2. THE SETTLEMENT. Finishing stops the clock and prices the lesson with
        pf_session_fee() on the server. Both people then read the same figure
        and sign the same figure. When the second signature lands, the amount is
        pinned to the booking — and only then does the learner's payment page
        charge it. Signing never takes money; it records what was agreed.

   Everything here degrades to a sentence. A failed network call says so, keeps
   the video running, and leaves the button ready to press again.
   ============================================================ */

const Settle = {
  /* clock */
  /* true in the demo call: the clock and the fee are local, and no request leaves
     the device — see lessonJoinDemo() */
  startedAt: 0, // ms, from the server, corrected for skew
  endsAt: 0,
  minutes: 60,
  extra: 0,
  skew: 0, // server time minus this device's time
  state: "wait", // wait | running | over | settling | agreed
  ticker: 0,
  autoTimer: 0,
  autoOpened: false,
  demo: false,

  /* settlement */
  open: false,
  settlement: null,
  amount: 0,
  billed: 0,
  rate: 0,
  tutorSignedAt: 0,
  learnerSignedAt: 0,
  agreedAt: 0,
  signing: false,
  pad: null,
  chatWarned: false,

  /* the extension both sides use */
  step: 15,
  autoOpenAfterMs: 10 * 60 * 1000
};

/* ---------- small helpers, kept local so this file stands alone ---------- */
function stText(sel, text) {
  const el = typeof sel === "string" ? document.getElementById(sel.replace(/^#/, "")) : sel;
  if (el) el.textContent = String(text == null ? "" : text);
}

function stHTML(sel, html) {
  const el = document.getElementById(sel);
  if (el) el.innerHTML = html;
}

function stShow(sel, shown) {
  const el = document.getElementById(sel);
  if (el) el.hidden = !shown;
  return el;
}

function stKes(n) {
  const value = Math.max(0, Math.round(Number(n) || 0));
  return "KSh " + value.toLocaleString("en-KE");
}

/* "Waiting for Mr. to sign" — a title is not a first name */
function stFirst(name) {
  const parts = String(name || "").trim().split(/\s+/);
  return /^(mr|mrs|ms|miss|dr|mwalimu)\.?$/i.test(parts[0]) && parts.length > 1
    ? parts[0] + " " + parts[parts.length - 1]
    : parts[0] || "the other person";
}

function stClock(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ":" + (s < 10 ? "0" + s : String(s));
}

function stTime(ms) {
  try {
    return new Date(Number(ms)).toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit" });
  } catch (e) {
    return "";
  }
}

/* ---------- the app's own copy of the booking ----------
   The rest of the site reads its sessions from localStorage (pf-state-v1), and
   the room talks to the database directly. Without this bridge the learner's
   sessions page would still believe the lesson had never started, and would
   price it as a whole slot. So the room writes down what happened. */
function settleLocalBooking(edit) {
  let state;
  try {
    state = JSON.parse(localStorage.getItem("pf-state-v1") || "null");
  } catch (e) {
    return false;
  }
  if (!state || !Array.isArray(state.bookings)) return false;
  const b = state.bookings.find((x) => String(x.id) === String(LSN.bookingId));
  if (!b) return false;
  edit(b);
  try {
    localStorage.setItem("pf-state-v1", JSON.stringify(state));
  } catch (e) {
    return false;
  }
  return true;
}

/* ---------- begin ---------- */
function settleBegin(brief, state) {
  if (!brief) return;
  Settle.minutes = Math.min(240, Math.max(15, Math.round(Number(brief.minutes) || 60)));
  Settle.extra = Math.max(0, Math.round(Number(brief.extra_minutes) || 0));
  Settle.rate = Math.max(0, Math.round(Number(brief.rate_kes) || 0));
  settleSkewFrom(brief.server_now);
  if (brief.started_at) settleSetStart(Date.parse(brief.started_at));
  if (brief.settlement) settleRead(brief.settlement);
  if (state && state.timer) settleApplyTimer(state.timer);

  stWire("extendBtn", () => settleExtend());
  stWire("settleBtn", () => lessonLeave());
  stWire("settleClose", () => settleClose());
  const modal = document.getElementById("settleModal");
  if (modal) {
    modal.addEventListener("click", (ev) => {
      if (ev.target === modal) settleClose();
    });
  }
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && Settle.open) settleClose();
  });
  window.addEventListener("resize", () => settlePadResize());

  settlePaintClock();
}

function stWire(id, fn) {
  const el = document.getElementById(id);
  if (!el || el.dataset.wired === "1") return;
  el.dataset.wired = "1";
  el.addEventListener("click", (ev) => {
    ev.preventDefault();
    fn();
  });
}

/* The phone's clock is not the server's clock. One offset, taken from every
   server answer that carries the time, is enough to keep them together. */
function settleSkewFrom(serverNow) {
  const t = serverNow ? Date.parse(serverNow) : NaN;
  if (!Number.isFinite(t)) return;
  const skew = t - Date.now();
  if (Math.abs(skew) < 120000) Settle.skew = skew;
}

function settleNow() {
  return Date.now() + Settle.skew;
}

function settleSetStart(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return;
  Settle.startedAt = ms;
  settleRecompute();
}

function settleRecompute() {
  if (!Settle.startedAt) {
    Settle.endsAt = 0;
    return;
  }
  Settle.endsAt = Settle.startedAt + (Settle.minutes + Settle.extra) * 60000;
}

function settleApplyTimer(timer) {
  if (!timer || typeof timer !== "object") return;
  settleSkewFrom(timer.server_now);
  Settle.minutes = Math.max(15, Math.round(Number(timer.minutes) || Settle.minutes));
  Settle.extra = Math.max(0, Math.round(Number(timer.extra_minutes) || 0));
  if (timer.started_at) settleSetStart(Date.parse(timer.started_at));
  else settleRecompute();
  if (timer.ended_at && timer.state === "Ended") settleStop();
  settlePaintClock();
}

/* ---------- the clock ---------- */
function settleStartClock() {
  if (Settle.ticker) clearInterval(Settle.ticker);
  Settle.ticker = setInterval(settleTick, 1000);
  settleTick();
}

function settleTick() {
  if (!Settle.startedAt) {
    settlePaintClock();
    return;
  }
  const left = Settle.endsAt - settleNow();
  if (left <= 0 && Settle.state !== "settling" && Settle.state !== "agreed") {
    if (Settle.state !== "over") settleTimeUp();
  } else if (left > 0 && Settle.state === "over") {
    /* somebody extended: the bar goes away and the clock comes back */
    Settle.state = "running";
    stShow("timeBar", false);
    if (Settle.autoTimer) clearTimeout(Settle.autoTimer);
    Settle.autoTimer = 0;
    Settle.autoOpened = false;
    settlePaintClock();
    return;
  }
  settlePaintClock();
}

function settlePaintClock() {
  const el = document.getElementById("lessonClock");
  if (!el) return;
  const value = document.getElementById("clockValue");
  const label = document.getElementById("clockLabel");
  let state = "wait";
  let text = "—:—";
  let note = "Not started";

  if (!Settle.startedAt) {
    state = "wait";
    note = LSN.joined ? "Starting…" : "Not started";
  } else if (Settle.state === "settling") {
    state = "settling";
    text = stClock(Math.max(0, Settle.endsAt - Settle.startedAt));
    note = "Time used";
  } else if (Settle.state === "agreed") {
    state = "agreed";
    text = stClock(Math.max(0, Settle.endsAt - Settle.startedAt));
    note = "Agreed";
  } else {
    const left = Settle.endsAt - settleNow();
    if (left > 0) {
      state = left <= 5 * 60000 ? "warn" : "running";
      text = stClock(left);
      note = "Left";
    } else {
      state = "over";
      text = "+" + stClock(-left);
      note = "over";
    }
  }

  if (value) value.textContent = text;
  if (label) label.textContent = note;
  el.dataset.state = state;

  /* the same reading, over the picture: this is the one people look at */
  const big = document.getElementById("stageClock");
  if (big) {
    const bv = document.getElementById("stageClockValue");
    const bl = document.getElementById("stageClockLabel");
    const bar = document.getElementById("stageClockBar");
    if (bv) bv.textContent = text;
    if (bl) bl.textContent = note;
    if (big.dataset.state !== state) big.dataset.state = state;
    if (bar) {
      const total = Math.max(1, (Settle.endsAt || 0) - (Settle.startedAt || 0));
      const left = Math.max(0, (Settle.endsAt || 0) - settleNow());
      const used = Settle.startedAt ? Math.min(100, Math.max(0, Math.round((1 - left / total) * 100))) : 0;
      bar.style.width = used + "%";
    }
  }
}

function settleTimeUp() {
  Settle.state = "over";
  stShow("timeBar", true);
  stText("timeBarTitle", "Time is up");
  stText(
    "timeBarText",
    "If you both still have something to finish, add fifteen minutes. Otherwise finish here and agree the fee."
  );
  if (!Settle.chatWarned) {
    Settle.chatWarned = true;
    toast("Time is up — extend, or finish and settle");
  }
  Settle.autoTimer = setTimeout(() => {
    if (Settle.state !== "over" || Settle.autoOpened) return;
    Settle.autoOpened = true;
    settleFinish(true);
  }, Settle.autoOpenAfterMs);
  settlePaintClock();
}

/* Called when this person joined: the lesson is now running, and the database
   has just stamped the start. */
function settleJoined() {
  if (!Settle.startedAt) settleSetStart(settleNow());
  if (Settle.state === "wait") Settle.state = "running";
  settleWriteLocalStart();
  settleStartClock();
}

function settleWriteLocalStart() {
  settleLocalBooking((b) => {
    if (b.status === "Requested" || b.status === "Confirmed") b.status = "Running";
    b.startedAt = Settle.startedAt || Date.now();
    b.endedAt = null;
  });
}

/* ---------- extending ---------- */
async function settleExtend() {
  const btn = document.getElementById("extendBtn");
  if (btn && btn.disabled) return;
  if (btn) {
    btn.disabled = true;
    btn.dataset.label = btn.innerHTML;
    btn.textContent = "Extending…";
  }
  if (Settle.demo) {
    settleExtendLocal();
    if (btn) {
      btn.disabled = false;
      if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
    }
    return;
  }
  try {
    const out = await apiExtend(LSN.bookingId, Settle.step);
    Settle.extra = Math.max(0, Math.round(Number((out && out.extra_minutes) || Settle.extra + Settle.step)));
    if (out && out.minutes) Settle.minutes = Math.round(Number(out.minutes));
    settleRecompute();
    if (out && out.ends_at) {
      const ends = Date.parse(out.ends_at);
      if (Number.isFinite(ends)) Settle.endsAt = ends;
    }
    Settle.state = "running";
    stShow("timeBar", false);
    if (Settle.autoTimer) clearTimeout(Settle.autoTimer);
    Settle.autoTimer = 0;
    Settle.autoOpened = false;
    Settle.chatWarned = false;
    settlePaintClock();
    toast("Extended by " + Settle.step + " minutes. " + stClock(Settle.endsAt - settleNow()) + " left.");
    roomSend({ t: "extend", minutes: Settle.step, extra: Settle.extra });
    settleLocalBooking((b) => {
      b.extraMinutes = Settle.extra;
    });
  } catch (err) {
    toast(apiErrorText(err), "warn");
  } finally {
    if (btn) {
      btn.disabled = false;
      if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
    }
  }
}

/* ---------- "Finish and settle?" ----------
   The three lines a person needs before they agree to anything: how long, at what
   rate, how much. They are read off the running clock while the card is open, so
   a minute spent deciding is a minute on the card. Resolves true only for the
   button, and only with the box ticked. */
function stUsedMinutes() {
  return Settle.startedAt ? Math.max(1, Math.round((settleNow() - Settle.startedAt) / 60000)) : 0;
}
function settleAskPaint() {
  const tutor = LSN.role === "tutor";
  /* a live lesson opens on payment, so by now the money is in */
  const paid = !LSN.demo && Boolean(LSN.brief && LSN.brief.paid);
  const used = stUsedMinutes();
  stText("finTime", used + " min");
  stText("finRateLabel", tutor ? "Your rate" : "Tutor rate");
  stText("finRate", Settle.rate ? "KES " + Settle.rate.toLocaleString("en-KE") + "/hr" : "—");
  stText("finFee", "KES " + settleDemoFee().fee.toLocaleString("en-KE"));
  stText(
    "finText",
    "This stops the lesson clock. The fee is worked out from the lesson's own timestamps at " +
      (tutor ? "your" : "your tutor's") +
      " published rate."
  );
  stText(
    "finAgreeText",
    tutor
      ? "I agree to this fee for the time used." +
          (paid ? " It comes out of what the learner has already paid." : " The learner pays afterwards on their Sessions page.")
      : "I agree to this fee for the time used." +
          (paid ? " It comes out of what I have already paid for this slot." : " Payment itself happens afterwards on my Sessions page.")
  );
}
function settleAsk() {
  const modal = document.getElementById("finishModal");
  if (!modal) return lessonConfirm("Finish the lesson now?", "Finish lesson");
  if (!modal.hidden) return Promise.resolve(false);
  const box = document.getElementById("finAgree");
  const go = document.getElementById("finGo");
  const stay = document.getElementById("finStay");
  const row = document.getElementById("finTickRow");
  const before = document.activeElement;
  if (box) box.checked = false;
  settleAskPaint();
  modal.hidden = false;
  const beat = setInterval(settleAskPaint, 1000);
  const card = modal.querySelector(".fin-card");
  if (card) card.focus({ preventScroll: true });
  return new Promise((resolve) => {
    const done = (answer) => {
      clearInterval(beat);
      modal.hidden = true;
      modal.onclick = null;
      document.removeEventListener("keydown", onKey, true);
      if (!answer && before && before.focus) before.focus({ preventScroll: true });
      resolve(answer);
    };
    const onKey = (ev) => {
      if (ev.key === "Escape") {
        ev.stopPropagation();
        done(false);
      }
      /* the card is modal: Tab stays inside it */
      if (ev.key === "Tab") {
        const stops = [box, stay, go].filter(Boolean);
        const i = stops.indexOf(document.activeElement);
        ev.preventDefault();
        stops[(i + (ev.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    modal.onclick = (ev) => {
      const t = ev.target;
      if (t === modal || t === stay) done(false);
      else if (t === go) {
        if (box && box.checked) return done(true);
        /* the agreement is the box, not the button: say which one is missing */
        if (row) {
          row.classList.remove("is-asked");
          void row.offsetWidth;
          row.classList.add("is-asked");
        }
        if (box) box.focus();
      }
    };
  });
}

/* Finish, then sign this side of the same figure. A tick carries no ink, so the
   record says the fee was agreed by ticking — the same shape the pad's own
   "I cannot sign" box has always sent. */
async function settleFinishSigned() {
  const signature = { v: 1, box: "0 0 600 200", d: "", ticked: true, at: new Date().toISOString() };
  const name =
    (LSN.role === "tutor" ? LSN.brief.tutor_name : LSN.brief.learner_name) || (LSN.brief && LSN.brief.my_name) || "";
  if (Settle.demo) {
    if (!Settle.settlement) settleFinishLocal(true);
    settleSignLocal(name, signature, true);
    return true;
  }
  if (!Settle.settlement) {
    const settlement = await apiFinish(LSN.bookingId, Settle.startedAt || null);
    settleStop();
    settleRead(settlement);
    settleWriteLocalEnd();
  }
  try {
    settleRead(await apiSign(LSN.bookingId, signature, name));
    settleWriteLocalFee(settleBothSigned());
    return true;
  } catch (e) {
    /* finished but not signed: the ended screen offers the signature again */
    toast(apiErrorText(e), "warn");
    return false;
  }
}

/* ---------- finishing on its own ----------
   Ten minutes past the hour with nobody choosing. The lesson is priced and the
   settlement opens for both people to sign. */
async function settleFinish(auto) {
  if (Settle.state === "settling" || Settle.state === "agreed") {
    settleShow();
    return;
  }
  const btn = document.getElementById("settleBtn");
  if (btn && !auto) {
    btn.disabled = true;
    btn.dataset.label = btn.innerHTML;
    btn.textContent = "Working out the fee…";
  }
  if (Settle.demo) {
    settleFinishLocal();
    if (btn && btn.dataset.label) {
      btn.disabled = false;
      btn.innerHTML = btn.dataset.label;
    }
    return;
  }
  try {
    const settlement = await apiFinish(LSN.bookingId, Settle.startedAt || null);
    settleStop();
    settleRead(settlement);
    settleWriteLocalEnd();
    settleShow();
    roomSend({ t: "settle" });
  } catch (err) {
    toast(apiErrorText(err), "warn");
  } finally {
    if (btn && btn.dataset.label) {
      btn.disabled = false;
      btn.innerHTML = btn.dataset.label;
    }
  }
}

function settleStop() {
  Settle.state = "settling";
  if (Settle.autoTimer) clearTimeout(Settle.autoTimer);
  Settle.autoTimer = 0;
  stShow("timeBar", false);
  settlePaintClock();
}

function settleWriteLocalEnd() {
  settleLocalBooking((b) => {
    b.status = b.status === "Paid" ? "Paid" : "Ended";
    b.startedAt = Settle.startedAt || b.startedAt || Date.now();
    b.endedAt = Date.now();
    b.extraMinutes = Settle.extra;
  });
}

/* ---------- the demo call's clock and money ----------
   Same rules as pf_session_fee(): the published rate pro rata for the minutes
   used, rounded to ten shillings, at least ten, at most a hundred thousand.
   Nothing here is a promise of a payment — the settlement carries demo: true and
   the screen says so. */
function settleDemoFee() {
  const rate = Math.max(0, Math.round(Number(Settle.rate) || 0));
  const used = Settle.startedAt > 0 ? Math.max(1, Math.round((Date.now() - Settle.startedAt) / 60000)) : Settle.minutes;
  /* the same ceiling the server bills to (pf_session_fee: agreed + extra + 15).
     Without the grace a demo lesson that ran five minutes over was priced
     lower here than the identical lesson priced by the database. */
  const billed = Math.min(Math.max(used, 1), Settle.minutes + Settle.extra + 15);
  const fee = Math.max(10, Math.round((rate * billed) / 60 / 10) * 10);
  return { fee: Math.min(100000, fee), billed: billed };
}

function settleExtendLocal() {
  Settle.extra = Settle.extra + Settle.step;
  settleRecompute();
  Settle.state = "running";
  stShow("timeBar", false);
  if (Settle.autoTimer) clearTimeout(Settle.autoTimer);
  Settle.autoTimer = 0;
  Settle.autoOpened = false;
  Settle.chatWarned = false;
  settlePaintClock();
  toast("Extended by " + Settle.step + " minutes. " + stClock(Settle.endsAt - settleNow()) + " left.");
  settleLocalBooking((b) => {
    b.extraMinutes = Settle.extra;
  });
}

function settleFinishLocal(quiet) {
  const { fee, billed } = settleDemoFee();
  settleStop();
  settleRead({
    amount_kes: fee,
    minutes_billed: billed,
    rate_kes: Math.max(0, Math.round(Number(Settle.rate) || 0)),
    tutor_name: LSN.brief.tutor_name,
    learner_name: LSN.brief.learner_name,
    tutor_signed_at: Settle.demoSigned && Settle.demoSigned.tutor ? Settle.demoSigned.tutor : null,
    learner_signed_at: Settle.demoSigned && Settle.demoSigned.learner ? Settle.demoSigned.learner : null,
    agreed_at: null,
    demo: true
  });
  settleWriteLocalEnd();
  if (!quiet) settleShow();
}

function settleSignLocal(name, sig, quiet) {
  const signature = typeof sig === "string" ? { v: 1, d: sig } : sig || { v: 1, d: "" };
  Settle.demoSigned = Settle.demoSigned || {};
  Settle.demoSigned[LSN.role === "tutor" ? "tutor" : "learner"] = Object.assign({ name: name, demo: true }, signature);
  const s = Settle.settlement || {};
  s[(LSN.role === "tutor" ? "tutor" : "learner") + "_signature"] = Object.assign({ name: name, demo: true }, signature);
  /* one signature, because one person is in the room. The screen says which. */
  const signed = Settle.settlement || {};
  signed.tutor_signed_at = Settle.demoSigned.tutor ? new Date().toISOString() : null;
  signed.learner_signed_at = Settle.demoSigned.learner ? new Date().toISOString() : null;
  signed.agreed_at = signed.tutor_signed_at && signed.learner_signed_at ? new Date().toISOString() : null;
  signed.demo = true;
  settleRead(signed);
  if (!quiet) toast(
    signed.agreed_at
      ? "Demo settlement signed at " + stKes(Settle.amount) + "."
      : "Signed as the " + (LSN.role === "tutor" ? "tutor" : "learner") + " — a demo settlement, signed once."
  );
  settleWriteLocalEnd();
  settlePaint();
}

/* ---------- reading the settlement ---------- */
function settleRead(raw) {
  if (!raw || typeof raw !== "object") return;
  Settle.settlement = raw;
  Settle.amount = Math.max(0, Math.round(Number(raw.amount_kes) || 0));
  Settle.billed = Math.max(0, Math.round(Number(raw.minutes_billed) || 0));
  Settle.rate = Math.max(0, Math.round(Number(raw.rate_kes) || Settle.rate));
  Settle.tutorSignedAt = raw.tutor_signed_at ? Date.parse(raw.tutor_signed_at) : 0;
  Settle.learnerSignedAt = raw.learner_signed_at ? Date.parse(raw.learner_signed_at) : 0;
  Settle.agreedAt = raw.agreed_at ? Date.parse(raw.agreed_at) : 0;
  if (Settle.open) settlePaint();
}

/* ---------- the sheet ---------- */
function settleShow() {
  if (!Settle.settlement) return;
  Settle.open = true;
  stShow("settleModal", true);
  document.body.classList.add("is-settling");
  settlePaint();
  const first = document.querySelector("#settleSigns .lsn-sign-pad");
  if (first && typeof first.focus === "function") first.focus();
}

function settleClose() {
  Settle.open = false;
  stShow("settleModal", false);
  document.body.classList.remove("is-settling");
  settlePadClear();
}

function settleBothSigned() {
  return Boolean(Settle.tutorSignedAt && Settle.learnerSignedAt);
}

function settlePaint() {
  const mine = LSN.role === "learner" ? "learner" : "tutor";
  const other = mine === "tutor" ? "learner" : "tutor";
  const tutorName = (Settle.settlement && Settle.settlement.tutor_name) || LSN.brief.tutor_name || "Tutor";
  const learnerName = (Settle.settlement && Settle.settlement.learner_name) || LSN.brief.learner_name || "Learner";
  const mineName = mine === "tutor" ? tutorName : learnerName;
  const otherName = other === "tutor" ? tutorName : learnerName;
  const agreed = settleBothSigned();

  Settle.state = agreed ? "agreed" : "settling";

  stText("settleEyebrow", agreed ? "Agreed" : "End of lesson");
  stText("settleTitle", agreed ? "The fee is agreed" : "Agree the payment");
  stText(
    "settleIntro",
    agreed
      ? "You have both signed. The learner pays " +
          stKes(Settle.amount) +
          " from their sessions page; the receipt will show on both pages."
      : "This is the figure for the lesson you just had. Read it, then sign on your side."
  );
  stText("settleAmount", stKes(Settle.amount));

  const perHour = Settle.rate ? stKes(Settle.rate) + " an hour" : "the tutor's rate";
  stText(
    "settleFeeNote",
    Settle.billed + " minutes at " + perHour + (Settle.extra ? " (including " + Settle.extra + " extra)" : "")
  );

  stHTML(
    "settleLines",
    [
      ["Rate", Settle.rate ? stKes(Settle.rate) + " / hour" : "—"],
      ["Minutes billed", Settle.billed + " min"],
      ["Extra time", Settle.extra ? Settle.extra + " min" : "None"],
      ["Agreed fee", stKes(Settle.amount)]
    ]
      .map(
        ([k, v], i) =>
          '<div class="lsn-line' +
          (i === 3 ? " is-total" : "") +
          '"><dt>' +
          esc(k) +
          "</dt><dd>" +
          esc(v) +
          "</dd></div>"
      )
      .join("")
  );

  /* the two signature cards, mine on the right on a phone */
  const card = (side, name) => {
    const isMine = side === mine;
    const at = side === "tutor" ? Settle.tutorSignedAt : Settle.learnerSignedAt;
    const sig = Settle.settlement && Settle.settlement[side + "_signature"];
    const d = sig && typeof sig === "object" ? String(sig.d || "") : "";
    const ticked = Boolean(sig && typeof sig === "object" && sig.ticked);
    const role = side === "tutor" ? "Tutor" : "Learner";
    let body;
    if (at && !d) {
      /* a refresh carries the signature's date, not its ink: the card still has
         to say that this side signed */
      body =
        '<div class="lsn-sign-done">' +
        '<span class="lsn-sign-stamp' +
        (ticked ? '" title="Agreed by ticking the box, not by signing' : " is-plain") +
        '"><svg><use href="#li-check" /></svg> ' +
        (ticked ? "Agreed without a signature " : "Signed ") +
        esc(stTime(at)) +
        "</span></div>";
    } else if (at && d) {
      body =
        '<div class="lsn-sign-done">' +
        '<svg class="lsn-sign-ink" viewBox="0 0 600 200" aria-hidden="true"><path d="' +
        esc(d) +
        '" /></svg>' +
        '<span class="lsn-sign-stamp"><svg><use href="#li-check" /></svg> Signed ' +
        esc(stTime(at)) +
        "</span></div>";
    } else if (isMine) {
      body =
        '<canvas class="lsn-sign-pad" id="signPad" width="600" height="200" aria-label="Sign here"></canvas>' +
        '<div class="lsn-sign-acts">' +
        '<button class="lsn-btn is-sm" id="signBtn" type="button">Agree and sign</button>' +
        '<button class="lsn-btn is-sm is-ghost" id="signClear" type="button">Clear</button>' +
        "</div>" +
        /* not every device has a finger or a mouse: a keyboard, a borrowed
           machine in a cyber café, a screen reader. Ticking agrees to the same
           figure, and the record says how it was agreed. */
        '<label class="lsn-sign-tick" for="signTick">' +
        '<input type="checkbox" id="signTick" />' +
        "<span>I cannot sign on this device — tick this box to agree instead</span>" +
        "</label>";
    } else {
      body =
        '<div class="lsn-sign-wait">' +
        '<span class="lsn-dots" aria-hidden="true"><i></i><i></i><i></i></span>' +
        "Waiting for " +
        esc(stFirst(name)) +
        " to sign" +
        "</div>";
    }
    return (
      '<div class="lsn-sign' +
      (isMine ? " is-mine" : "") +
      (at ? " is-done" : "") +
      '" data-side="' +
      side +
      '">' +
      '<div class="lsn-sign-head"><span class="lsn-sign-role">' +
      role +
      "</span><b>" +
      esc(name) +
      "</b>" +
      (isMine ? '<span class="lsn-you">You</span>' : "") +
      "</div>" +
      body +
      "</div>"
    );
  };

  stHTML("settleSigns", card("tutor", tutorName) + card("learner", learnerName));

  /* the footer depends on who has signed */
  let acts;
  if (agreed) {
    acts =
      mine === "learner"
        ? '<a class="lsn-btn" href="../student/sessions.html#pay"><svg><use href="#li-coins" /></svg> Pay ' +
          esc(stKes(Settle.amount)) +
          "</a>" +
          '<button class="lsn-btn is-ghost" id="settleClose2" type="button">Back to the room</button>'
        : '<span class="lsn-agreed"><svg><use href="#li-check" /></svg> Agreed at ' +
          esc(stKes(Settle.amount)) +
          " — waiting for the payment</span>" +
          '<a class="lsn-btn is-ghost" href="../tutor/sessions.html">My sessions</a>';
  } else if ((mine === "tutor" && Settle.tutorSignedAt) || (mine === "learner" && Settle.learnerSignedAt)) {
    acts =
      '<span class="lsn-sub">You have signed. Waiting for ' +
      esc(stFirst(otherName)) +
      ".</span>" +
      '<button class="lsn-btn is-ghost" id="settleClose2" type="button">Back to the room</button>';
  } else {
    acts =
      '<span class="lsn-sub">Sign with a finger or the mouse — or tick the box if you cannot.</span>' +
      '<button class="lsn-btn is-ghost" id="settleClose2" type="button">Not yet</button>';
  }
  stHTML("settleActs", acts);
  stWire("settleClose2", () => settleClose());

  stText(
    "settleFine",
    agreed
      ? "Both signatures are saved with this lesson. Nothing was charged here."
      : "Signing is the agreement, not the payment. The learner pays from their sessions page with M-Pesa, and the receipt shows on both pages."
  );

  /* the pad and its buttons exist now */
  const pad = document.getElementById("signPad");
  if (pad && !pad.dataset.wired) {
    pad.dataset.wired = "1";
    settlePadAttach(pad);
  }
  stWire("signClear", () => settlePadClear());
  stWire("signBtn", () => settleSign());

  settleWriteLocalFee(agreed);
  settlePaintClock();
  settleEndedOffer();
}

/* once both have signed, the booking carries the agreed figure, so the payment
   page, the M-Pesa request and the receipt cannot disagree with the signature */
function settleWriteLocalFee(agreed) {
  if (!agreed) return; /* nothing is pinned until both names are on it */
  settleLocalBooking((b) => {
    b.agreedFee = Settle.amount;
    b.feeDue = Settle.amount;
    b.agreedMinutes = Settle.billed;
    b.agreedAt = Settle.agreedAt || Date.now();
  });
}

/* ---------- signing ---------- */
function settlePadAttach(canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  let drawing = false;
  let points = [];
  let last = null;

  const ink = (() => {
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue("--lsn-ink").trim();
      return v || "#0c1b14";
    } catch (e) {
      return "#0c1b14";
    }
  })();

  function clear() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    points = [];
    last = null;
    canvas.dataset.dirty = "0";
  }

  function pos(ev) {
    const rect = canvas.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width;
    const y = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height;
    return [Math.max(0, Math.min(canvas.width, x)), Math.max(0, Math.min(canvas.height, y))];
  }

  function start(ev) {
    if (ev.button !== undefined && ev.button !== 0) return;
    drawing = true;
    canvas.setPointerCapture && canvas.setPointerCapture(ev.pointerId);
    const p = pos(ev);
    points = [p];
    last = p;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 3.4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ev.preventDefault();
  }

  function move(ev) {
    if (!drawing) return;
    const p = pos(ev);
    /* one point per 2 px is plenty for a signature and a tenth of the data */
    if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 2) return;
    ctx.lineTo(p[0], p[1]);
    ctx.stroke();
    points.push(p);
    last = p;
    canvas.dataset.dirty = "1";
    ev.preventDefault();
  }

  function stop() {
    if (!drawing) return;
    drawing = false;
    ctx.closePath();
    if (points.length > 1) canvas.dataset.dirty = "1";
  }

  canvas.addEventListener("pointerdown", start);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", stop);
  canvas.addEventListener("pointerleave", stop);
  canvas.addEventListener("pointercancel", stop);
  canvas.addEventListener("touchstart", (ev) => ev.preventDefault(), { passive: false });

  Settle.pad = {
    canvas: canvas,
    clear: clear,
    path: function () {
      if (!points.length || canvas.dataset.dirty !== "1") return "";
      return points.map((p, i) => (i ? "L" : "M") + Math.round(p[0]) + " " + Math.round(p[1])).join(" ");
    },
    clearAndReset: clear
  };
}

function settlePadResize() {
  /* the canvas has a fixed drawing box (600 × 200) and a fluid CSS size, so
     nothing has to be redrawn when the phone turns */
  if (Settle.pad && Settle.pad.canvas) Settle.pad.canvas.dataset.dirty = Settle.pad.canvas.dataset.dirty || "0";
}

function settlePadClear() {
  if (Settle.pad && Settle.pad.clear) Settle.pad.clear();
}

async function settleSign() {
  if (Settle.signing) return;
  const d = Settle.pad ? Settle.pad.path() : "";
  const tick = document.getElementById("signTick");
  const ticked = Boolean(tick && tick.checked);
  if (!ticked && (!d || d.length < 12)) {
    toast("Sign in the box first, then press Agree and sign — or tick the box below it.", "warn");
    return;
  }
  /* a tick carries no ink, so the record says how the figure was agreed */
  const signature = { v: 1, box: "0 0 600 200", d: ticked ? "" : d, ticked: ticked, at: new Date().toISOString() };
  Settle.signing = true;
  const btn = document.getElementById("signBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Signing…";
  }
  try {
    const name =
      (LSN.role === "tutor" ? LSN.brief.tutor_name : LSN.brief.learner_name) || (LSN.brief && LSN.brief.my_name) || "";
    if (Settle.demo) {
      settleSignLocal(name, signature);
      return;
    }
    const out = await apiSign(LSN.bookingId, signature, name);
    settleRead(out);
    if (settleBothSigned()) {
      toast("Signed. The fee is agreed at " + stKes(Settle.amount) + ".");
      settleWriteLocalEnd();
    } else {
      toast("Signed. Waiting for the other signature.");
    }
    roomSend({ t: "settle" });
    settlePaint();
  } catch (err) {
    toast(apiErrorText(err), "warn");
  } finally {
    Settle.signing = false;
    const again = document.getElementById("signBtn");
    if (again) {
      again.disabled = false;
      again.textContent = "Agree and sign";
    }
  }
}

/* ---------- what the other side sees ---------- */
async function settleRefresh() {
  if (Settle.demo) return;
  try {
    const state = await apiLessonState(LSN.bookingId);
    if (state && state.timer) settleApplyTimer(state.timer);
    if (state && state.settlement) {
      settleRead(state.settlement);
      if (!Settle.open && !settleBothSigned()) {
        settleShow();
        toast("The lesson is finished — agree the fee when you are ready");
      } else if (Settle.open) {
        settlePaint();
      }
    }
  } catch (e) {
    /* the sheet still shows what it had */
  }
}

function settleOnEvent(p) {
  if (!p) return;
  if (p.t === "extend") {
    Settle.extra = Math.max(0, Math.round(Number(p.extra) || Settle.extra + Settle.step));
    settleRecompute();
    Settle.state = "running";
    stShow("timeBar", false);
    if (Settle.autoTimer) clearTimeout(Settle.autoTimer);
    Settle.autoTimer = 0;
    Settle.autoOpened = false;
    settlePaintClock();
    toast((p.name || "The other person") + " extended the lesson by " + (p.minutes || Settle.step) + " minutes");
    return;
  }
  if (p.t === "settle") settleRefresh();
}

/* ---------- the refund sheet (Ask 9) ----------
   The learner's side of "I paid and was not taught". The arithmetic comes
   first: what was paid, what the lesson earned for the minutes used, what
   PathFinder keeps (out of the tutor's share, not the learner's), and what is
   in dispute. Then a reason, then the request. The room records the request;
   an admin decides — nothing here moves money. */
function settleRefundLines() {
  const el = document.getElementById("refundLines");
  if (!el) return;
  const paid = Math.max(0, Math.round(Number(LSN.brief && LSN.brief.fee_kes) || Settle.amount || 0));
  const rate = Math.max(0, Math.round(Number(Settle.rate) || 0));
  const used = Settle.startedAt ? Math.max(1, Math.min(Settle.billed || Settle.minutes, Math.round((Date.now() - Settle.startedAt) / 60000))) : 0;
  const billable = Math.min(Math.max(used, 0), Settle.minutes + Settle.extra + 15);
  const earned = rate && billable ? Math.min(paid, Math.min(100000, Math.max(10, Math.round((rate * billable) / 60 / 10) * 10))) : 0;
  const cutPct = typeof pfCommissionPct === "function" ? pfCommissionPct() : 10;
  const rows = [
    ["You paid", stKes(paid)],
    ["Time used", billable + " min"],
    ["The tutor earned for it", stKes(earned)],
    ["PathFinder's " + cutPct + "% (from the tutor's share, never yours)", "not charged to you"],
    ["In dispute, before the admin decides", stKes(paid)]
  ];
  el.innerHTML = rows
    .map(([k, v], i) => '<div class="lsn-line' + (i === rows.length - 1 ? " is-total" : "") + '"><dt>' + esc(k) + "</dt><dd>" + esc(v) + "</dd></div>")
    .join("");
}

function settleRefundOpen() {
  const modal = document.getElementById("refundModal");
  if (!modal) return;
  settleRefundLines();
  const err = document.getElementById("refundErr");
  if (err) {
    err.hidden = true;
    err.textContent = "";
  }
  modal.hidden = false;
  const close = document.getElementById("refundClose");
  const cancel = document.getElementById("refundCancel");
  const go = document.getElementById("refundGo");
  const shut = () => {
    modal.hidden = true;
  };
  if (close && !close.dataset.wired) {
    close.dataset.wired = "1";
    close.addEventListener("click", shut);
  }
  if (cancel && !cancel.dataset.wired) {
    cancel.dataset.wired = "1";
    cancel.addEventListener("click", shut);
  }
  if (go && !go.dataset.wired) {
    go.dataset.wired = "1";
    go.addEventListener("click", () => settleRefundSend(go));
  }
  const why = document.getElementById("refundWhy");
  if (why && typeof why.focus === "function") why.focus();
}

async function settleRefundSend(btn) {
  const why = (document.getElementById("refundWhy") || {}).value || "";
  const err = document.getElementById("refundErr");
  const say = (m) => {
    if (err) {
      err.hidden = false;
      err.textContent = m;
    } else toast(m, "warn");
  };
  if (String(why).trim().length < 10) {
    say("Say what happened — one line is enough, ten characters minimum.");
    return;
  }
  if (LSN.demo) {
    /* nothing was paid in a demo call: record it on this device only, and say so */
    settleLocalBooking((b) => {
      b.status = "Refund requested";
      b.refundReason = String(why).trim();
      b.refundAskedAt = Date.now();
      b.refundDueAt = Date.now() + 72 * 3600 * 1000;
    });
    const modal = document.getElementById("refundModal");
    if (modal) modal.hidden = true;
    toast("Refund requested on this device (demo) — an admin decides within 3 days.");
    return;
  }
  if (btn) btn.disabled = true;
  try {
    await apiCall("/rest/v1/rpc/pf_request_refund", {
      method: "POST",
      body: { p_booking: Number(LSN.bookingId), p_reason: String(why).trim() }
    });
    settleLocalBooking((b) => {
      b.status = "Refund requested";
      b.refundReason = String(why).trim();
      b.refundAskedAt = Date.now();
      b.refundDueAt = Date.now() + 72 * 3600 * 1000;
    });
    const modal = document.getElementById("refundModal");
    if (modal) modal.hidden = true;
    toast("Refund requested — an admin decides within 3 days");
  } catch (e) {
    say((e && e.message) || "The request could not be sent. Try again.");
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ---------- the ended screen ---------- */
function settleEndedOffer() {
  const host = document.getElementById("endedSettle");
  if (!host) return;
  const agreed = settleBothSigned();
  if (!Settle.settlement) {
    host.innerHTML = "";
    return;
  }
  const fee = stKes(Settle.amount);
  /* Ask 9: the learner's other lever at the end of a lesson they paid for */
  const refundBtn =
    LSN.role === "learner"
      ? '<button class="lsn-btn is-sm is-ghost" id="endedRefundBtn" type="button">Ask for a refund</button>'
      : "";
  if (agreed) {
    host.innerHTML =
      '<span class="lsn-ended-agreed"><svg><use href="#li-check" /></svg> Fee agreed at ' +
      esc(fee) +
      "</span>" +
      (LSN.role === "learner"
        ? '<a class="lsn-btn is-sm" href="../student/sessions.html#pay">Pay ' + esc(fee) + "</a>"
        : '<a class="lsn-btn is-sm is-ghost" href="../tutor/sessions.html">My sessions</a>') +
      refundBtn;
  } else if (LSN.role === "tutor" ? Settle.tutorSignedAt : Settle.learnerSignedAt) {
    /* this side has signed: asking for the same signature again reads as a loss */
    const other = LSN.role === "tutor" ? LSN.brief.learner_name || "the learner" : LSN.brief.tutor_name || "the tutor";
    host.innerHTML =
      '<span class="lsn-ended-agreed"><svg><use href="#li-check" /></svg> You signed ' +
      esc(fee) +
      "</span>" +
      '<span class="lsn-sub">Waiting for ' +
      esc(stFirst(other)) +
      " to sign the same figure.</span>" +
      refundBtn;
  } else {
    host.innerHTML =
      '<span class="lsn-sub">The fee is worked out: ' +
      esc(fee) +
      ". Both of you need to sign it.</span>" +
      '<button class="lsn-btn is-sm" id="endedSettleBtn" type="button">Agree the fee and sign</button>' +
      refundBtn;
    stWire("endedSettleBtn", () => settleShow());
  }
  const ask = document.getElementById("endedRefundBtn");
  if (ask) ask.addEventListener("click", () => settleRefundOpen());
}

/* The lesson was already over when this page opened: show what was agreed, or
   offer the signature if one is still missing. */
function settleFromBrief(brief) {
  if (!brief) return;
  Settle.minutes = Math.min(240, Math.max(15, Math.round(Number(brief.minutes) || 60)));
  Settle.extra = Math.max(0, Math.round(Number(brief.extra_minutes) || 0));
  Settle.rate = Math.max(0, Math.round(Number(brief.rate_kes) || 0));
  if (brief.started_at) settleSetStart(Date.parse(brief.started_at));
  Settle.state = "settling";
  if (brief.settlement) settleRead(brief.settlement);
  else if (brief.fee_kes) {
    Settle.amount = Math.round(Number(brief.fee_kes) || 0);
    Settle.settlement = {
      amount_kes: Settle.amount,
      minutes_billed: Settle.minutes + Settle.extra,
      rate_kes: Settle.rate
    };
  }
  settleEndedOffer();
  stWire("endedSettleBtn", () => {
    if (Settle.settlement) settleShow();
  });
}

function settleTeardown() {
  if (Settle.ticker) clearInterval(Settle.ticker);
  if (Settle.autoTimer) clearTimeout(Settle.autoTimer);
  Settle.ticker = 0;
  Settle.autoTimer = 0;
  Settle.pad = null;
}
