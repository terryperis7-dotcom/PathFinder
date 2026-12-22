/* M-Pesa (Daraja) in the page, and the simulator that stands in for it.
 *
 * Two modes, one shape:
 *   live   the Daraja functions answer; the learner gets a real STK prompt and
 *          the receipt is the one Safaricom returns
 *   demo   no Daraja secrets (or no Supabase at all); the same card, the same
 *          waiting state, the same success screen, with a DEMO receipt and a
 *          DEMO label everywhere. No money moves, and nothing pretends it did.
 *
 * Either way the browser never decides the amount. The price comes from the
 * session (rate × minutes used), the row is written server-side, and the card
 * only shows a receipt when one exists. A successful payment moves the session
 * from Ended to Paid through pfMove(), the one writer of a phase — the same
 * move the database makes on a real callback (payments_settle in schema.sql).
 *
 * Modes are decided in pfPayMode(), never per button, so a page cannot show a
 * demo path where a real prompt was available.
 */
const PF_PAY = { cfg: null, cfgAt: 0, rows: {}, timers: {} };

/* Mirrors supabase/functions/_shared/daraja.ts normaliseMsisdn(). Kept in step by
   tests/mpesa.test.js, which runs both over the same samples. */
function pfPayNormalise(raw) {
  const d = String(raw || "").replace(/[^\d]/g, "");
  if (/^0(7|1)\d{8}$/.test(d)) return "254" + d.slice(1);
  if (/^(7|1)\d{8}$/.test(d)) return "254" + d;
  if (/^254(7|1)\d{8}$/.test(d)) return d;
  if (/^00254(7|1)\d{8}$/.test(d)) return d.slice(2);
  return null;
}
function pfPayMask(msisdn) {
  const n = String(msisdn || "");
  return n.length < 9 ? "•••" : n.slice(0, 4) + "•••" + n.slice(-3);
}

/* The quoted price is the tutor's hourly rate applied to the minutes this
   session used (or to the agreed length if it never ran). The server works the
   same sum out from the timestamps in the bookings row and is the one that wins;
   see pfSessFee() in session.js and amountForSession() in _shared/rules.ts. */
function pfPayAmount(b) {
  if (typeof pfSessFee === "function") return pfSessFee(b);
  const t = (PF_TUTORS || []).find((x) => x.id === (b && b.tutorId)) || {};
  const n = Math.round(Number(t.rate));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function pfPayRow(bid) {
  return PF_PAY.rows[String(bid)] || null;
}
function pfPaySet(bid, patch) {
  const k = String(bid);
  PF_PAY.rows[k] = Object.assign({}, PF_PAY.rows[k] || {}, patch);
  return PF_PAY.rows[k];
}

function pfPayTutorName(b) {
  const t = (PF_TUTORS || []).find((x) => x.id === (b && b.tutorId)) || {};
  return t.name || (b && b.tutor) || "Tutor";
}

/* live | demo | asking — the deployment's answer, not the page's */
function pfPayMode() {
  if (!sb.enabled()) return "demo"; /* no backend at all: this is the simulator */
  const cfg = PF_PAY.cfg;
  if (!cfg) return "asking";
  return cfg.configured ? "live" : "demo";
}
/* the demo receipt: unmistakable, and useless anywhere else */
function pfPayReceipt() {
  return (
    "DEMO" +
    new Date().toISOString().slice(2, 10).replace(/-/g, "") +
    Math.random().toString(36).slice(2, 6).toUpperCase()
  );
}
/* What the ledger reads. One row per attempt, kept on the device and, when the
   hosted build is signed in, written to payments as a demo row too. */
function pfPayRecord(b, amount, receipt, masked, status) {
  S.payments = Array.isArray(S.payments) ? S.payments : [];
  const row = {
    id: "pay-" + Date.now(),
    bookingId: b.id,
    subject: b.subject || "Session",
    learner: b.learner || (typeof meName === "function" ? meName() : "Learner"),
    tutor: pfPayTutorName(b),
    tutorId: b.tutorId || "",
    amount: amount,
    masked: masked || "",
    status: status || "success",
    mode: "demo",
    receipt: receipt || "",
    minutes: typeof pfSessMinutesBilled === "function" ? pfSessMinutesBilled(b) : 0,
    ts: Date.now()
  };
  S.payments.unshift(row);
  S.payments = S.payments.slice(0, 200);
  save();
  if (status === "success" && typeof push === "function") push("payment", row);
  return row;
}

/* One question per page visit: is this deployment able to take money? */
async function pfPayConfig(force) {
  if (!sb.enabled()) return { configured: false, mode: "demo" };
  if (!force && PF_PAY.cfg && Date.now() - PF_PAY.cfgAt < 60000) return PF_PAY.cfg;
  try {
    const cfg = await sb.fn("mpesa-config", {});
    PF_PAY.cfg = cfg && typeof cfg.configured === "boolean" ? cfg : { configured: false, mode: "unknown" };
  } catch (e) {
    PF_PAY.cfg = { configured: false, mode: "unreachable" };
  }
  PF_PAY.cfgAt = Date.now();
  return PF_PAY.cfg;
}

/* ---------- the panel on a session card ----------
   One line per phase. The pay button only exists in Ended; before that the card
   says why, and after that it carries the receipt. */
function pfPayPanel(b) {
  if (!b || meRole() !== "student") return "";
  const phase = pfPhase(b);
  const row = pfPayRow(b.id);
  const amount = pfPayAmount(b);
  const price = amount ? "KES " + amount : "the tutor's rate";
  const state = (row && row.status) || null;
  const mode = pfPayMode();

  if (pfIsPaid(b)) {
    const receipt = (row && row.receipt) || b.receipt || "";
    return `<div class="pay-line ok"><span class="chip green" style="font-size:9.5px">${ic("i-check", "sm")} Paid</span>
      <span class="tiny">${esc(price)}${receipt ? " · receipt " + esc(receipt) : ""}${b.receipt && String(b.receipt).indexOf("DEMO") === 0 ? " · DEMO" : ""}</span></div>`;
  }
  if (state === "pending" || state === "sent") {
    return `<div class="pay-line"><span class="chip amber" style="font-size:9.5px">${ic("i-clock", "sm")} Waiting</span>
      <span class="tiny">${esc((row && row.message) || "Prompt sent to " + ((row && row.masked) || "your phone") + ". Enter your M-Pesa PIN.")}</span>
      ${mode === "live" ? `<button class="btn btn-ghost btn-sm" data-pay-check="${b.id}">${ic("i-refresh", "sm")} Check</button>` : ""}</div>`;
  }
  if (state === "cancelled" || state === "failed" || state === "timeout") {
    const why = (row && row.message) || "Nothing was charged.";
    return `<div class="pay-line bad"><span class="chip red" style="font-size:9.5px">${ic("i-x", "sm")} Not paid</span>
      <span class="tiny">${esc(why)}</span>
      <button class="btn btn-lime btn-sm" data-pay-start="${b.id}">${ic("i-coins", "sm")} Try again</button></div>`;
  }
  if (phase === "Requested")
    return `<div class="pay-line"><span class="chip amber" style="font-size:9.5px">${ic("i-clock", "sm")} Quoted ${esc(price)}</span>
      <span class="tiny">You pay after the session runs — the price follows the minutes used. Nothing is charged now.</span></div>`;
  if (phase === "Declined" || phase === "Cancelled")
    return `<div class="pay-line"><span class="chip" style="font-size:9.5px">${ic("i-info", "sm")} ${esc(pfPhaseWord(phase))}</span>
      <span class="tiny">No payment is due for this session.</span></div>`;

  const st = pfSessState(b);
  if (phase === "Running" || st === "running" || st === "overtime") {
    const left = st === "overtime" ? "time is up" : pfSessClockText(b);
    return `<div class="pay-line"><span class="chip lime" style="font-size:9.5px">${ic("i-clock", "sm")} In session · ${esc(left)}</span>
      <span class="tiny">Payment opens when the session is finished. ${esc(pfSessUsedMin(b))} minute${pfSessUsedMin(b) === 1 ? "" : "s"} so far${pfSessFeeSoFar(b) ? " · KES " + esc(pfSessFeeSoFar(b)) : ""}.</span></div>`;
  }
  if (phase === "Confirmed")
    return `<div class="pay-line"><span class="chip" style="font-size:9.5px">${ic("i-coins", "sm")} ${esc(price)}</span>
      <span class="tiny">Nothing is charged until the call runs. Join the call and pay for the minutes it used.</span></div>`;

  /* Ended: the money surface. Live asks Safaricom; demo says so out loud. */
  if (mode === "live")
    return `<div class="pay-line"><span class="chip lime" style="font-size:9.5px">${ic("i-coins", "sm")} ${esc(price)}</span>
      <span class="tiny">Pay the tutor directly by M-Pesa. The receipt lands on this card.</span>
      <button class="btn btn-lime btn-sm" data-pay-start="${b.id}">${ic("i-coins", "sm")} Pay with M-Pesa</button></div>`;
  if (mode === "asking")
    return `<div class="pay-line"><span class="chip" style="font-size:9.5px">${ic("i-coins", "sm")} ${esc(price)}</span>
      <span class="tiny">Checking how this deployment takes payments…</span></div>`;
  return `<div class="pay-line"><span class="chip lime" style="font-size:9.5px">${ic("i-coins", "sm")} ${esc(price)} <b>DEMO</b></span>
    <span class="tiny">The simulator walks the whole payment — pending, then a receipt — so the flow can be seen end to end. No money moves.</span>
    <button class="btn btn-lime btn-sm" data-pay-demo="${b.id}">${ic("i-coins", "sm")} Pay · demo</button></div>`;
}

/* ---------- the demo simulator ----------
   Same three beats as Safaricom: ask, wait, answer. The wait is on a timer, the
   receipt is generated here and marked DEMO, and the session moves Ended → Paid
   through pfMove() — exactly the move the database makes on a real callback. */
function pfPayDemoModal(b) {
  const amount = pfPayAmount(b);
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">
      <span class="tile lime">${ic("i-coins", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">Pay ${esc(amount ? "KES " + amount : "the tutor's rate")} · demo</h3>
        <p class="tiny muted">This deployment has no Daraja keys, so this is the simulator: the same screens, a DEMO receipt, and no money moving anywhere.</p></div>
      <button class="modal-x" data-close type="button" aria-label="Close">${ic("i-x")}</button></div>
    <label class="flab" for="payPhone">Safaricom number</label>
    <input class="input" id="payPhone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="0712 345 678" value="" />
    <div id="payErr" class="alert-red" style="display:none;margin-top:10px"></div>
    <div class="alert-mock" style="margin-top:12px;font-size:12.5px">${ic("i-info", "sm")} <b>DEMO</b> — no prompt is sent, nothing is charged, and the receipt says so.</div>
    <div style="display:flex;gap:10px;margin-top:16px"><button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-lime" id="payDemoGo" style="margin-left:auto">${ic("i-send", "sm")} Send the demo prompt</button></div>`);
  const go = () => pfPayDemoStart(b, ($("#payPhone") && $("#payPhone").value) || "");
  if ($("#payDemoGo")) $("#payDemoGo").addEventListener("click", go);
  if ($("#payPhone"))
    $("#payPhone").addEventListener("keydown", (e) => {
      if (e.key === "Enter") go();
    });
}

/* The answer screen. It states what happened in the order a person reads it:
   the amount, the session, the receipt, and that it was a demo. */
function pfPaySuccessHTML(b, amount, receipt) {
  return `<div style="display:flex;gap:12px;align-items:center;margin-bottom:10px">
      <span class="tile lime">${ic("i-check", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:19px">Payment successful</h3>
        <p class="tiny muted">${esc(b.subject || "Session")} with ${esc(pfPayTutorName(b))} · ${esc(pfSessMinutesBilled ? pfSessMinutesBilled(b) : "")} minutes</p></div>
      <button class="modal-x" data-close type="button" aria-label="Close">${ic("i-x")}</button></div>
    <div class="ac-kpi" style="margin-bottom:10px"><b>KES ${esc(amount)}</b><span>paid</span><small>receipt ${esc(receipt)}</small></div>
    <div class="ac-list">
      <div class="ac-li"><span class="ac-dot green">${ic("i-check")}</span><div class="ac-mid"><b>Session marked paid</b><span>The tutor sees it as Paid. The card in My sessions keeps the receipt.</span></div></div>
      <div class="ac-li"><span class="ac-dot sky">${ic("i-file")}</span><div class="ac-mid"><b>In the ledger</b><span>The admin console lists it under Payments with the same receipt.</span></div></div>
      <div class="ac-li"><span class="ac-dot amber">${ic("i-info")}</span><div class="ac-mid"><b>This was the demo</b><span>No M-Pesa prompt was sent and no money moved. Add the Daraja secrets and the same button charges for real.</span></div></div>
    </div>
    <div style="display:flex;gap:10px;margin-top:16px">
      <button class="btn btn-ghost" data-close>Done</button>
      <a class="btn btn-lime" style="margin-left:auto" href="${typeof urlFor === "function" ? urlFor("sessions") : "../student/sessions.html"}">${ic("i-cal", "sm")} My sessions</a>
    </div>`;
}

async function pfPayDemoStart(b, phoneRaw) {
  const err = $("#payErr");
  const say = (m) => {
    if (err) {
      err.textContent = m;
      err.style.display = m ? "block" : "none";
    } else toast(m, "i-info", true);
  };
  const msisdn = pfPayNormalise(phoneRaw);
  if (!msisdn) return say("Enter a Safaricom number, for example 0712 345 678.");
  if (pfPhase(b) !== "Ended")
    return say("This session is " + pfPhaseWord(pfPhase(b)).toLowerCase() + " — finish it first.");
  const amount = pfPayAmount(b);
  if (!amount) return say("This session has no price yet: the tutor's rate is missing.");
  const masked = pfPayMask(msisdn);
  const btn = $("#payDemoGo");
  if (btn) btn.disabled = true;

  /* beat one: asked */
  pfPaySet(b.id, {
    status: "sent",
    masked: masked,
    amount: amount,
    message: "Demo prompt sent. Enter your PIN on the phone…"
  });
  closeModal();
  toast("Demo prompt sent to " + masked, "i-coins");
  if (typeof renderMySessions === "function") renderMySessions();
  if ($("#inboxBox") && typeof renderInbox === "function") renderInbox();

  /* beat two: the wait, on a timer rather than on the reader's patience */
  await new Promise((r) => setTimeout(r, 2200));

  /* beat three: the answer */
  const receipt = pfPayReceipt();
  pfPaySet(b.id, { status: "success", receipt: receipt, amount: amount, message: "Demo payment." });
  pfPayRecord(b, amount, receipt, masked, "success");
  if (typeof pfMove === "function") pfMove(b, "Paid", { receipt: receipt, by: "system" });
  else {
    b.status = "Paid";
    b.paid = true;
    b.receipt = receipt;
    save();
  }
  if (typeof pfEvent === "function") pfEvent("payment_success", { amount: amount });
  if (typeof pfNotify === "function")
    pfNotify({
      to: "tutor",
      kind: "system",
      from: "M-Pesa · demo",
      title: "A session was paid for",
      body: (b.subject || "Session") + " · KES " + amount + " · receipt " + receipt + " (DEMO)",
      link: "sessions"
    });
  openModal(pfPaySuccessHTML(b, amount, receipt));
  if (typeof renderMySessions === "function") renderMySessions();
  if ($("#inboxBox") && typeof renderInbox === "function") renderInbox();
  if (typeof pfSessionPageRepaint === "function") pfSessionPageRepaint();
  if (typeof renderRoom === "function" && document.getElementById("roomBox")) renderRoom();
}

/* ---------- starting a payment ---------- */
function pfPayModal(b) {
  const amount = pfPayAmount(b);
  const place = amount ? "KES " + amount : "the tutor's rate";
  openModal(`<div style="display:flex;gap:12px;align-items:center;margin-bottom:8px">
      <span class="tile lime">${ic("i-coins", "lg")}</span>
      <div style="flex:1;min-width:0"><h3 style="font-size:18px">Pay ${esc(place)} with M-Pesa</h3>
        <p class="tiny muted">Safaricom sends the prompt to the number below. The money goes to PathFinder's paybill — paying tutors out is a separate step that this build does not do, and it is not escrow.</p></div>
      <button class="modal-x" data-close>${ic("i-x")}</button></div>
    <label class="flab" for="payPhone">Safaricom number</label>
    <input class="input" id="payPhone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="0712 345 678" />
    <div id="payErr" class="alert-red" style="display:none;margin-top:10px"></div>
    <div class="alert-violet" style="margin-top:12px;font-size:12.5px">${ic("i-shield", "sm")}
      We keep <b>${esc(pfPayMask("254700000000"))}</b>-style masks, never the whole number. The prompt is the only place it is used.</div>
    <div style="display:flex;gap:10px;margin-top:16px"><button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-lime" id="payGo" style="margin-left:auto">${ic("i-send", "sm")} Send the prompt</button></div>`);
  const go = () => pfPayStart(b, ($("#payPhone") && $("#payPhone").value) || "");
  if ($("#payGo")) $("#payGo").addEventListener("click", go);
  if ($("#payPhone"))
    $("#payPhone").addEventListener("keydown", (e) => {
      if (e.key === "Enter") go();
    });
}

async function pfPayStart(b, phoneRaw) {
  const err = $("#payErr");
  const say = (m) => {
    if (err) {
      err.textContent = m;
      err.style.display = m ? "block" : "none";
    } else toast(m, "i-info", true);
  };
  const msisdn = pfPayNormalise(phoneRaw);
  if (!msisdn) return say("Enter a Safaricom number, for example 0712 345 678.");
  const bid = Number(b && b.id);
  if (!bid) return say("This session has no database row, so there is nothing to pay against.");
  const btn = $("#payGo");
  if (btn) btn.disabled = true;
  pfPaySet(bid, { status: "pending", message: "Asking Safaricom…", masked: pfPayMask(msisdn) });
  if (typeof renderMySessions === "function") renderMySessions();
  try {
    const r = await sb.fn("mpesa-stk", { booking_id: bid, phone: msisdn });
    pfPaySet(bid, {
      status: "sent",
      masked: r.masked || pfPayMask(msisdn),
      checkout: r.checkout_request_id,
      amount: r.amount_kes,
      message: r.message || "Check your phone for the M-Pesa prompt."
    });
    closeModal();
    toast("Prompt sent — enter your M-Pesa PIN", "i-coins");
    if (typeof pfEvent === "function") pfEvent("payment_started", { amount: r.amount_kes || 0 });
    pfPayPoll(bid, r.checkout_request_id);
  } catch (e) {
    const code = e && e.code;
    const msg =
      code === "not_configured"
        ? "M-Pesa is not configured on this deployment yet."
        : (e && e.message) || "Could not start the payment.";
    pfPaySet(bid, { status: code === "not_configured" ? null : "failed", message: msg });
    say(msg);
    if (btn) btn.disabled = false;
  }
  if (typeof renderMySessions === "function") renderMySessions();
  if (typeof renderInbox === "function" && $("#inboxBox")) renderInbox();
}

/* Poll for the answer. The page is only a reader here: the row is written by the
   callback (or by the status function when the callback never came). */
function pfPayPoll(bid, checkoutId) {
  const k = String(bid);
  if (PF_PAY.timers[k]) clearInterval(PF_PAY.timers[k]);
  let n = 0;
  const tick = async () => {
    n++;
    try {
      const r = await sb.fn("mpesa-status", { checkout_request_id: checkoutId });
      const st = r && r.status;
      if (st && st !== "pending" && st !== "sent") {
        clearInterval(PF_PAY.timers[k]);
        delete PF_PAY.timers[k];
        pfPaySet(bid, { status: st, receipt: r.receipt || "", message: r.message || "" });
        if (st === "success") {
          if (typeof markBookingPaid === "function") markBookingPaid(bid, r.receipt || "");
          toast("Paid — receipt " + (r.receipt || "on the way"), "i-check");
          if (typeof pfEvent === "function") pfEvent("payment_success", { amount: r.amount_kes || 0 });
        } else if (typeof pfEvent === "function") pfEvent("payment_" + st);
        if (typeof renderMySessions === "function") renderMySessions();
        if (typeof renderInbox === "function" && $("#inboxBox")) renderInbox();
      } else {
        pfPaySet(bid, { status: "sent", message: (r && r.message) || "Waiting for Safaricom…" });
        if (typeof renderMySessions === "function" && n % 2 === 0) renderMySessions();
      }
    } catch (e) {
      /* a blip is not an answer: keep waiting until the attempt limit */
      if (n >= 20) {
        clearInterval(PF_PAY.timers[k]);
        delete PF_PAY.timers[k];
        pfPaySet(bid, {
          status: "timeout",
          message: "No answer from Safaricom. If the prompt appeared, check your M-Pesa messages; otherwise try again."
        });
        if (typeof renderMySessions === "function") renderMySessions();
      }
    }
    if (n >= 20 && PF_PAY.timers[k]) {
      clearInterval(PF_PAY.timers[k]);
      delete PF_PAY.timers[k];
    }
  };
  tick();
  PF_PAY.timers[k] = setInterval(tick, 4000);
}

/* The local copy of "this session is paid" — a mirror of the server row, used by
   the card and by the tutor ledger. It is never the proof: the proof is the row
   the server wrote, with a receipt number. */
function markBookingPaid(bid, receipt) {
  const b = (S.bookings || []).find((x) => String(x.id) === String(bid));
  if (!b) return;
  /* a real receipt moves the phase too, so every page agrees with the database */
  if (typeof pfMove === "function" && pfCanMove(b, "Paid", "system"))
    pfMove(b, "Paid", { receipt: receipt, by: "system" });
  else {
    b.status = "Paid";
    b.paid = true;
    if (receipt) b.receipt = receipt;
    save();
  }
}

function pfPayWire(root) {
  if (!root) return;
  $$("[data-pay-demo]", root).forEach((btn) =>
    btn.addEventListener("click", () => {
      const b = (S.bookings || []).find((x) => String(x.id) === String(btn.dataset.payDemo));
      if (b) pfPayDemoModal(b);
    })
  );
  $$("[data-pay-start]", root).forEach((btn) =>
    btn.addEventListener("click", () => {
      const b = (S.bookings || []).find((x) => String(x.id) === String(btn.dataset.payStart));
      if (b) pfPayModal(b);
    })
  );
  $$("[data-pay-check]", root).forEach((btn) =>
    btn.addEventListener("click", async () => {
      const bid = btn.dataset.payCheck;
      const row = pfPayRow(bid);
      if (!row || !row.checkout) return toast("Nothing to check for this session", "i-info");
      btn.disabled = true;
      try {
        const r = await sb.fn("mpesa-status", { checkout_request_id: row.checkout });
        pfPaySet(bid, { status: r.status, receipt: r.receipt || "", message: r.message || "" });
        if (r.status === "success") markBookingPaid(bid, r.receipt || "");
        toast(r.message || "Checked", r.status === "success" ? "i-check" : "i-info");
      } catch (e) {
        toast((e && e.message) || "Could not check", "i-info", true);
      }
      btn.disabled = false;
      if (typeof renderMySessions === "function") renderMySessions();
    })
  );
}

/* ---------- the receipt ----------
   "Open the receipt" used to open the room, which is not a receipt. What a
   learner needs after paying is the document: who was paid, for what, how many
   minutes, how much, and the code a parent can be shown. It is built from the
   ledger row so the figures are the same ones the admin console lists. */
function pfReceiptFor(b) {
  const rows = Array.isArray(S.payments) ? S.payments : [];
  const ledger = rows.find((r) => String(r.bookingId) === String(b && b.id)) || {};
  const live = pfPayRow(b && b.id) || {};
  const code = ledger.receipt || live.receipt || (b && b.receipt) || "";
  const amount = Number(ledger.amount || live.amount || 0) || pfPayAmount(b);
  const minutes =
    Number(ledger.minutes || 0) || (typeof pfSessMinutesBilled === "function" ? pfSessMinutesBilled(b) : 0);
  const ts = Number(ledger.ts || (b && b.endedAt) || (b && b.paidAt) || 0) || Date.now();
  const learner =
    ledger.learner ||
    (b && b.learner) ||
    (typeof meName === "function" && meRole() === "student" ? meName() : "Learner");
  const tutor = ledger.tutor || (b && b.tutor) || pfPayTutorName(b);
  return {
    code,
    demo: !code || /^DEMO/i.test(code),
    amount,
    minutes,
    ts,
    learner,
    tutor,
    subject: (b && b.subject) || ledger.subject || "Tutoring session",
    phone: ledger.masked || live.masked || "",
    bookingId: (b && b.id) || ledger.bookingId || ""
  };
}
function pfReceiptDate(ts) {
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, "0");
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const h = d.getHours();
  const ap = h >= 12 ? "PM" : "AM";
  return `${pad(d.getDate())} ${months[d.getMonth()]} ${d.getFullYear()} · ${((h + 11) % 12) + 1}:${pad(
    d.getMinutes()
  )} ${ap}`;
}
function pfReceiptHTML(b) {
  const r = pfReceiptFor(b);
  const line = (k, v, mono) =>
    `<div class="rcpt-row"><span>${esc(k)}</span><b${mono ? ' class="rcpt-mono"' : ""}>${esc(v)}</b></div>`;
  return `<div class="rcpt" id="rcptSheet">
      <div class="rcpt-head">
        <span class="rcpt-brand">${ic("i-coins", "sm")} Pathfinder · M-Pesa</span>
        <button class="modal-x" data-close type="button" aria-label="Close">${ic("i-x")}</button>
      </div>
      <div class="rcpt-amount"><small>Amount paid</small><b>KES ${esc(r.amount || "—")}</b>
        <span class="rcpt-stamp">${ic("i-check", "sm")} PAID</span></div>
      <div class="rcpt-perf" aria-hidden="true"></div>
      ${line("Receipt no.", r.code || "—", true)}
      ${line("Date", pfReceiptDate(r.ts))}
      ${line("Session", r.subject)}
      ${line("Minutes billed", String(r.minutes || "—"))}
      ${line("Learner", r.learner)}
      ${line("Paid to", r.tutor)}
      ${r.phone ? line("From", r.phone, true) : ""}
      ${line("Reference", "Session " + r.bookingId, true)}
      <div class="rcpt-perf" aria-hidden="true"></div>
      <p class="rcpt-note">${ic("i-info", "sm")} ${
        r.demo
          ? "<b>Demo receipt.</b> No money moved — this deployment has no Daraja keys, so the whole payment ran in the simulator."
          : "Paid through M-Pesa. Keep this receipt for your records."
      }</p>
      <div class="rcpt-acts">
        <button class="btn btn-ghost btn-sm" data-close type="button">Close</button>
        <button class="btn btn-dark btn-sm" id="rcptPrint" type="button">${ic("i-file", "sm")} Print</button>
      </div>
    </div>`;
}
function pfReceiptModal(b) {
  if (!b) return toast("That receipt is not on this device.", "i-info", true);
  openModal(pfReceiptHTML(b));
  const pr = document.getElementById("rcptPrint");
  if (pr)
    pr.addEventListener("click", () => {
      try {
        window.print();
      } catch (e) {
        toast("Printing is blocked in this preview.", "i-info");
      }
    });
}
/* One listener for every "Open the receipt" in the app. */
function pfReceiptWire() {
  if (window.PF_RCPT_WIRED) return;
  window.PF_RCPT_WIRED = true;
  document.addEventListener("click", (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const btn = t.closest("[data-receipt]");
    if (!btn) return;
    e.preventDefault();
    const b = (S.bookings || []).find((x) => String(x.id) === String(btn.dataset.receipt));
    pfReceiptModal(b);
  });
}

/* Ask once per visit, then repaint so the button appears if it can work. */
function pfPayBoot() {
  if (!sb.enabled()) {
    PF_PAY.cfg = { configured: false, mode: "demo" };
    return;
  }
  /* nothing to ask about: a tutor never pays, and a learner with no confirmed
     session has no button to draw. Saves a request — and a console line — on
     every page that shows session cards. */
  const payable = (S.bookings || []).some((b) => pfIs(b, ["Confirmed", "Ended"]));
  if (meRole() !== "student" || !payable) {
    PF_PAY.cfg = null;
    return;
  }
  pfPayConfig(false).then(() => {
    if (typeof renderMySessions === "function" && $("#sessionsBox")) renderMySessions();
  });
}

/* every page with a session card can show a receipt */
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", pfReceiptWire);
else pfReceiptWire();
