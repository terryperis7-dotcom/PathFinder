/* M-Pesa (Daraja) in the page.
 *
 * The rule this file follows: the browser never decides money. It asks the
 * blueprint question ("may this session be paid, for how much?") to the server,
 * shows what the server says, and shows a receipt only when the server says a
 * receipt exists. There is no local "paid" flag to fake, because payments live in
 * a table this browser cannot write.
 *
 * Modes:
 *   configured      the edge functions answer and the prompt is real
 *   not configured  the deployment has no Daraja secrets — said plainly
 *   demo            no Supabase at all — the panel explains rather than pretending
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

/* The quoted price is the tutor's published rate for one slot — the same number
   the checkout page shows. The server re-derives it and is the one that wins. */
function pfPayAmount(b) {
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

/* ---------- the panel on a session card ---------- */
function pfPayPanel(b) {
  if (!b || meRole() !== "student") return "";
  const row = pfPayRow(b.id);
  const amount = pfPayAmount(b);
  const price = amount ? "KES " + amount : "the tutor's rate";
  const state = (row && row.status) || (b.paid ? "success" : null);

  if (state === "success") {
    const receipt = (row && row.receipt) || b.receipt || "";
    return `<div class="pay-line ok"><span class="chip green" style="font-size:9.5px">${ic("i-check", "sm")} Paid</span>
      <span class="tiny">${esc(price)}${receipt ? " · receipt " + esc(receipt) : ""}</span></div>`;
  }
  if (state === "sent" || state === "pending") {
    return `<div class="pay-line"><span class="chip amber" style="font-size:9.5px">${ic("i-clock", "sm")} Waiting</span>
      <span class="tiny">Prompt sent to ${esc((row && row.masked) || "your phone")}. Enter your M-Pesa PIN, then this card updates itself.</span>
      <button class="btn btn-ghost btn-sm" data-pay-check="${b.id}">${ic("i-refresh", "sm")} Check</button></div>`;
  }
  if (state === "cancelled" || state === "failed" || state === "timeout") {
    const why = (row && row.message) || "Nothing was charged.";
    return `<div class="pay-line bad"><span class="chip red" style="font-size:9.5px">${ic("i-x", "sm")} Not paid</span>
      <span class="tiny">${esc(why)}</span>
      <button class="btn btn-lime btn-sm" data-pay-start="${b.id}">${ic("i-coins", "sm")} Try again</button></div>`;
  }
  if (b.status === "Requested")
    return `<div class="pay-line"><span class="chip amber" style="font-size:9.5px">${ic("i-clock", "sm")} Quoted ${esc(price)}</span>
      <span class="tiny">You pay after the tutor confirms. Nothing is charged now.</span></div>`;
  if (b.status === "Declined") return "";
  if (b.status !== "Confirmed")
    return `<div class="pay-line"><span class="chip" style="font-size:9.5px">${esc(price)}</span>
      <span class="tiny">This session is ${esc(String(b.status || "").toLowerCase())} — no payment is due.</span></div>`;

  /* Confirmed: the real button, or the honest reason there isn't one */
  if (!sb.enabled())
    return `<div class="pay-line"><span class="chip" style="font-size:9.5px">${ic("i-coins", "sm")} ${esc(price)}</span>
      <span class="tiny">M-Pesa needs the hosted build. In this demo nothing is charged and no prompt is sent.</span></div>`;
  const cfg = PF_PAY.cfg;
  if (cfg && cfg.configured === false) {
    /* two different truths: secrets missing, or no functions deployed at all */
    const why =
      cfg.mode === "unreachable"
        ? "M-Pesa is not available on this deployment yet. Nothing is charged."
        : "M-Pesa is not switched on for this deployment yet. Nothing is charged — the PathFinder team has the setup steps.";
    return `<div class="pay-line"><span class="chip" style="font-size:9.5px">${ic("i-coins", "sm")} ${esc(price)}</span>
      <span class="tiny">${esc(why)}</span></div>`;
  }
  return `<div class="pay-line"><span class="chip lime" style="font-size:9.5px">${ic("i-coins", "sm")} ${esc(price)}</span>
    <span class="tiny">Pay the tutor directly by M-Pesa. The receipt lands on this card.</span>
    <button class="btn btn-lime btn-sm" data-pay-start="${b.id}">${ic("i-coins", "sm")} Pay with M-Pesa</button></div>`;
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
  b.paid = true;
  if (receipt) b.receipt = receipt;
  save();
}

function pfPayWire(root) {
  if (!root) return;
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

/* Ask once per visit, then repaint so the button appears if it can work. */
function pfPayBoot() {
  if (!sb.enabled()) {
    PF_PAY.cfg = { configured: false, mode: "demo" };
    return;
  }
  /* nothing to ask about: a tutor never pays, and a learner with no confirmed
     session has no button to draw. Saves a request — and a console line — on
     every page that shows session cards. */
  const payable = (S.bookings || []).some((b) => b.status === "Confirmed");
  if (meRole() !== "student" || !payable) {
    PF_PAY.cfg = null;
    return;
  }
  pfPayConfig(false).then(() => {
    if (typeof renderMySessions === "function" && $("#sessionsBox")) renderMySessions();
  });
}
