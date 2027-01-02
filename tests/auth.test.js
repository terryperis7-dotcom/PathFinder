#!/usr/bin/env node
/* Password help: the reset link, the in-browser reset, and the promise that
   nothing on either page says whether an address is registered.

     npm install --no-save jsdom && node tests/auth.test.js
*/
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("fs"),
  path = require("path");
const ROOT = path.resolve(__dirname, "..");

const AMINA = {
  id: "u900",
  name: "Amina W.",
  email: "amina@example.ke",
  role: "student",
  county: "Nairobi",
  salt: "sseed"
};
/* a row an older build left behind: it has no salt and no hash, because the
   demo buttons used to open it with no password at all. There is no demo
   account any more (Ask 7); a row like this can only be told it has nothing
   to reset. */
const OLDROW = {
  id: "old-stu",
  name: "Wanjiku Muthoni",
  email: "old@example.ke",
  role: "student",
  demo: true
};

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
  /* "no server" is a config state, not a switch: blank the credentials before
     the page parses so the demo branch is the one that runs */
  return offline ? out.replace(/const SUPABASE = \{[\s\S]*?\};/, 'const SUPABASE = { url: "", anonKey: "" };') : out;
}

/* `mode` is "hosted" (a real Supabase answer) or "off" (no server configured),
   `answer` decides what the fake network says back. */
function load(page, opts) {
  const o = opts || {};
  return new Promise((resolve) => {
    const errs = [];
    const vc = new VirtualConsole();
    vc.on("jsdomError", (e) => {
      const m = e.message || String(e);
      if (!/Not implemented/.test(m)) errs.push(m.slice(0, 200));
    });
    const answer = o.answer || (() => ({ status: 200, body: {} }));
    const dom = new JSDOM(inline(page, o.mode === "off"), {
      runScripts: "dangerously",
      pretendToBeVisual: true,
      virtualConsole: vc,
      url: "http://localhost/" + page + (o.hash || ""),
      beforeParse(w) {
        w.localStorage.setItem("pf-session-v1", "null");
        w.localStorage.setItem("pf-state-v1", "{}");
        w.localStorage.setItem("pf-accounts-v1", JSON.stringify(o.accounts || []));
        w.__calls = [];
        w.fetch = (url, init) => {
          w.__calls.push({ url: String(url), opts: init || {} });
          const a = answer(String(url), init || {}) || {};
          return Promise.resolve({
            ok: (a.status || 200) < 400,
            status: a.status || 200,
            json: () => Promise.resolve(a.body || {})
          });
        };
      }
    });
    setTimeout(() => {
      const w = dom.window;
      if (o.mode === "off") w.eval("sb.enabled = () => false");
      setTimeout(() => resolve({ w, errs }), 250);
    }, 350);
  });
}

const $ = (w, s) => w.document.querySelector(s);
const txt = (n) => (n ? n.textContent.replace(/\s+/g, " ").trim() : "");
const click = (w, el) => el && el.dispatchEvent(new w.MouseEvent("click", { bubbles: true }));
const type = (w, sel, v) => {
  const el = $(w, sel);
  if (el) el.value = v;
};
const results = [];
const check = (name, ok, extra) => results.push({ name, ok: !!ok, extra: extra || "" });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  /* ---------- the password-help page ---------- */
  {
    const { w, errs } = await load("forgot.html", { mode: "hosted" });
    check("forgot: opens with an email field", Boolean($(w, "#fgEmail")) && Boolean($(w, "#fgBtn")));
    check(
      "forgot: says nothing identifies a registered address",
      /do not say whether|cannot be used to enumerate/i.test(txt(w.document.body)) ||
        /either way/i.test(txt($(w, "#fgCard"))),
      txt($(w, "#fgCard")).slice(0, 80)
    );
    check("forgot: no page errors", errs.length === 0, errs.join(" | "));

    type(w, "#fgEmail", "not-an-email");
    click(w, $(w, "#fgBtn"));
    await wait(120);
    check(
      "forgot: a malformed address is refused before any request",
      /Enter the email/i.test(txt($(w, "#fgErr"))) && w.__calls.length === 0,
      txt($(w, "#fgErr"))
    );
  }

  /* ---------- hosted: one answer, registered or not ---------- */
  {
    const { w } = await load("forgot.html", { mode: "hosted" });
    type(w, "#fgEmail", "nobody-here@example.ke");
    click(w, $(w, "#fgBtn"));
    await wait(400);
    const call = w.__calls.find((c) => /\/auth\/v1\/recover/.test(c.url)) || { url: "" };
    check("hosted: the recovery endpoint is called", Boolean(call.url), call.url);
    check(
      "hosted: it is told where the new password is set",
      /redirect_to=[^&]*%2Freset\.html/.test(call.url),
      call.url
    );
    check(
      "hosted: an unknown address still reads as sent",
      /Link sent/i.test(txt($(w, "#fgCard"))),
      txt($(w, "#fgCard")).slice(0, 60)
    );
    check(
      "hosted: the address is masked in the confirmation",
      /a•••@example\.ke|n•••@example\.ke/.test(txt($(w, "#fgCard"))),
      txt($(w, "#fgCard")).slice(0, 90)
    );
    check("hosted: the wording covers the not-registered case", /If .* has an account/i.test(txt($(w, "#fgCard"))));
    check("hosted: the page offers to send another", Boolean($(w, "#fgAgain")));
  }

  /* ---------- no server: only this browser's accounts ---------- */
  {
    const { w } = await load("forgot.html", { mode: "off", accounts: [AMINA, OLDROW] });
    type(w, "#fgEmail", "stranger@example.ke");
    click(w, $(w, "#fgBtn"));
    await wait(200);
    check(
      "off: an address this browser does not hold is refused",
      /No account with that email/i.test(txt($(w, "#fgErr"))),
      txt($(w, "#fgErr"))
    );
    check("off: no network call is attempted", w.__calls.length === 0, String(w.__calls.length));

    type(w, "#fgEmail", "old@example.ke");
    click(w, $(w, "#fgBtn"));
    await wait(200);
    check(
      "off: a row with no password on the device has nothing to reset",
      /no password on this device/i.test(txt($(w, "#fgErr"))),
      txt($(w, "#fgErr"))
    );

    type(w, "#fgEmail", "amina@example.ke");
    click(w, $(w, "#fgBtn"));
    await wait(300);
    check("off: a real local account gets the change form", Boolean($(w, "#fgPw")) && Boolean($(w, "#fgPw2")));
    check(
      "off: the form warns that the device is the only proof",
      /Anyone holding this device/i.test(txt($(w, "#fgCard")))
    );

    type(w, "#fgPw", "short");
    type(w, "#fgPw2", "short");
    click(w, $(w, "#fgSave"));
    await wait(150);
    check("off: eight characters are required", /eight characters/i.test(txt($(w, "#fgErr"))), txt($(w, "#fgErr")));

    type(w, "#fgPw", "longenough");
    type(w, "#fgPw2", "different1");
    click(w, $(w, "#fgSave"));
    await wait(150);
    check("off: the two entries must match", /do not match/i.test(txt($(w, "#fgErr"))), txt($(w, "#fgErr")));

    type(w, "#fgPw", "brandnewpass");
    type(w, "#fgPw2", "brandnewpass");
    click(w, $(w, "#fgSave"));
    await wait(600);
    check(
      "off: the password is changed",
      /Password changed/i.test(txt($(w, "#fgCard"))),
      txt($(w, "#fgCard")).slice(0, 60)
    );
    const acc = JSON.parse(w.localStorage.getItem("pf-accounts-v1")).find((a) => a.id === "u900") || {};
    check(
      "off: the stored hash is new salt, new hash",
      acc.salt !== "sseed" && acc.hash && acc.hash !== "",
      String(acc.salt)
    );
    check("off: the change is dated", acc.resetAt > 0, String(acc.resetAt));
    const verified = await w.eval("hashPw('brandnewpass', " + JSON.stringify(acc.salt) + ")");
    check("off: the new password is what signs in", verified === acc.hash);
  }

  /* ---------- the page the link lands on ---------- */
  {
    const { w } = await load("reset.html", { mode: "hosted" });
    check(
      "reset: no token means no form",
      /cannot be used/i.test(txt($(w, "#rsCard"))) && !$(w, "#rsPw"),
      txt($(w, "#rsCard")).slice(0, 60)
    );
    check("reset: it points back to password help", Boolean($(w, 'a[href="forgot.html"]')));
  }

  {
    const { w } = await load("reset.html", { mode: "off", hash: "#access_token=tok&type=recovery" });
    check(
      "reset: with no server the link is refused, not faked",
      /no server/i.test(txt($(w, "#rsCard"))) && !$(w, "#rsPw"),
      txt($(w, "#rsCard")).slice(0, 60)
    );
  }

  {
    const { w } = await load("reset.html", {
      mode: "hosted",
      hash: "#access_token=fake&type=recovery",
      answer: () => ({ status: 401, body: { msg: "invalid claim" } })
    });
    await wait(300);
    check(
      "reset: a dead or used token is caught before the form",
      /expired or has already been used/i.test(txt($(w, "#rsCard"))) && !$(w, "#rsPw"),
      txt($(w, "#rsCard")).slice(0, 70)
    );
    check(
      "reset: the token itself is checked with the server",
      w.__calls.some((c) => /\/auth\/v1\/user/.test(c.url))
    );
  }

  {
    const { w, errs } = await load("reset.html", {
      mode: "hosted",
      hash: "#access_token=good&type=recovery",
      answer: () => ({ status: 200, body: { id: "u900", email: "amina@example.ke" } })
    });
    await wait(400);
    check(
      "reset: a good token opens the form",
      Boolean($(w, "#rsPw")) && Boolean($(w, "#rsPw2")),
      txt($(w, "#rsCard")).slice(0, 60)
    );
    check("reset: the form names the account", /amina@example\.ke/.test(txt($(w, "#rsCard"))));
    check("reset: no page errors", errs.length === 0, errs.join(" | "));

    type(w, "#rsPw", "short");
    type(w, "#rsPw2", "short");
    click(w, $(w, "#rsBtn"));
    await wait(120);
    check("reset: eight characters are required", /eight characters/i.test(txt($(w, "#rsErr"))), txt($(w, "#rsErr")));

    type(w, "#rsPw", "anotherone");
    type(w, "#rsPw2", "anothertwo");
    click(w, $(w, "#rsBtn"));
    await wait(120);
    check("reset: the two entries must match", /do not match/i.test(txt($(w, "#rsErr"))), txt($(w, "#rsErr")));

    type(w, "#rsPw", "finalpassword");
    type(w, "#rsPw2", "finalpassword");
    click(w, $(w, "#rsBtn"));
    await wait(400);
    const put = w.__calls.find((c) => c.opts && c.opts.method === "PUT");
    check(
      "reset: the new password is sent once",
      Boolean(put) && /finalpassword/.test(put.opts.body || ""),
      put ? put.opts.body : ""
    );
    check(
      "reset: it is sent as the token holder",
      Boolean(put) && /Bearer good/.test((put.opts.headers || {}).Authorization || ""),
      put ? (put.opts.headers || {}).Authorization : ""
    );
    check(
      "reset: the page confirms",
      /Password changed/i.test(txt($(w, "#rsCard"))),
      txt($(w, "#rsCard")).slice(0, 60)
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
    "\n" + (bad ? "✗ " + bad + " failed of " + results.length : "✓ all " + results.length + " password checks passed")
  );
  process.exit(bad ? 1 : 0);
})();
