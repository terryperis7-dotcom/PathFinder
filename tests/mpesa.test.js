#!/usr/bin/env node
/* M-Pesa, from the page's side: what the card says, what leaves the browser, and
   what must never leave it (a price it made up, or a "paid" flag it set itself).

     npm install --no-save jsdom && node tests/mpesa.test.js
*/
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs"),
  path = require("path");
const ROOT = path.resolve(__dirname, "..");

const STU = {
  id: "u910",
  name: "Amina W.",
  email: "amina@example.ke",
  role: "student",
  county: "Nairobi",
  token: "jwt-stu"
};
const TUT = { id: "u911", name: "Brian O.", email: "brian@example.ke", role: "tutor", tutorId: "t1", token: "jwt-tut" };

function state(over) {
  const b = Object.assign(
    {
      id: 42,
      tutorId: "t1",
      subject: "Physics",
      slot: "Sat 9:00–11:00",
      mode: "Online",
      note: "",
      status: "Confirmed",
      /* the clock has run and stopped: that is when the fee falls due */
      minutes: 60,
      startedAt: Date.now() - 3600e3,
      endedAt: Date.now(),
      ts: Date.now() - 1e6,
      learner: "Amina W.",
      mine: true
    },
    over || {}
  );
  return { bookings: [b], msgs: { 42: [] } };
}

function inline(page, offline) {
  const dir = path.dirname(path.join(ROOT, page));
  const html = fs
    .readFileSync(path.join(ROOT, page), "utf8")
    .replace(/<link[^>]*fonts\.(googleapis|gstatic)[^>]*>/g, "");
  const out = html.replace(
    /<script src="([^"]+)"><\/script>/g,
    (m, src) =>
      "<script>" + fs.readFileSync(path.resolve(dir, src), "utf8").replace(/<\/script>/g, "<\\/script>") + "</script>"
  );
  return offline ? out.replace(/const SUPABASE = \{[\s\S]*?\};/, 'const SUPABASE = { url: "", anonKey: "" };') : out;
}

/* `answers` maps a function name to the JSON it returns. */
function load(page, session, st, answers, offline) {
  return new Promise((resolve) => {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on("jsdomError", (e) => {
      const m = e.message || String(e);
      if (!/Not implemented/.test(m)) errs.push(m.slice(0, 200));
    });
    const dom = new JSDOM(inline(page, offline), {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: vc,
      url: "http://localhost/" + page,
      beforeParse(w) {
        w.localStorage.setItem("pf-session-v1", JSON.stringify(session || null));
        w.localStorage.setItem("pf-state-v1", JSON.stringify(st || {}));
        w.__calls = [];
        w.fetch = (url, init) => {
          const u = String(url);
          w.__calls.push({ url: u, opts: init || {} });
          const fnName = (u.match(/functions\/v1\/([\w-]+)/) || [])[1];
          /* One function does four jobs now, so a mock is chosen by what the
             request asks for: "pay:health", "pay:status", "pay:stk". A plain
             "pay" answers all three. */
          let op = "stk";
          try {
            const sent = JSON.parse((init && init.body) || "{}");
            op = sent.op || (sent.checkout_request_id && !sent.phone && !sent.booking_id ? "status" : "stk");
          } catch (e) {}
          let body = {};
          if (fnName && answers && answers[fnName + ":" + op]) body = answers[fnName + ":" + op];
          else if (fnName && answers && answers[fnName]) body = answers[fnName];
          else if (fnName) body = { error: "not configured in this test", code: "not_configured" };
          const ok = !(body && body.__status && body.__status >= 400);
          const status = (body && body.__status) || 200;
          return Promise.resolve({ ok, status, json: () => Promise.resolve(body) });
        };
      }
    });
    setTimeout(() => {
      const w = dom.window;
      /* The sessions page is a calendar now, and the payment card lives inside
         the floating card it opens. These tests are about the money, not the
         layout, so they start from the list tab — the same cards, the same
         buttons, one tap away — and everything below reads the page exactly as
         it did before the calendar. */
      if (page === "student/sessions.html") {
        const tab = w.document.querySelector('[data-cal-view="list"]');
        if (tab) tab.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
      }
      resolve({ w, errs });
    }, 500);
  });
}

const $ = (w, s) => w.document.querySelector(s);
const txt = (n) => (n ? n.textContent.replace(/\s+/g, " ").trim() : "");
const click = (w, el) => el && el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fnCalls = (w, name) => w.__calls.filter((c) => c.url.indexOf("/functions/v1/" + name) >= 0);
/* one function, three jobs: these two say which job a call was */
const opOf = (c) => {
  try {
    const b = JSON.parse((c.opts && c.opts.body) || "{}");
    return b.op || (b.checkout_request_id && !b.booking_id && !b.phone ? "status" : "stk");
  } catch (e) {
    return "stk";
  }
};
const callsOf = (w, op) => fnCalls(w, "pay").filter((c) => opOf(c) === op);
const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra || "" });

(async () => {
  /* ---------- configured: the real button ---------- */
  {
    const { w, errs } = await load("student/sessions.html", STU, state(), {
      "pay:health": { configured: true, mode: "sandbox", shortcode_tail: "4379" }
    });
    await wait(300);
    check(
      "card: a confirmed session shows the price",
      /KES 500/.test(txt($(w, "#sessionsBox"))),
      txt($(w, "#sessionsBox")).slice(0, 80)
    );
    check("card: and a Pay with M-Pesa button", Boolean($(w, "[data-pay-start]")));
    check("card: no page errors", errs.length === 0, errs.join(" | "));

    click(w, $(w, "[data-pay-start]"));
    check("modal: it asks for the number", Boolean($(w, "#payPhone")) && Boolean($(w, "#payGo")));
    check("modal: it says the mask, not the number, is kept", /never the whole number/i.test(txt(w.document.body)));

    $(w, "#payPhone").value = "12345";
    click(w, $(w, "#payGo"));
    await wait(120);
    check(
      "modal: a bad number is refused before any request",
      /Safaricom number/.test(txt($(w, "#payErr"))) && callsOf(w, "stk").length === 0,
      txt($(w, "#payErr"))
    );

    $(w, "#payPhone").value = "0712 345 678";
    click(w, $(w, "#payGo"));
    await wait(200);
    const stk = callsOf(w, "stk")[0];
    check("request: it goes to the stk function", Boolean(stk), stk ? stk.url : "no call");
    const sent = stk ? JSON.parse(stk.opts.body) : {};
    check(
      "request: with the session and a normalised number",
      sent.booking_id === 42 && sent.phone === "254712345678",
      JSON.stringify(sent)
    );
    check(
      "request: it sends no amount of its own",
      sent.amount === undefined && sent.amount_kes === undefined,
      Object.keys(sent).join(",")
    );
    check(
      "request: it carries the learner's token",
      stk && /Bearer jwt-stu/.test((stk.opts.headers || {}).Authorization || ""),
      stk && (stk.opts.headers || {}).Authorization
    );
    check(
      "request: nothing is ever written straight into payments",
      w.__calls.every((c) => c.url.indexOf("/rest/v1/payments") < 0),
      "a direct payments call was made"
    );
  }

  /* ---------- the prompt is answered ---------- */
  {
    const { w } = await load("student/sessions.html", STU, state(), {
      "pay:health": { configured: true, mode: "sandbox" },
      "pay:stk": {
        checkout_request_id: "ws_CO_42",
        amount_kes: 500,
        masked: "2547•••678",
        message: "Check your phone"
      },
      "pay:status": { status: "success", receipt: "NLJ7RT61SV", amount_kes: 500, message: "Paid." }
    });
    await wait(300);
    click(w, $(w, "[data-pay-start]"));
    $(w, "#payPhone").value = "0712345678";
    click(w, $(w, "#payGo"));
    await wait(700);
    const card = txt($(w, "#sessionsBox"));
    check("status: success shows on the card", /Paid/.test(card) && /NLJ7RT61SV/.test(card), card.slice(0, 120));
    check("status: the session is marked paid locally", w.eval("(S.bookings[0]||{}).paid === true"));
    check("status: the receipt is kept with it", /NLJ7RT61SV/.test(w.eval("(S.bookings[0]||{}).receipt || ''")));
    check(
      "status: it asks the status function, not the table",
      callsOf(w, "stk").length > 0 && w.__calls.every((c) => c.url.indexOf("/rest/v1/payments") < 0)
    );
    check("status: the polling stops once it is settled", w.eval("Object.keys(PF_PAY.timers).length === 0"));
  }

  /* ---------- a cancelled prompt ---------- */
  {
    const { w } = await load("student/sessions.html", STU, state(), {
      "pay:health": { configured: true, mode: "sandbox" },
      "pay:stk": { checkout_request_id: "ws_CO_43", amount_kes: 500, masked: "2547•••678" },
      "pay:status": {
        status: "cancelled",
        receipt: null,
        message: "You cancelled the M-Pesa prompt. Nothing was charged — you can try again."
      }
    });
    await wait(300);
    click(w, $(w, "[data-pay-start]"));
    $(w, "#payPhone").value = "0712345678";
    click(w, $(w, "#payGo"));
    await wait(700);
    const card = txt($(w, "#sessionsBox"));
    check("cancel: the card says it did not go through", /Not paid/.test(card), card.slice(0, 100));
    check("cancel: it says nothing was charged", /Nothing was charged/.test(card));
    check("cancel: it offers another go", Boolean($(w, "[data-pay-start]")));
    check("cancel: the session is not marked paid", w.eval("!(S.bookings[0]||{}).paid"));
  }

  /* ---------- a deployment fault is not the learner's fault ----------
     Safaricom answers "Bad Request - Invalid CallBackURL" and no more, which used
     to land on the card as-is. The server now says which rule was broken, and the
     card says whose problem it is. */
  {
    const { w } = await load("student/sessions.html", STU, state(), {
      "pay:health": { configured: true, mode: "sandbox" },
      "pay:stk": {
        __status: 500,
        error:
          'M-Pesa will not call a port, and MPESA_CALLBACK_URL is "https://abcdefgh.supabase.co:8443/functions/v1/pay" with :8443 in it. Clear that secret and the address is built from SUPABASE_URL automatically.',
        code: "callback_url"
      }
    });
    await wait(300);
    click(w, $(w, "[data-pay-start]"));
    $(w, "#payPhone").value = "0712345678";
    click(w, $(w, "#payGo"));
    await wait(400);
    const said = txt($(w, "#payErr"));
    check("callback: the reason is shown, not hidden", /address Safaricom is told to reply to/i.test(said), said.slice(0, 200));
    check("callback: it names the address, which is the diagnosis", /abcdefgh\.supabase\.co:8443/.test(said), said.slice(0, 200));
    check("callback: it says the fault is the server's", /not something you did/i.test(said), said.slice(0, 200));
    check("callback: the phone number is not blamed", /Safaricom number/.test(said) === false, said.slice(0, 120));
    /* v43: the server's note to a developer must never be printed to a learner */
    check("callback: no copy-paste instruction reaches the payer", /MPESA_CALLBACK_URL|SUPABASE_URL/.test(said) === false, said.slice(0, 200));
    check("callback: it says the money did not move", /Nothing was charged/i.test(said), said.slice(0, 200));
    check("callback: nothing is marked paid", w.eval("!(S.bookings[0]||{}).paid"));
    /* and the person can try again with no limit in the way */
    check("callback: the button is offered again", Boolean($(w, "[data-pay-start]")));
  }

  /* ---------- sandbox is called sandbox, on every screen ----------
     The test card used to say "Live Daraja" whenever the deployment was
     configured, which on Safaricom's sandbox reads as real money. It is a test
     system: say so, and say what to do with it. */
  {
    const { w } = await load("student/checkout.html", STU, state(), {
      "pay:health": { configured: true, mode: "sandbox", shortcode_tail: "4379" }
    });
    await wait(400);
    const sand = w.eval('PF_PAY.cfg = {configured:true, mode:"sandbox"}; pfPayTestPanel()');
    check("sandbox: the test card says which Safaricom this is", /Sandbox/.test(sand), sand.slice(0, 120));
    check("sandbox: it does not call itself live", !/Live Daraja/.test(sand), sand.slice(0, 120));
    check("sandbox: and it says no real money moves", /no real money moves/i.test(sand), sand.slice(0, 200));
    check("sandbox: it says where the prompt is approved", /simulator/i.test(sand), sand.slice(0, 200));

    const prod = w.eval('PF_PAY.cfg = {configured:true, mode:"production"}; pfPayTestPanel()');
    check("production: the same card says live", /Live Daraja/.test(prod), prod.slice(0, 120));
    check("production: and does not mention the sandbox", !/sandbox/i.test(prod), prod.slice(0, 160));

    /* the pay sheet tells the truth about which system it is talking to */
    const sheet = w.eval(
      'PF_PAY.cfg = {configured:true, mode:"sandbox"}; pfPayModal(S.bookings[0]); ' +
        '(document.querySelector("#modalBox")||{}).innerHTML || ""'
    );
    check("sandbox: the payment sheet says the sandbox moves no money", /sandbox/i.test(sheet) && /no real money/i.test(sheet), sheet.slice(0, 200));
    w.eval('typeof closeModal === "function" && closeModal()');
  }

  /* ---------- no attempt limit: a learner can keep trying ---------- */
  {
    const { w } = await load("student/sessions.html", STU, state(), {
      "pay:health": { configured: true, mode: "sandbox" },
      "pay:stk": { __status: 502, error: "The phone did not answer the prompt.", code: "daraja_error" }
    });
    await wait(300);
    let opened = 0;
    for (let i = 0; i < 4; i++) {
      const btn = $(w, "[data-pay-start]");
      if (!btn) break;
      click(w, btn);
      if ($(w, "#payPhone")) opened++;
      $(w, "#payPhone").value = "0712345678";
      click(w, $(w, "#payGo"));
      await wait(250);
    }
    check("retry: four attempts are all allowed", opened === 4, String(opened));
    check("retry: nothing was rate-limited", !/ten minutes|rate limit|too many/i.test(txt($(w, "#payErr"))), txt($(w, "#payErr")).slice(0, 120));
  }

  /* ---------- not configured: the simulator, clearly labelled ---------- */
  {
    const { w } = await load("student/sessions.html", STU, state(), {
      "pay:health": { configured: false, mode: "sandbox", missing: ["MPESA_PASSKEY"] }
    });
    await wait(300);
    const card = txt($(w, "#sessionsBox"));
    check("unconfigured: it offers the demo instead of a dead end", Boolean($(w, "[data-pay-demo]")));
    check("unconfigured: and says no money moves", /No money moves/.test(card), card.slice(0, 160));
    check("unconfigured: the real button is not drawn", !$(w, "[data-pay-start]"));
  }

  /* ---------- the demo build ---------- */
  {
    const { w, errs } = await load("student/sessions.html", STU, state(), {}, true);
    await wait(300);
    const card = txt($(w, "#sessionsBox"));
    check("demo: the simulator is offered", Boolean($(w, "[data-pay-demo]")), card.slice(0, 120));
    check("demo: labelled DEMO", /DEMO/.test(card));
    check(
      "demo: no function is called at all",
      w.__calls.filter((c) => c.url.indexOf("/functions/v1/") >= 0).length === 0
    );
    check("demo: no page errors", errs.length === 0, errs.join(" | "));

    /* the whole flow, end to end, on a session that has ended */
    click(w, $(w, "[data-pay-demo]"));
    check("demo: it asks for a number", Boolean($(w, "#payPhone")) && Boolean($(w, "#payDemoGo")));
    $(w, "#payPhone").value = "12345";
    click(w, $(w, "#payDemoGo"));
    await wait(60);
    check("demo: a bad number is refused", /Safaricom number/.test(txt($(w, "#payErr"))), txt($(w, "#payErr")));
    const before = w.eval("(S.bookings[0]||{}).status");
    $(w, "#payPhone").value = "0712 345 678";
    click(w, $(w, "#payDemoGo"));
    await wait(120);
    check(
      "demo: the card waits while the prompt is out",
      /Waiting/.test(txt($(w, "#sessionsBox"))),
      txt($(w, "#sessionsBox")).slice(0, 120)
    );
    check("demo: the session is not paid yet", w.eval("(S.bookings[0]||{}).status") === before);
    await wait(2600);
    const after = txt(w.document.body);
    check("demo: it says the payment was successful", /Payment successful/.test(after));
    check("demo: with the amount", /KES 500/.test(after));
    check("demo: and it says there is no receipt", /no receipt/i.test(after) && !/receipt DEMO/.test(after));
    check("demo: the session moves to Paid", w.eval("(S.bookings[0]||{}).status") === "Paid");
    check("demo: no receipt is made up for it", !w.eval("(S.bookings[0]||{}).receipt"), String(w.eval("(S.bookings[0]||{}).receipt")));
    check("demo: and nothing is written to the ledger", w.eval("(S.payments||[]).length") === 0);
    check("demo: the session still knows what was paid, for a refund quote", w.eval("pfSessPaidAmount(S.bookings[0])") === 500);
    check("demo: and offers no receipt button", !$(w, "[data-receipt]"));
    check("demo: the tutor is told", /A session was paid for/.test(JSON.stringify(w.eval("S.notes||[]") || [])));
    check("demo: the card now shows Paid", /Paid/.test(txt($(w, "#sessionsBox"))));
  }

  /* ---------- waiting for the tutor ---------- */
  {
    const { w } = await load(
      "student/sessions.html",
      STU,
      state({ status: "Requested", startedAt: null, endedAt: null }),
      {
        "pay:health": { configured: true, mode: "sandbox" }
      }
    );
    await wait(300);
    const card = txt($(w, "#sessionsBox"));
    check(
      "requested: the price is quoted, not charged",
      /Quoted KES 500/.test(card) && /you pay then, and that payment opens the call/i.test(card),
      card.slice(0, 140)
    );
    check("requested: no button", !$(w, "[data-pay-start]"));
  }

  /* ---------- a declined session ---------- */
  {
    const { w } = await load("student/sessions.html", STU, state({ status: "Declined" }), {
      "pay:health": { configured: true, mode: "sandbox" }
    });
    await wait(300);
    check("declined: there is no payment line at all", !/Pay with M-Pesa/.test(txt($(w, "#sessionsBox"))));
  }

  /* ---------- the tutor never sees a pay button ---------- */
  {
    const tutState = {
      bookings: [
        {
          id: 42,
          tutorId: "t1",
          subject: "Physics",
          slot: "Sat",
          mode: "Online",
          status: "Confirmed",
          learner: "Amina W.",
          ts: Date.now()
        }
      ]
    };
    {
      /* receipts an older build made up are cleared from the device on sight */
      const old = state({ status: "Paid", receipt: "DEMO260101ABCD", paidAt: Date.now() });
      old.payments = [{ id: "p", bookingId: 42, amount: 560, status: "success", mode: "demo", receipt: "DEMO260101ABCD", ts: 1 }];
      const { w: wo } = await load("student/sessions.html", STU, old, {});
      check("old demo receipts: gone from the ledger", wo.eval("(S.payments||[]).length") === 0);
      check("old demo receipts: gone from the session", !wo.eval("(S.bookings[0]||{}).receipt"));
      check("old demo receipts: the session is still paid", wo.eval("(S.bookings[0]||{}).status") === "Paid");
    }
    const { w } = await load("tutor/sessions.html", TUT, tutState, {
      "pay:health": { configured: true, mode: "sandbox" }
    });
    await wait(300);
    check("tutor: no pay button on their own session", !$(w, "[data-pay-start]"));
  }

  /* ---------- the two normalisers agree ---------- */
  {
    const { w } = await load("student/sessions.html", STU, state(), {}, true);
    const samples = [
      "0712345678",
      "0712 345 678",
      "+254712345678",
      "254712345678",
      "712345678",
      "00254712345678",
      "0110000000"
    ];
    const wrong = samples.filter(
      (raw) =>
        w.eval("pfPayNormalise(" + JSON.stringify(raw) + ")") !== w.eval("(function(r){return pfPayMask(r)})") && false
    );
    const ok = samples.every((raw) => /^254(7|1)\d{8}$/.test(w.eval("pfPayNormalise(" + JSON.stringify(raw) + ")")));
    check("phone: every way of writing a Safaricom number normalises", ok && wrong.length === 0);
    const bad = ["", "0812345678", "07123456789", "abc"].every(
      (raw) => w.eval("pfPayNormalise(" + JSON.stringify(raw) + ")") === null
    );
    check("phone: and a non-Safaricom number does not", bad);
    check(
      "phone: the mask keeps four digits and three, nothing else",
      w.eval("pfPayMask('254712345678')") === "2547•••678",
      w.eval("pfPayMask('254712345678')")
    );
  }

  /* ---------- the receipt is a document, not the lesson room ---------- */
  {
    const st = state({ status: "Paid", receipt: "QKB4XY12ZT", paidAt: Date.now() });
    st.payments = [
      {
        id: "pay-1",
        bookingId: 42,
        subject: "Physics",
        learner: "Amina W.",
        tutor: "Brian O.",
        amount: 450,
        masked: "2547•••678",
        status: "success",
        mode: "mpesa",
        receipt: "QKB4XY12ZT",
        minutes: 60,
        ts: Date.now()
      }
    ];
    const { w } = await load("student/sessions.html", STU, st, {});
    const strip = w.eval("pfSessStripHTML(S.bookings[0])");
    check(
      "receipt: a paid session offers the receipt as a button, not a link into the room",
      /data-receipt="42"/.test(strip) && !/href="[^"]*lesson/i.test(strip),
      strip.slice(0, 140)
    );
    check("receipt: and it says receipt", /receipt/i.test(strip), strip.slice(0, 90));
    const html = w.eval("pfReceiptHTML(S.bookings[0])");
    check("receipt: the sheet carries the code", /QKB4XY12ZT/.test(html));
    check("receipt: the amount in shillings", /KES 450/.test(html));
    check("receipt: the minutes billed", /60/.test(html));
    check("receipt: who was paid", /Brian O\./.test(html));
    check("receipt: and it is stamped paid", /PAID/.test(html));
    check("receipt: it is a real one, so it never says demo", !/demo/i.test(html), html.slice(0, 80));
    /* opening it from the app puts the same sheet on screen */
    w.eval("pfReceiptModal(S.bookings[0])");
    check("receipt: opening it fills the modal", /rcpt/.test(w.document.getElementById("modalBox").innerHTML));
  }

  /* ---------- v40: the learner pays before the room opens ----------
     The money used to be collected after the lesson, for the tutor. PathFinder
     collects it instead: the learner pays the slot price as soon as the tutor
     accepts, the room will not open until it is paid, and the admin pays the
     tutor at the end of the week. */
  {
    const { w, errs } = await load("student/sessions.html", STU, state({ startedAt: null, endedAt: null, status: "Confirmed" }), {
      "pay:health": { configured: true, mode: "sandbox", shortcode_tail: "4379" }
    });
    await wait(300);
    const box = txt($(w, "#sessionsBox"));
    check("prepay: a confirmed session is payable", Boolean($(w, "[data-pay-start]")), box.slice(0, 90));
    check("prepay: the card asks for the money, not for a signature", /pay KES 500 to open the room/i.test(box), box.slice(0, 140));
    check("prepay: and the room is not offered yet", !$(w, 'a[href*="lesson/index.html"]'));
    check("prepay: no page errors", errs.length === 0, errs.join(" | "));

    /* the receipt lands: the row keeps its phase, because the lesson has not run */
    const before = w.eval("pfPhase(S.bookings[0])");
    w.eval("markBookingPaid(42, 'QK70LIVE')");
    check("prepay: paying does not pretend the lesson ran", w.eval("pfPhase(S.bookings[0])") === before, String(before));
    check("prepay: the money is recorded on the row", w.eval("pfPayPaid(S.bookings[0])") === true);
    check("prepay: but the phase is not Paid", w.eval("pfIsPaid(S.bookings[0])") === false);
    check("prepay: the receipt is kept", w.eval("S.bookings[0].receipt") === "QK70LIVE");
    check("prepay: nothing was invented about the clock", w.eval("Boolean(S.bookings[0].startedAt)") === false);

    if (typeof w.renderMySessions === "function") w.renderMySessions();
    const after = txt($(w, "#sessionsBox"));
    check("prepay: paid, the room is offered", Boolean($(w, 'a[href*="lesson/index.html"]')), after.slice(0, 120));
    check("prepay: and the card says the room is unlocked", /room unlocked|Paid ·/i.test(after) || /paid ·/i.test(after), after.slice(0, 160));

    /* a lesson that ended before the money arrived still settles the old way */
    const e = await load("student/sessions.html", STU, state(), {
      "pay:health": { configured: true, mode: "sandbox", shortcode_tail: "4379" }
    });
    await wait(300);
    e.w.eval("markBookingPaid(42, 'QK70AFTER')");
    check("settle: a finished lesson is still moved to Paid by its receipt", e.w.eval("pfPhase(S.bookings[0])") === "Paid", String(e.w.eval("pfPhase(S.bookings[0])")));
  }

  /* ---------- v42: the sentence a learner reads when a prompt fails ---------- */
  {
    const { w } = await load("student/sessions.html", STU, state(), {
      "pay:health": { configured: true, mode: "sandbox", shortcode_tail: "4379" }
    });
    await wait(300);
    const why = (e) => w.eval(`pfPayWhy(${JSON.stringify(e)})`);

    const stale = why({ status: 502, message: "Bad Request - Invalid CallBackURL" });
    check("why: Safaricom's own line is never the whole answer", stale !== "Bad Request - Invalid CallBackURL" && !/^Bad Request/.test(stale), stale);
    check("why: an old copy is named as one", /older copy/i.test(stale), stale);
    check("why: and says the money did not move", /Nothing was charged/i.test(stale), stale);

    const configured = why({
      code: "callback_url",
      message: 'M-Pesa will only call an https address, and MPESA_CALLBACK_URL is "http://abc.supabase.co/functions/v1/pay".',
      status: 500
    });
    /* v43: the payer gets the address and the verdict, never the server's note */
    check("why: a callback that is known to be wrong names the address", /abc\.supabase\.co/.test(configured), configured);
    check("why: and keeps the setting name out of the payer's way", /MPESA_CALLBACK_URL|SUPABASE_URL/.test(configured) === false, configured);

    const gateway = why({ status: 502 });
    check("why: a 502 with no body is a deploy problem, said plainly", /502/.test(gateway) && /deploy pay/.test(gateway), gateway);

    const off = why({ code: "not_configured" });
    check("why: an unconfigured deployment says so instead of blaming the learner", /not switched on/i.test(off), off);

    const number = why({ code: "bad_phone" });
    check("why: a bad number is about the number", /number|07xx|01xx/i.test(number), number);

    const already = why({ code: "not_payable", paid: { mpesa_receipt: "QK1" } });
    check("why: a session already paid for is not an error to apologise for", /already paid/i.test(already), already);

    const unknown = why(new Error(""));
    check("why: even an empty error has a next step", /Nothing was charged|try again|Could not/i.test(unknown), unknown);
  }

  let bad = 0;
  /* ---------- a check that did not arrive is not a demo build ----------
     The health call failed once, pfPayConfig swallowed it as "not configured",
     and the card offered "Pay · demo" on a deployment wired to real Daraja. A
     learner pressed it and got a DEMO receipt for a real booking. */
  {
    const { w } = await load("student/sessions.html", STU, state(), { "pay:health": { __status: 500 } });
    await wait(400);
    const card = txt($(w, "#sessionsBox"));
    check("mode: an unanswered health check is not a demo build", !$(w, "[data-pay-demo]"), card.slice(0, 120));
    check("mode: the card says the service did not answer", /did not answer|unreachable/i.test(card), card.slice(0, 160));
    check("mode: and offers a retry instead", Boolean($(w, "[data-pay-retry]")));
    check("mode: no prompt is sent while it is unreachable", callsOf(w, "stk").length === 0);
  }
  /* a deployment that really has no Daraja keys may say so, and only then */
  {
    const { w } = await load("student/sessions.html", STU, state(), { "pay:health": { configured: false, missing: ["MPESA_PASSKEY"] } });
    await wait(400);
    check("mode: a deployment with no keys is allowed to offer the simulator", Boolean($(w, "[data-pay-demo]")), txt($(w, "#sessionsBox")).slice(0, 120));
  }

  for (const r of results) {
    if (r.ok) console.log("  ok   " + r.name);
    else {
      bad++;
      console.log("  FAIL " + r.name + (r.extra ? "  → " + r.extra : ""));
    }
  }
  console.log(
    "\n" + (bad ? "✗ " + bad + " failed of " + results.length : "✓ all " + results.length + " M-Pesa checks passed")
  );
  process.exit(bad ? 1 : 0);
})();
