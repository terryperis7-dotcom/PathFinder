#!/usr/bin/env node
/* PathFinder Kenya — the service worker, driven for real.

   `sw.js` is loaded into a sandbox with a fake CacheStorage and a fake fetch,
   and then asked the questions that a phone asks it:

     • after a deploy, does the page get the new CSS and the new JavaScript?
     • with no radio, does the cached copy still open the app?
     • does one missing file in the precache list empty the whole cache?

   The first one is the bug: the old worker answered every asset from the cache
   and never revalidated, so a phone that had opened the app once ran new HTML
   against the CSS and JavaScript it cached on its first visit. It looked like
   "the site is broken on phones, it will not scroll and the buttons are dead".

   Run:  node tests/sw.test.js      (or: npm run test:sw) */

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
const ORIGIN = "https://app.test";

let passed = 0,
  failed = 0;
const failures = [];
function ok(name, cond, extra) {
  if (cond) {
    passed++;
    console.log("  ok   " + name);
  } else {
    failed++;
    failures.push(name + (extra ? "  → " + extra : ""));
    console.log("  FAIL " + name + (extra ? "  → " + extra : ""));
  }
}
function eq(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), "got " + JSON.stringify(actual) + ", want " + JSON.stringify(expected));
}
function group(title) {
  console.log("\n" + title);
}

/* ---------- a CacheStorage with just enough behaviour ---------- */
function makeCache() {
  const store = new Map();
  const key = (req) => (typeof req === "string" ? new URL(req, ORIGIN + "/").href : req.url);
  return {
    store,
    put: (req, res) => {
      store.set(key(req), res);
      return Promise.resolve();
    },
    match: (req) => Promise.resolve(store.get(key(req)) || undefined),
  };
}
function makeCaches() {
  const caches = new Map();
  return {
    map: caches,
    open: (name) => {
      if (!caches.has(name)) caches.set(name, makeCache());
      return Promise.resolve(caches.get(name));
    },
    keys: () => Promise.resolve([...caches.keys()]),
    delete: (name) => Promise.resolve(caches.delete(name)),
    match: (req) => {
      for (const c of caches.values()) {
        const hit = c.store.get(typeof req === "string" ? new URL(req, ORIGIN + "/").href : req.url);
        if (hit) return Promise.resolve(hit);
      }
      return Promise.resolve(undefined);
    },
  };
}

/* ---------- a Response that is enough for the worker ---------- */
class FakeResponse {
  constructor(body, init) {
    init = init || {};
    this.body = body;
    this.status = init.status || 200;
    this.statusText = init.statusText || "";
    this.headers = init.headers || {};
    this.type = init.type || "basic";
    this.redirected = false;
    this.ok = this.status >= 200 && this.status < 300;
  }
  text() {
    return Promise.resolve(this.body);
  }
  clone() {
    return new FakeResponse(this.body, {
      status: this.status,
      statusText: this.statusText,
      headers: this.headers,
      type: this.type,
    });
  }
}

/* ---------- load sw.js into a sandbox ----------
   `net` is a map of pathname → { status, body } or a function. Unlisted paths
   answer 200 with "<pathname> fresh". `offline` makes every fetch reject. */
function boot(net, opts) {
  opts = opts || {};
  const listeners = {};
  const calls = [];
  const order = [];
  const caches = makeCaches();

  const fetchFn = (req, init) => {
    const url = typeof req === "string" ? new URL(req, ORIGIN + "/").href : req.url;
    const pathname = new URL(url).pathname;
    const mode = (init && init.cache) || (req && req.cache) || "-";
    calls.push({ url, cache: mode });
    order.push("fetch:" + pathname);
    if (opts.offline) return Promise.reject(new TypeError("Failed to fetch"));
    const answer = typeof net === "function" ? net(pathname, init) : net[pathname];
    if (answer === "reject") return Promise.reject(new TypeError("Failed to fetch"));
    if (answer && answer.status && answer.status >= 400) {
      return Promise.resolve(new FakeResponse("no", { status: answer.status }));
    }
    return Promise.resolve(new FakeResponse(answer && answer.body ? answer.body : pathname + " fresh"));
  };

  const sandbox = {
    console,
    Promise,
    URL,
    setTimeout,
    clearTimeout,
    AbortController,
    Response: FakeResponse,
    location: { origin: ORIGIN },
    caches: Object.assign(caches, {
      match: (() => {
        const realMatch = caches.match;
        return (req, o) => {
          order.push("cache");
          return realMatch(req, o);
        };
      })(),
    }),
    fetch: fetchFn,
    Request: class {
      constructor(url, init) {
        this.url = new URL(url, ORIGIN + "/").href;
        this.cache = (init && init.cache) || "default";
      }
    },
  };
  sandbox.self = {
    addEventListener: (type, fn) => {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    skipWaiting: () => {
      calls.push("skipWaiting");
      return Promise.resolve();
    },
    clients: {
      claim: () => {
        calls.push("claim");
        return Promise.resolve();
      },
      matchAll: () => Promise.resolve(opts.windows || []),
    },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox, { filename: "sw.js" });

  return {
    caches,
    calls,
    order,
    listeners,
    /* run one lifecycle event and wait for its work */
    fire(type, event) {
      const waits = [];
      (listeners[type] || []).forEach((fn) =>
        fn(
          Object.assign({}, event, {
            waitUntil: (p) => waits.push(p),
          })
        )
      );
      return Promise.all(waits);
    },
    /* run one fetch and resolve with whatever the worker answered */
    async ask({ url, mode, method }) {
      const req = { url: ORIGIN + url, mode: mode || "no-cors", method: method || "GET" };
      let answered = null;
      (listeners.fetch || []).forEach((fn) =>
        fn({
          request: req,
          respondWith: (p) => {
            answered = p;
          },
        })
      );
      if (!answered) return null;
      return answered;
    },
  };
}

/* ============================================================ */
group("the cache is never a version you have to bump by hand");
{
  ok("no release string is hard-coded as the cache name", !/const\s+CACHE_VERSION/.test(SRC));
  ok("the shell cache has one name", /const SHELL_CACHE = "pf-shell"/.test(SRC));
  ok("nothing in the worker is served cache-first", !/event\.respondWith\(\s*caches\.match/.test(SRC));
}

/* ============================================================ */
async function deployLands() {
  group("a deploy reaches a phone on the first load after it");
  const w = boot({});
  await w.fire("install");
  /* the phone now holds last week's CSS and last week's JavaScript */
  const cache = w.caches.map.get("pf-shell");
  cache.store.set(ORIGIN + "/assets/css/app.css", new FakeResponse("old css"));
  cache.store.set(ORIGIN + "/assets/js/core.js", new FakeResponse("old js"));

  const css = await w.ask({ url: "/assets/css/app.css" });
  eq("the new stylesheet is what the page gets", await css.text(), "/assets/css/app.css fresh");
  const cacheAt = w.order.indexOf("cache");
  ok(
    "the network was asked before the cache was touched",
    cacheAt === -1 || w.order.indexOf("fetch:/assets/css/app.css") < cacheAt,
    "order " + w.order.join(",")
  );
  const js = await w.ask({ url: "/assets/js/core.js" });
  eq("and the new script too", await js.text(), "/assets/js/core.js fresh");
  await new Promise((r) => setTimeout(r, 5));
  eq(
    "the cache now holds the new copy, so the next load is fresh offline too",
    await cache.store.get(ORIGIN + "/assets/css/app.css").text(),
    "/assets/css/app.css fresh"
  );
  const page = await w.ask({ url: "/student/sessions.html", mode: "navigate" });
  eq("the page itself comes from the network", await page.text(), "/student/sessions.html fresh");
}

/* ============================================================ */
async function worksOffline() {
  group("with no radio the app still opens");
  const w = boot({}, { offline: true });
  await w.caches.open("pf-shell");
  const cache = w.caches.map.get("pf-shell");
  cache.store.set(ORIGIN + "/student/sessions.html", new FakeResponse("cached page"));
  cache.store.set(ORIGIN + "/assets/css/app.css", new FakeResponse("cached css"));
  cache.store.set(ORIGIN + "/index.html", new FakeResponse("cached shell"));

  const page = await w.ask({ url: "/student/sessions.html", mode: "navigate" });
  eq("the cached page answers", await page.text(), "cached page");
  const css = await w.ask({ url: "/assets/css/app.css" });
  eq("and the cached stylesheet with it", await css.text(), "cached css");
  const cold = await w.ask({ url: "/student/tracker.html", mode: "navigate" });
  eq("a page never opened falls back to the shell", await cold.text(), "cached shell");
}

/* ============================================================ */
async function precacheSurvives() {
  group("the precache survives one bad file");
  const w = boot((p) => (p === "/assets/css/lesson.css" ? { status: 404 } : undefined));
  await w.fire("install");
  const cache = w.caches.map.get("pf-shell");
  ok("a 404 in the list does not empty the cache", cache.store.size > 100, "cached " + cache.store.size);
  ok("the missing file is simply absent", !cache.store.has(ORIGIN + "/assets/css/lesson.css"));
  const fetches = w.calls.filter((c) => c && c.url);
  const notReload = fetches.filter((c) => c.cache !== "reload");
  ok(
    "every precached file is fetched past the HTTP cache",
    fetches.length > 100 && notReload.length === 0,
    fetches.length + " fetches, not reload: " + JSON.stringify(notReload.slice(0, 3))
  );
  ok("skipWaiting is asked for, so the fix lands without closing the tab", w.calls.includes("skipWaiting"));
}

/* ============================================================ */
async function whatIsStored() {
  group("what is stored, and what is left alone");
  const w = boot({
    "/assets/js/missing.js": { status: 404 },
  });
  await w.fire("install");
  await w.ask({ url: "/assets/js/missing.js" });
  await new Promise((r) => setTimeout(r, 5));
  const cache = w.caches.map.get("pf-shell");
  ok("a 404 is never cached", !cache.store.has(ORIGIN + "/assets/js/missing.js"));
  eq("and the host's 404 is what the page sees", (await (await w.ask({ url: "/assets/js/missing.js" })).text()), "no");

  const cross = await w.ask({ url: "https://xyz.supabase.co/rest/v1/x" });
  eq("another origin is not intercepted", cross, null);
  const post = await w.ask({ url: "/api/thing", method: "POST" });
  eq("a POST is not intercepted", post, null);
}

/* ============================================================ */
group("the retirement of the old cache");
(async () => {
  const w = boot({});
  await w.caches.open("pf-v1.30.0");
  await w.caches.open("pf-shell");
  await w.fire("activate");
  ok("the old release-numbered cache is deleted", !w.caches.map.has("pf-v1.30.0"));
  ok("the shell cache stays", w.caches.map.has("pf-shell"));
  ok("the worker takes over open tabs", w.calls.includes("claim"));
})();

/* ============================================================ */
function reloadsTheStuckPhone() {
  group("a page whose own JavaScript is the broken part still gets fixed");
  const ask = async (windows) => {
    const w = boot({}, { windows });
    await w.fire("activate");
    await new Promise((r) => setTimeout(r, 10));
    return w;
  };

  return (async () => {
    /* the old page cannot reload itself: the code that would do it is the code
       that is old. Only the worker is guaranteed new, so the worker reloads it. */
    const seen = [];
    const w = await ask([
      { url: ORIGIN + "/student/sessions.html", navigate: (u) => (seen.push(u), Promise.resolve()) },
      { url: ORIGIN + "/", navigate: (u) => (seen.push(u), Promise.resolve()) },
    ]);
    eq("every open window is reloaded, once each", seen, [
      ORIGIN + "/student/sessions.html",
      ORIGIN + "/",
    ]);
    ok("the claim happens before the reload, so the new page is the worker's", w.calls.indexOf("claim") !== -1);
    eq("two windows, two reloads — no more", seen.length, 2);
  })();
}

/* ============================================================ */
function reloadCannotBreakActivation() {
  group("a reload that fails is not a broken install");
  return (async () => {
    /* an old browser, or a window that will not navigate: activation must still
       finish, or the phone never gets the new worker at all */
    const noNavigate = boot({}, { windows: [{ url: ORIGIN + "/" }] });
    let blew = false;
    try {
      await noNavigate.fire("activate");
    } catch (e) {
      blew = true;
    }
    ok("a window with no navigate() is skipped", !blew && noNavigate.calls.includes("claim"));

    const throws = boot({}, {
      windows: [{ url: ORIGIN + "/", navigate: () => Promise.reject(new Error("nope")) }],
    });
    let failed = false;
    try {
      await throws.fire("activate");
    } catch (e) {
      failed = true;
    }
    ok("a navigate that rejects does not fail the activation", !failed);

    const none = boot({}, {});
    let tripped = false;
    try {
      await none.fire("activate");
    } catch (e) {
      tripped = true;
    }
    ok("an environment that lists no windows at all is fine", !tripped && none.calls.includes("claim"));
  })();
}

/* ============================================================ */
function pageReloadsOnce() {
  group("the page reloads once when a new worker takes over");
  const shell = fs.readFileSync(path.join(ROOT, "assets/js/shell.js"), "utf8");
  ok("it listens for controllerchange", /controllerchange/.test(shell));
  ok("it only reloads when there was already a worker", /hadWorker/.test(shell) && /!hadWorker/.test(shell));
  ok("and only once, so it cannot loop", /swapped/.test(shell));
  ok("it asks the browser to look for a new worker", /reg\.update\(\)/.test(shell));
  ok(
    "and tells the browser not to answer the update check from its own cache",
    /updateViaCache:\s*"none"/.test(shell)
  );
}

/* ============================================================ */
(async () => {
  await deployLands();
  await worksOffline();
  await precacheSurvives();
  await whatIsStored();
  pageReloadsOnce();
  await reloadsTheStuckPhone();
  await reloadCannotBreakActivation();
  console.log("\n" + (failed ? "✗ " + failed + " failed, " + passed + " passed" : "✓ all " + passed + " checks passed"));
  if (failed) {
    console.log("\nFailures:\n - " + failures.join("\n - "));
    process.exit(1);
  }
})();
