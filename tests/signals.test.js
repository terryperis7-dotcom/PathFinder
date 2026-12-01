#!/usr/bin/env node
/* The two signals that may leave a phone (an error report and a named funnel
   step), and the one door a chat message may use — plus the promise that the
   browser filter and the SQL filter catch the same things.

     npm install --no-save jsdom && node tests/signals.test.js
*/
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs"),
  path = require("path");
const ROOT = path.resolve(__dirname, "..");

const STU = {
  id: "u901",
  name: "Amina W.",
  email: "amina@example.ke",
  role: "student",
  county: "Nairobi",
  token: "t0k3n"
};

function inline(page) {
  const dir = path.dirname(path.join(ROOT, page));
  const html = fs
    .readFileSync(path.join(ROOT, page), "utf8")
    .replace(/<link[^>]*fonts\.(googleapis|gstatic)[^>]*>/g, "");
  return html.replace(
    /<script src="([^"]+)"><\/script>/g,
    (m, src) =>
      "<script>" + fs.readFileSync(path.resolve(dir, src), "utf8").replace(/<\/script>/g, "<\\/script>") + "</script>"
  );
}

function load(page, session, state) {
  return new Promise((resolve) => {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on("jsdomError", (e) => {
      const m = e.message || String(e);
      if (!/Not implemented/.test(m)) errs.push(m.slice(0, 200));
    });
    const dom = new JSDOM(inline(page), {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: vc,
      url: "http://localhost/" + page,
      beforeParse(w) {
        w.localStorage.setItem("pf-session-v1", JSON.stringify(session || null));
        w.localStorage.setItem("pf-state-v1", JSON.stringify(state || {}));
        w.__calls = [];
        w.fetch = (url, init) => {
          w.__calls.push({ url: String(url), opts: init || {} });
          return Promise.resolve({ ok: true, status: 201, json: () => Promise.resolve({}) });
        };
      }
    });
    setTimeout(() => resolve({ w: dom.window, errs }), 400);
  });
}

const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra || "" });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const posts = (w) => w.__calls.filter((c) => (c.opts.method || "").toUpperCase() === "POST");
const to = (w, frag) => posts(w).filter((c) => c.url.indexOf(frag) >= 0);

(async () => {
  const { w, errs } = await load("student/dashboard.html", STU, {});
  check("page loads without a signal of its own", errs.length === 0, errs.join(" | "));
  check("nothing is sent before anything happens", posts(w).length === 0, String(posts(w).length));

  /* ---------- funnel ---------- */
  w.eval("pfEvent('quiz_done', { stage: 'f4', top: 'health', score: 78.6, long: 'x'.repeat(200) })");
  await wait(60);
  const ev = to(w, "/rest/v1/events")[0];
  check("a named step is posted", Boolean(ev), ev ? ev.url : "no call");
  const body = ev ? JSON.parse(ev.opts.body) : {};
  check("it carries the name", body.name === "quiz_done", body.name);
  check("numbers are rounded", body.props && body.props.score === 79, JSON.stringify(body.props));
  check(
    "a long label is cut to 40 characters",
    body.props && body.props.long.length === 40,
    body.props && String(body.props.long.length)
  );
  check(
    "the session token goes with it",
    ev && /Bearer t0k3n/.test(ev.opts.headers.Authorization || ""),
    ev && ev.opts.headers.Authorization
  );

  const before = to(w, "/rest/v1/events").length;
  w.eval("pfEvent('quiz_done', { stage: 'f4' })");
  await wait(40);
  check(
    "the same step is not counted twice in a visit",
    to(w, "/rest/v1/events").length === before,
    String(to(w, "/rest/v1/events").length - before)
  );

  w.eval("pfEvent('Not A Step', {})");
  await wait(40);
  check("a free-text name is refused", to(w, "/rest/v1/events").length === before);

  const capped = w.eval("(function(){ for (var i=0;i<40;i++) pfEvent('step_' + i); return PF_SIGNAL.events; })()");
  await wait(120);
  check("the funnel cannot flood: twenty a visit", capped <= 20, String(capped));
  check(
    "and no more than twenty rows leave",
    to(w, "/rest/v1/events").length <= 20,
    String(to(w, "/rest/v1/events").length)
  );

  /* ---------- error reports ---------- */
  const errBase = to(w, "/rest/v1/client_errors").length;
  w.eval("pfReportError('TypeError: cannot read x', 'at app.js:1')");
  w.eval("pfReportError('TypeError: cannot read x', 'at app.js:1')");
  await wait(80);
  const one = to(w, "/rest/v1/client_errors");
  check("the same error is reported once", one.length - errBase === 1, String(one.length - errBase));
  const row = JSON.parse(one[one.length - 1].opts.body);
  check("the report names the page", typeof row.page === "string" && row.page.length > 0, row.page);
  check(
    "it keeps the message and the browser",
    /TypeError/.test(row.message) && /jsdom|node/i.test(row.agent || ""),
    row.agent
  );
  check(
    "it carries nothing else",
    Object.keys(row).sort().join(",") === "agent,message,page,stack",
    Object.keys(row).join(",")
  );

  const flood = w.eval(
    "(function(){ for (var i=0;i<30;i++) pfReportError('failure number ' + i); return PF_SIGNAL.errors; })()"
  );
  await wait(120);
  check(
    "a broken loop is capped at five reports",
    flood <= 5 && to(w, "/rest/v1/client_errors").length <= 5,
    String(flood)
  );

  /* ---------- the one door for a chat message ---------- */
  w.eval("S.syncQueue = []");
  const pushed = w.eval("push('message', { text: 'Good afternoon sir' }, 7)");
  check("a chat message is queued", !!pushed);
  const q = JSON.parse(w.localStorage.getItem("pf-state-v1")).syncQueue || [];
  check(
    "it is queued for the moderation function, not a table",
    q.length === 1 && q[0].table === "send_message",
    JSON.stringify(q)
  );
  w.eval("flushSync()");
  await wait(120);
  const rpc = to(w, "/rest/v1/rpc/send_message")[0];
  check("it is sent through send_message()", Boolean(rpc), rpc ? rpc.url : "no call");
  const rbody = rpc ? JSON.parse(rpc.opts.body) : {};
  check(
    "with the booking and the text",
    rbody.p_booking_id === 7 && /afternoon/.test(rbody.p_body),
    JSON.stringify(rbody)
  );
  check(
    "and never as a direct insert into messages",
    to(w, "/rest/v1/messages").length === 0,
    String(to(w, "/rest/v1/messages").length)
  );

  /* ---------- the browser filter says what the SQL says ---------- */
  const samples = [
    ["See you at four for Physics", 0],
    ["call me on 0712 345 678", 1],
    ["call me on +254712345678", 1],
    ["find me @amina_w", 1],
    ["add me on WhatsApp", 1],
    ["you are stupid", 1],
    ["hate you, teacher", 1]
  ];
  const wrong = samples.filter(([t, n]) => {
    const got = w.eval("safetyCheck(" + JSON.stringify(t) + ").length");
    return n === 0 ? got !== 0 : got < 1;
  });
  check("the browser filter matches the server's samples", wrong.length === 0, wrong.map((x) => x[0]).join(" | "));

  let bad = 0;
  for (const r of results) {
    if (r.ok) console.log("  ok   " + r.name);
    else {
      bad++;
      console.log("  FAIL " + r.name + (r.extra ? "  → " + r.extra : ""));
    }
  }
  console.log(
    "\n" + (bad ? "✗ " + bad + " failed of " + results.length : "✓ all " + results.length + " signal checks passed")
  );
  process.exit(bad ? 1 : 0);
})();
