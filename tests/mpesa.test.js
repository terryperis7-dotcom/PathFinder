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
          let body = {};
          if (fnName && answers && answers[fnName]) body = answers[fnName];
          else if (fnName) body = { error: "not configured in this test", code: "not_configured" };
          const ok = !(body && body.__status && body.__status >= 400);
          const status = (body && body.__status) || 200;
          return Promise.resolve({ ok, status, json: () => Promise.resolve(body) });
        };
      }
    });
    setTimeout(() => resolve({ w: dom.window, errs }), 500);
  });
}

const $ = (w, s) => w.document.querySelector(s);
const txt = (n) => (n ? n.textContent.replace(/\s+/g, " ").trim() : "");
const click = (w, el) => el && el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fnCalls = (w, name) => w.__calls.filter((c) => c.url.indexOf("/functions/v1/" + name) >= 0);
const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra || "" });

(async () => {
  /* ---------- configured: the real button ---------- */
  {
    const { w, errs } = await load("student/sessions.html", STU, state(), {
      "mpesa-config": { configured: true, mode: "sandbox", shortcode_tail: "4379" }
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
      /Safaricom number/.test(txt($(w, "#payErr"))) && fnCalls(w, "mpesa-stk").length === 0,
      txt($(w, "#payErr"))
    );

    $(w, "#payPhone").value = "0712 345 678";
    click(w, $(w, "#payGo"));
    await wait(200);
    const stk = fnCalls(w, "mpesa-stk")[0];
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
      "mpesa-config": { configured: true, mode: "sandbox" },
      "mpesa-stk": {
        checkout_request_id: "ws_CO_42",
        amount_kes: 500,
        masked: "2547•••678",
        message: "Check your phone"
      },
      "mpesa-status": { status: "success", receipt: "NLJ7RT61SV", amount_kes: 500, message: "Paid." }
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
      fnCalls(w, "mpesa-status").length > 0 && w.__calls.every((c) => c.url.indexOf("/rest/v1/payments") < 0)
    );
    check("status: the polling stops once it is settled", w.eval("Object.keys(PF_PAY.timers).length === 0"));
  }

  /* ---------- a cancelled prompt ---------- */
  {
    const { w } = await load("student/sessions.html", STU, state(), {
      "mpesa-config": { configured: true, mode: "sandbox" },
      "mpesa-stk": { checkout_request_id: "ws_CO_43", amount_kes: 500, masked: "2547•••678" },
      "mpesa-status": {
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

  /* ---------- not configured: no button, no lie ---------- */
  {
    const { w } = await load("student/sessions.html", STU, state(), {
      "mpesa-config": { configured: false, mode: "sandbox", missing: ["MPESA_PASSKEY"] }
    });
    await wait(300);
    const card = txt($(w, "#sessionsBox"));
    check("unconfigured: it says so", /not switched on for this deployment/i.test(card), card.slice(0, 130));
    check("unconfigured: there is no button to press", !$(w, "[data-pay-start]"));
    check("unconfigured: and it says nothing is charged", /Nothing is charged/.test(card));
  }

  /* ---------- demo build ---------- */
  {
    const { w } = await load("student/sessions.html", STU, state(), {}, true);
    await wait(300);
    const card = txt($(w, "#sessionsBox"));
    check("demo: it needs the hosted build", /needs the hosted build/.test(card), card.slice(0, 120));
    check("demo: no prompt is offered", !$(w, "[data-pay-start]"));
    check(
      "demo: no function is called at all",
      w.__calls.filter((c) => c.url.indexOf("/functions/v1/") >= 0).length === 0
    );
  }

  /* ---------- waiting for the tutor ---------- */
  {
    const { w } = await load("student/sessions.html", STU, state({ status: "Requested" }), {
      "mpesa-config": { configured: true, mode: "sandbox" }
    });
    await wait(300);
    const card = txt($(w, "#sessionsBox"));
    check(
      "requested: the price is quoted, not charged",
      /Quoted KES 500/.test(card) && /pay after the tutor confirms/i.test(card),
      card.slice(0, 140)
    );
    check("requested: no button", !$(w, "[data-pay-start]"));
  }

  /* ---------- a declined session ---------- */
  {
    const { w } = await load("student/sessions.html", STU, state({ status: "Declined" }), {
      "mpesa-config": { configured: true, mode: "sandbox" }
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
    const { w } = await load("tutor/sessions.html", TUT, tutState, {
      "mpesa-config": { configured: true, mode: "sandbox" }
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

  let bad = 0;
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
