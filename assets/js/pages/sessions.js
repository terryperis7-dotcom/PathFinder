/* Scheduled sessions (/student/sessions.html).

   The learner's page is a timetable — a month grid with a week view and the old
   list kept as a third tab — and tapping a session opens a floating card with
   the whole booking in it and the one verb that matters on the day.

   It lives in the page script rather than a shared module on purpose: only this
   page has a calendar, and the shell's script order is a contract the rest of
   the site signs (tools/check_html.py). Everything it reads is shared and lives
   where the rest of the app can reach it: pfSessTone / pfSessWhen / pfCancelBooking
   in session.js, the money settings in core.js, the refund list in admin.js.

   Nothing here invents a session: the day comes from pfSessWhen(), the money
   from pfSessPaidAmount(), and the cancel button from pfCancelBooking(), so the
   calendar and the ledger cannot disagree. */

/* PathFinder Kenya — the sessions calendar (/student/sessions.html).

   A learner's answer to "when am I learning?" is a date, not a list item, so the
   sessions page is a timetable: a month grid by default, a week strip when a
   week is what you are looking at, and the old grouped list kept as the third
   tab for anyone who wants it.

   Every pill is one booking, coloured by pfSessTone() — green complete, amber
   not yet, red did not happen. Tapping a pill opens a *floating* card, not a
   centred modal: the page stays visible behind it, it closes on Escape or a tap
   outside, and it never locks the page's scroll (body overflow is left alone —
   a dialog that traps the page is the bug this build fixes, not the design).

   Nothing here invents a session: the day comes from pfSessWhen(), the money
   from pfSessPaidAmount(), and the cancel button from pfCancelBooking() in
   session.js, so the calendar and the sheet cannot disagree with the ledger. */

const PF_CAL = {
  view: "month", /* month | week | list */
  cursor: null, /* first of the month being shown */
  done: false /* has the learner ever picked a view on this device? */
};

function pfCalBookings() {
  const all = typeof myBookings === "function" ? myBookings() : [];
  return all
    .map((b) => Object.assign({}, b, { __when: pfSessWhen(b) }))
    .sort((a, b) => a.__when - b.__when);
}
function pfCalByDay(list) {
  const map = {};
  list.forEach((b) => {
    const k = pfDayKey(b.__when);
    (map[k] = map[k] || []).push(b);
  });
  return map;
}
const pfCalMonthStart = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const pfCalSameDay = (a, b) => pfDayKey(a) === pfDayKey(b);
function pfCalMoney(n) {
  return "KES " + Number(n || 0).toLocaleString("en-KE");
}
/* 9:00 AM — the pill's time, from the window the booking carries */
function pfCalTime(b) {
  const p = pfSlotParts(b.slot);
  if (!p) return "TBC";
  const h = p.h % 12 === 0 ? 12 : p.h % 12;
  return h + ":" + String(p.m).padStart(2, "0") + " " + (p.h >= 12 ? "PM" : "AM");
}
const PF_CAL_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];

/* ---------- the pills ---------- */
function pfCalPill(b, opts) {
  const o = opts || {};
  const tone = pfSessTone(b);
  const label = (o.time === false ? "" : pfCalTime(b) + " · ") + (b.subject || "Session");
  const refund = b.cancel && Number(b.cancel.refund) > 0 ? " · " + pfCalMoney(b.cancel.refund) + " back" : "";
  return `<button type="button" class="cal-pill t-${tone}" data-cal-open="${esc(String(b.id))}"
      title="${esc(label + " — " + pfSessToneWord(b))}" aria-label="${esc(label + ", " + pfSessToneWord(b) + refund)}">
      <span class="cp-dot" aria-hidden="true"></span><span class="cp-t">${esc(label)}</span>
    </button>`;
}

/* ---------- month ---------- */
function pfCalMonthHTML(list) {
  const byDay = pfCalByDay(list);
  const first = pfCalMonthStart(PF_CAL.cursor);
  /* Monday first, like every timetable in a Kenyan school */
  const lead = (first.getDay() + 6) % 7;
  const start = new Date(first);
  start.setDate(1 - lead);
  const today = new Date();
  const rows = [];
  for (let w = 0; w < 6; w++) {
    const cells = [];
    for (let d = 0; d < 7; d++) {
      const day = new Date(start);
      day.setDate(start.getDate() + w * 7 + d);
      const key = pfDayKey(day.getTime());
      const items = byDay[key] || [];
      const other = day.getMonth() !== first.getMonth();
      const isToday = pfCalSameDay(day.getTime(), today.getTime());
      const shown = items.slice(0, 3);
      const more = items.length - shown.length;
      cells.push(`<div class="cal-cell${other ? " dim" : ""}${isToday ? " today" : ""}" data-cal-day="${key}"${
        items.length ? ` data-cal-day-open="${key}" role="button" tabindex="0"` : ""
      }">
          <span class="cal-num">${day.getDate()}</span>
          <div class="cal-items">${shown.map((b) => pfCalPill(b)).join("")}</div>
          ${more > 0 ? `<button type="button" class="cal-more" data-cal-day-open="${key}">+${more} more</button>` : ""}
        </div>`);
    }
    rows.push(`<div class="cal-row">${cells.join("")}</div>`);
    /* a month that ends in the first week is drawn short */
    const lastOfMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const rowEnd = new Date(start);
    rowEnd.setDate(start.getDate() + w * 7 + 6);
    if (rowEnd >= lastOfMonth + 1 && rowEnd.getMonth() !== first.getMonth() && w >= 4) break;
  }
  return `<div class="cal-grid" role="grid" aria-label="Sessions by day">
      <div class="cal-head">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
        .map((d) => `<span>${d}</span>`)
        .join("")}</div>
      ${rows.join("")}
    </div>`;
}

/* ---------- week ---------- */
function pfCalWeekStart(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
function pfCalWeekHTML(list) {
  const byDay = pfCalByDay(list);
  const start = pfCalWeekStart(PF_CAL.cursor);
  const today = new Date();
  const days = [];
  for (let i = 0; i < 7; i++) {
    const day = new Date(start);
    day.setDate(start.getDate() + i);
    const key = pfDayKey(day.getTime());
    const items = byDay[key] || [];
    const isToday = pfCalSameDay(day.getTime(), today.getTime());
    days.push(`<div class="cal-wday${isToday ? " today" : ""}" data-cal-day="${key}">
        <div class="cal-whead"><b>${PF_DOW[day.getDay()]}</b><span>${day.getDate()}</span></div>
        <div class="cal-wbody">${
          items.length
            ? items.map((b) => pfCalPill(b, { time: true })).join("")
            : `<span class="cal-none">—</span>`
        }</div>
      </div>`);
  }
  return `<div class="cal-week" role="grid" aria-label="This week's sessions">${days.join("")}</div>`;
}

/* ---------- the header ---------- */
function pfCalTitle() {
  const d = PF_CAL.cursor;
  if (PF_CAL.view === "week") {
    const s = pfCalWeekStart(d);
    const e = new Date(s);
    e.setDate(s.getDate() + 6);
    const sameMonth = s.getMonth() === e.getMonth();
    return s.getDate() + " " + PF_CAL_MONTHS[s.getMonth()].slice(0, 3) + (sameMonth ? "" : " – " + e.getDate() + " " + PF_CAL_MONTHS[e.getMonth()].slice(0, 3)) + " " + e.getFullYear();
  }
  return PF_CAL_MONTHS[d.getMonth()] + " " + d.getFullYear();
}
function pfCalLegend() {
  return `<div class="cal-legend">
      <span class="clg"><i class="t-green"></i> Complete</span>
      <span class="clg"><i class="t-amber"></i> Not yet</span>
      <span class="clg"><i class="t-red"></i> Cancelled or no-show</span>
    </div>`;
}
function pfCalToolbar() {
  const v = PF_CAL.view;
  return `<div class="cal-bar">
      <div class="cal-nav">
        <button type="button" class="cal-icon" data-cal-step="-1" aria-label="Previous">${ic("i-back", "sm")}</button>
        <b class="cal-title" id="calTitle">${esc(pfCalTitle())}</b>
        <button type="button" class="cal-icon" data-cal-step="1" aria-label="Next">${ic("i-arr", "sm")}</button>
        <button type="button" class="btn btn-ghost btn-sm" data-cal-today>Today</button>
      </div>
      <div class="cal-views" role="tablist" aria-label="Calendar view">
        ${[
          ["month", "Month"],
          ["week", "Week"],
          ["list", "List"]
        ]
          .map(
            ([k, label]) =>
              `<button type="button" role="tab" aria-selected="${v === k}" class="${
                v === k ? "on" : ""
              }" data-cal-view="${k}">${label}</button>`
          )
          .join("")}
      </div>
    </div>`;
}

/* ---------- the page ---------- */
function pfCalendarRender(box) {
  const root = box || document.getElementById("sessionsBox");
  if (!root) return;
  const role = typeof meRole === "function" ? meRole() : "student";
  if (role === "tutor") {
    /* tutors keep the list: their page is a queue of requests, not a diary */
    if (typeof renderMySessionsList === "function") renderMySessionsList(root);
    return;
  }
  const all = pfCalBookings();
  if (!PF_CAL.cursor) PF_CAL.cursor = PF_CAL.view === "week" ? new Date() : pfCalMonthStart(new Date());

  const complete = all.filter((b) => pfSessTone(b) === "green").length;
  const pending = all.filter((b) => pfSessTone(b) === "amber").length;
  const dead = all.filter((b) => pfSessTone(b) === "red").length;
  const next = all.find((b) => b.__when >= Date.now() - 36e5 && pfSessTone(b) !== "red");
  const owed = pfRefundsDue().filter((b) => String(b.learner || "") === String(typeof meName === "function" ? meName() : ""));

  const head = `<div class="page-head">
      <div><span class="eyebrow">Timetable</span><h2 class="page-title">My sessions</h2>
        <p class="page-sub"><span class="chip lime">${complete} complete</span><span class="chip amber">${pending} to come</span><span class="chip">${
          dead ? dead + " cancelled" : "none cancelled"
        }</span></p></div>
      <div class="page-acts">
        <a class="btn btn-ghost btn-sm" href="${typeof urlFor === "function" ? urlFor("messages") : "../student/messages.html"}">${ic("i-chat", "sm")} Messages</a>
        <button class="btn btn-lime btn-sm" data-nav="tutors">${ic("i-cal", "sm")} Book a session</button>
      </div>
    </div>`;

  const line = next
    ? `<div class="cal-next">${ic("i-cal", "sm")} <span><b>Next up:</b> ${esc(next.subject || "Session")} with ${esc(
        (PF_TUTORS.find((t) => t.id === next.tutorId) || {}).name || next.tutor || "your tutor"
      )} · ${esc(new Date(next.__when).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" }))} at ${esc(
        pfCalTime(next)
      )}</span></div>`
    : `<div class="cal-next calm">${ic("i-info", "sm")} <span>Nothing booked yet. A lesson you request appears here on the day its window falls.</span></div>`;

  const refundLine = owed.length
    ? `<div class="cal-refund">${ic("i-coins", "sm")} <span><b>${pfCalMoney(
        owed.reduce((a, b) => a + Number(b.cancel.refund || 0), 0)
      )}</b> is on its way back to you for ${owed.length} cancelled session${owed.length === 1 ? "" : "s"} — the admin sends it from the M-Pesa portal.</span></div>`
    : "";

  const body =
    PF_CAL.view === "list"
      ? `<div class="cal-list">${pfCalListHTML(all)}</div>`
      : all.length
        ? PF_CAL.view === "week"
          ? pfCalWeekHTML(all)
          : pfCalMonthHTML(all)
        : "";

  root.innerHTML = `${head}${line}${refundLine}
    <div class="cal-wrap">
      ${pfCalToolbar()}
      ${body}
      ${all.length ? "" : pfCalEmptyHTML()}
      ${pfCalLegend()}
    </div>`;

  pfCalWire(root);
  /* the list tab (and the card inside the sheet) carries the same payment,
     report and reschedule buttons as ever, so the shared wiring has to run on
     whatever was just drawn — otherwise the tab is decoration */
  if (typeof wireSessionBox === "function") wireSessionBox(root);
  if (typeof reveal === "function") reveal();
}

function pfCalEmptyHTML() {
  return `<div class="empty">${ic("i-cal")}<b style="display:block;color:var(--pine3);font-family:var(--font-d);margin-bottom:6px">No sessions yet</b>
    <p class="small" style="max-width:420px;margin:0 auto 16px">Ask a verified tutor for a session. It appears on this calendar on the day its window falls, and the colour tells you how it went.</p>
    <button class="btn btn-lime" data-nav="tutors">Find a tutor</button></div>`;
}

/* the list tab is the old page, kept because a queue is sometimes what you want */
function pfCalListHTML(list) {
  if (!list.length) return pfCalEmptyHTML();
  const groups = [
    ["live", "In the call now", list.filter((b) => pfIs(b, "Running")), "The clock is running."],
    ["next", "Next up", list.filter((b) => pfIs(b, "Confirmed")), "Agreed, and waiting for the day."],
    ["wait", "Waiting", list.filter((b) => pfIs(b, "Requested")), "The tutor sets the length when they accept."],
    [
      "done",
      "Finished",
      list.filter((b) => pfToneGreen(b)).concat(list.filter((b) => pfIs(b, ["Ended", "Paid"]))),
      "Sessions that ran. A fee is agreed and signed in the call."
    ],
    ["closed", "Cancelled or declined", list.filter((b) => pfSessTone(b) === "red"), "Nothing is due on these."]
  ].filter((g) => g[2].length);
  return groups
    .map(
      (g) => `<section class="sess-group" data-group="${g[0]}">
      <div class="sec-head" style="margin-bottom:8px"><div><h3>${g[1]}</h3><p class="tiny muted">${g[3]}</p></div>
        <span class="chip">${g[2].length}</span></div>
      <div class="sess-grid">${g[2].map((b) => sessCardHTML(b)).join("")}</div>
    </section>`
    )
    .join("");
}
const pfToneGreen = (b) => pfSessTone(b) === "green";

/* ============================================================
   The floating card
   ------------------------------------------------------------
   One element, reused: a card that floats over the page on a desktop and rises
   from the bottom of the screen on a phone. It is not a modal — the page behind
   it keeps scrolling, there is no dimming overlay to swallow a tap, and the only
   ways out are the × , Escape, or a tap outside it. That is a deliberate
   consequence of the phone bug: a full-screen layer that ate every tap made the
   whole app feel dead.
   ============================================================ */
function pfCalSheetEl() {
  let el = document.getElementById("sessSheet");
  if (el) return el;
  el = document.createElement("aside");
  el.id = "sessSheet";
  el.className = "sess-sheet";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "false");
  el.setAttribute("aria-label", "Session details");
  el.hidden = true;
  document.body.appendChild(el);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !el.hidden) pfCalClose();
  });
  document.addEventListener("click", (e) => {
    if (el.hidden) return;
    /* anything that *opens* a card must not also be the tap that closes it:
       the pill, a day cell, a "+2 more" button, the cancel step */
    if (el.contains(e.target) || e.target.closest("[data-cal-open], [data-cal-day-open], [data-cal-cancel]")) return;
    pfCalClose();
  });
  return el;
}
function pfCalClose() {
  const el = document.getElementById("sessSheet");
  if (!el) return;
  el.hidden = true;
  el.innerHTML = "";
  if (PF_CAL.openId) {
    const pill = document.querySelector('[data-cal-open="' + PF_CAL.openId + '"]');
    PF_CAL.openId = null;
    if (pill && pill.focus) pill.focus();
  }
}
function pfCalOpen(id) {
  const b = (S.bookings || []).find((x) => String(x.id) === String(id));
  if (!b) return;
  const el = pfCalSheetEl();
  PF_CAL.openId = String(id);
  const when = new Date(pfSessWhen(b));
  const tone = pfSessTone(b);
  const tutor = (PF_TUTORS || []).find((t) => t.id === b.tutorId) || { name: b.tutor || "Tutor", rate: b.rate || 0 };
  const paid = pfSessPaidAmount(b);
  const refund = b.cancel && Number(b.cancel.refund) > 0 ? b.cancel : null;
  const fee = typeof pfSessFee === "function" ? pfSessFee(b) : 0;

  const rows = [
    ["When", when.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + " · " + pfCalTime(b)],
    ["Window", b.slot || "TBC"],
    ["Length", (b.minutes || 60) + " minutes"],
    ["Mode", b.mode || "Online, in this browser"],
    ["Tutor", tutor.name],
    ["Status", pfSessToneWord(b)],
    ["Fee", pfCalMoney(paid || fee)],
    ["Payment", paid ? "Paid — " + (b.receipt || "receipt on record") : pfIsClosed(b) ? "Nothing charged" : "Not paid yet"]
  ];
  if (refund) {
    rows.push(["Refund", pfCalMoney(refund.refund) + " of " + pfCalMoney(refund.gross) + " · " + refund.feePct + "% fee kept"]);
    rows.push(["Refund state", refund.state === "sent" ? "Sent" + (refund.reference ? " · " + refund.reference : "") : "Due — the admin sends it"]);
  }

  el.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div>
    <header class="sheet-head">
      <span class="sheet-dot t-${tone}" aria-hidden="true"></span>
      <div class="sheet-title"><b>${esc(b.subject || "Session")}</b>
        <span class="tiny muted">${esc(pfSessToneWord(b))} · ${esc(tutor.name)}</span></div>
      <button type="button" class="modal-x" data-cal-close aria-label="Close">${ic("i-x")}</button>
    </header>
    <p class="sheet-why t-${tone}">${esc(pfSessToneWhy(b))}</p>
    <dl class="sheet-rows">${rows
      .map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`)
      .join("")}</dl>
    <div class="sheet-card">${typeof sessCardHTML === "function" ? sessCardHTML(b) : ""}</div>
    <footer class="sheet-foot">
      ${
        (typeof meRole === "function" && meRole() === "tutor")
          ? typeof pfSessCanCancelTutor === "function" && pfSessCanCancelTutor(b)
            ? `<button type="button" class="btn btn-danger btn-sm" data-cal-cancel="${esc(String(b.id))}">${ic("i-x", "sm")} Cancel this session</button>
               <span class="tiny muted">You are calling it off, so the cancellation fee falls on your side — the learner gets back everything that was not used.</span>`
            : `<span class="tiny muted">${
                pfIsClosed(b) ? "This session is closed." : "A completed session cannot be cancelled."
              }</span>`
          : pfSessCanCancel(b)
            ? `<button type="button" class="btn btn-danger btn-sm" data-cal-cancel="${esc(String(b.id))}">${ic("i-x", "sm")} Cancel this session</button>
               <span class="tiny muted">A cancellation is a partial refund: ${pfRefundFeePct()}% of the unused part stays as the cancellation fee.</span>`
            : `<span class="tiny muted">${
                pfIsClosed(b) ? "This session is closed." : "A completed session cannot be cancelled."
              }</span>`
      }
    </footer>`;
  el.hidden = false;
  el.classList.add("show");
  const first = el.querySelector("[data-cal-close]");
  if (first && first.focus) first.focus({ preventScroll: true });
  if (typeof wireSessionBox === "function") wireSessionBox(el);
}

/* The cancel step lives in the same card: a reason, the arithmetic, one button. */
function pfCalCancelAsk(id) {
  const b = (S.bookings || []).find((x) => String(x.id) === String(id));
  if (!b) return;
  const el = pfCalSheetEl();
  const paid = pfSessPaidAmount(b);
  /* ask 9: whoever opened this sheet is the one leaving, and that decides whose
     side the fee falls on */
  const leaving = (typeof meRole === "function" && meRole() === "tutor") ? "tutor" : "learner";
  /* Ask 9: the quote, not just the percentage — what the lesson earned for the
     time already used, the fee on the rest, and the figure that comes back */
  const money = paid > 0 ? (typeof pfRefundQuote === "function" ? pfRefundQuote(b, leaving) : pfRefundOf(paid)) : null;
  const grossPaid = money ? (money.paid != null ? money.paid : money.gross) : 0;
  el.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div>
    <header class="sheet-head">
      <span class="sheet-dot t-red" aria-hidden="true"></span>
      <div class="sheet-title"><b>Cancel “${esc(b.subject || "this session")}”?</b>
        <span class="tiny muted">${esc(b.slot || "")}</span></div>
      <button type="button" class="modal-x" data-cal-close aria-label="Close">${ic("i-x")}</button>
    </header>
    ${
      leaving === "tutor"
        ? money
          ? `<div class="cal-money">
              <div><span>The learner paid</span><b>${pfCalMoney(grossPaid)}</b></div>
              ${
                money.earned
                  ? `<div><span>Time already used (${money.used} min) — you keep</span><b>${pfCalMoney(money.earned)}</b></div>`
                  : ""
              }
              <div><span>Unused part</span><b>${pfCalMoney(money.unearned)}</b></div>
              <div><span>Cancellation fee (on your side)</span><b>none</b></div>
              <div class="tot"><span>Goes back to the learner in full</span><b>${pfCalMoney(money.net)}</b></div>
            </div>
            <p class="tiny muted">You are leaving first. The time already used is still paid for; everything unused goes back to the learner with no percentage taken, because the fee for leaving falls on your side. The admin sends the refund from the M-Pesa portal.</p>`
          : `<p class="small">Nothing has been charged for this session. Cancelling just frees the slot for someone else.</p>`
        : money
        ? `<div class="cal-money">
            <div><span>You paid</span><b>${pfCalMoney(grossPaid)}</b></div>
            ${
              money.earned
                ? `<div><span>Time already used (${money.used} min) — the tutor keeps</span><b>− ${pfCalMoney(money.earned)}</b></div>`
                : ""
            }
            <div><span>Unused part${money.earned ? "" : " (nothing used)"}</span><b>${pfCalMoney(money.unearned)}</b></div>
            <div><span>Cancellation fee (${money.feePct}%)</span><b>− ${pfCalMoney(money.fee)}</b></div>
            <div class="tot"><span>Comes back to you</span><b>${pfCalMoney(money.net)}</b></div>
          </div>
          <p class="tiny muted">You are leaving first, so the fee falls on the unused part. PathFinder's ${money.commissionPct}% comes out of what the tutor earns, never out of your refund. The refund is sent by the admin from the M-Pesa portal — usually the same day, and it is logged here.</p>`
        : `<p class="small">Nothing has been charged for this session, so there is nothing to refund. Cancelling just frees the slot.</p>`
    }
    <label class="flab" for="calCancelWhy">Why are you cancelling?</label>
    <textarea class="input" id="calCancelWhy" rows="3" maxlength="400" placeholder="One line is enough — the tutor and the admin both read it."></textarea>
    <footer class="sheet-foot">
      <button type="button" class="btn btn-danger btn-sm" data-cal-cancel-yes="${esc(String(b.id))}">${ic("i-check", "sm")} Yes, cancel</button>
      <button type="button" class="btn btn-ghost btn-sm" data-cal-close>Keep the session</button>
    </footer>`;
  el.hidden = false;
  el.classList.add("show");
  const ta = el.querySelector("#calCancelWhy");
  if (ta && ta.focus) ta.focus({ preventScroll: true });
}

/* One day, when a cell has more sessions than it can show. */
function pfCalDaySheet(key) {
  const list = pfCalBookings().filter((b) => pfDayKey(b.__when) === key);
  const el = pfCalSheetEl();
  const d = new Date(key + "T00:00:00");
  el.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div>
    <header class="sheet-head"><span class="sheet-dot t-amber" aria-hidden="true"></span>
      <div class="sheet-title"><b>${esc(d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }))}</b>
      <span class="tiny muted">${list.length} session${list.length === 1 ? "" : "s"}</span></div>
      <button type="button" class="modal-x" data-cal-close aria-label="Close">${ic("i-x")}</button></header>
    <div class="sheet-day">${list.map((b) => pfCalPill(b)).join("")}</div>`;
  el.hidden = false;
  el.classList.add("show");
}

/* ---------- wiring: one delegated listener per container ---------- */
const PF_CAL_WIRED = [];
function pfCalWire(root) {
  if (!root || PF_CAL_WIRED.indexOf(root) !== -1) return;
  PF_CAL_WIRED.push(root);
  root.addEventListener("click", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const open = t.closest("[data-cal-open]");
    if (open) {
      pfCalOpen(open.dataset.calOpen);
      return;
    }
    const dayOpen = t.closest("[data-cal-day-open]");
    if (dayOpen) {
      pfCalDaySheet(dayOpen.dataset.calDayOpen);
      return;
    }
    const view = t.closest("[data-cal-view]");
    if (view) {
      PF_CAL.view = view.dataset.calView;
      PF_CAL.cursor = PF_CAL.view === "week" ? new Date() : PF_CAL.view === "month" ? PF_CAL.cursor || new Date() : PF_CAL.cursor;
      pfCalendarRender(root);
      return;
    }
    const step = t.closest("[data-cal-step]");
    if (step) {
      const n = Number(step.dataset.calStep) || 1;
      const d = new Date(PF_CAL.cursor || Date.now());
      if (PF_CAL.view === "week") d.setDate(d.getDate() + 7 * n);
      else {
        /* step from the first of the month: setMonth on the 31st rolls a short
           month over (Dec 31 → "Nov 31" → Dec 1), so the back arrow did
           nothing on the last day of any month longer than the one before it */
        const first = pfCalMonthStart(d);
        first.setMonth(first.getMonth() + n);
        d.setTime(first.getTime());
      }
      PF_CAL.cursor = PF_CAL.view === "week" ? d : pfCalMonthStart(d);
      pfCalendarRender(root);
      return;
    }
    if (t.closest("[data-cal-today]")) {
      PF_CAL.cursor = PF_CAL.view === "month" ? pfCalMonthStart(new Date()) : new Date();
      pfCalendarRender(root);
      return;
    }
  });
}

/* The sheet's own buttons, on the document so the card can be re-rendered. */
document.addEventListener("click", (e) => {
  const t = e.target;
  if (!t || !t.closest) return;
  if (t.closest("[data-cal-close]")) {
    pfCalClose();
    return;
  }
  const ask = t.closest("[data-cal-cancel]");
  if (ask) {
    pfCalCancelAsk(ask.dataset.calCancel);
    return;
  }
  const yes = t.closest("[data-cal-cancel-yes]");
  if (yes) {
    const ta = document.getElementById("calCancelWhy");
    const tutorHere = typeof meRole === "function" && meRole() === "tutor";
    const res =
      tutorHere && typeof pfCancelByTutor === "function"
        ? pfCancelByTutor(yes.dataset.calCancelYes, ta ? ta.value : "")
        : pfCancelBooking(yes.dataset.calCancelYes, ta ? ta.value : "");
    if (!res.ok) {
      toast(res.why, "i-info", true);
      return;
    }
    pfCalClose();
    toast(
      res.refund > 0
        ? tutorHere
          ? "Cancelled. " + pfCalMoney(res.refund) + " goes back to the learner in full."
          : "Cancelled. " + pfCalMoney(res.refund) + " comes back to you — " + pfCalMoney(res.fee) + " is the " + res.feePct + "% fee."
        : "Cancelled. Nothing had been charged.",
      "i-check"
    );
    pfCalendarRender(document.getElementById("sessionsBox"));
    return;
  }
});


/* ---------- what the page does when it opens ---------- */
/* Scheduled sessions (/student/sessions.html): every request, confirmed slot and
   completed session in one place, with chat, reschedule, review and report. */
/* One page for each side of a lesson. A tutor who lands on the learner's address
   (an old notification, a bookmark) is sent to their own; the tutor's address
   asks for a tutor. */
const PF_SESS_TUTOR = PF_PAGE === "tutor-sessions";
if (!PF_SESS_TUTOR && meRole() === "tutor") location.replace(urlFor("tutor-sessions") + location.search + location.hash);
if (!PF_SESS_TUTOR || guard("tutor")) renderMySessions();
/* is this deployment able to take money? asked once, then the card repaints */
if (typeof pfPayBoot === "function") pfPayBoot();
reveal();

/* The lesson room hands the learner here with #pay when a fee has just been
   agreed and signed. Land them on the card that owes it instead of at the top
   of a list they have to read first. */
function pfSessionsPayHash() {
  if (!/pay/i.test(location.hash || "")) return;
  const box = document.getElementById("sessionsBox");
  if (!box) return;
  const card =
    box.querySelector("[data-pay-start]")?.closest("[data-session]") ||
    box.querySelector("[data-pay-demo]")?.closest("[data-session]") ||
    box.querySelector("[data-session]");
  if (!card) return;
  card.classList.add("is-flagged");
  if (typeof card.scrollIntoView === "function") {
    card.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  const pay = card.querySelector("[data-pay-start], [data-pay-demo]");
  if (pay && typeof pay.focus === "function") pay.focus({ preventScroll: true });
}
setTimeout(pfSessionsPayHash, 60);
window.addEventListener("hashchange", pfSessionsPayHash);
