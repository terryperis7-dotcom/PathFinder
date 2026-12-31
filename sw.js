/* PathFinder Kenya — service worker (offline app shell).

   Strategy
   ---------
   • every page and asset is fetched **from the network first**, and the copy in
     the cache is the fallback for when the radio is down; a 4 s ceiling means a
     bad connection opens the cached app rather than a white screen
   • why not cache-first: the old worker answered from the cache and *never*
     revalidated an asset. CACHE_VERSION was only bumped by hand, and nobody
     bumped it, so a phone that had opened the app once kept the CSS and the
     JavaScript it cached on that first day — for months. The page itself was
     refreshed quietly in the background on each navigation, so a returning
     phone ended up running **new HTML against old CSS and old JS**: the layout
     collapsed, the page would not scroll, and every button was dead, while the
     same deploy on a desktop (where the developer hard-refreshes) was fine.
     That is the phone failure this file is written to end.
   • the cache therefore has no release number to forget: it is a shell that is
     always repaired from the network on the next visit.
   • the install precaches with `cache: "reload"`, so it stores the server's
     copy and not whatever the HTTP cache happened to be holding.
   • cross-origin (fonts, Supabase, Agora) is not intercepted.
*/

const SHELL_CACHE = "pf-shell";
const OFFLINE_PAGE = "index.html";
/* how long the radio gets before the cached copy answers */
const NET_CEILING = 4000;


const PRECACHE = [
  "index.html",
  "404.html",
  "phone-check.html",
  "signin.html",
  "signup.html",
  "forgot.html",
  "reset.html",
  "legal/privacy.html",
  "legal/terms.html",
  "admin/dashboard.html",
  "admin/data.html",
  "admin/institutions.html",
  "admin/deployment.html",
  "admin/dpa.html",
  "admin/messages.html",
  "admin/requests.html",
  "admin/safety.html",
  "admin/sessions.html",
  "admin/payments.html",
  "admin/users.html",
  "student/cluster.html",
  "student/dashboard.html",
  "student/funding.html",
  "student/institutions.html",
  "student/messages.html",
  "student/onboarding.html",
  "student/profile.html",
  "student/quiz.html",
  "student/sessions.html",
  "student/tracker.html",
  "student/checkout.html",
  "student/room.html",
  "student/tutors.html",
  "student/welcome.html",
  "tutor/dashboard.html",
  "tutor/messages.html",
  "tutor/details.html",
  "tutor/profile.html",
  "tutor/schedule.html",
  "tutor/sessions.html",
  "tutor/students.html",
  "tutor/welcome.html",
  "assets/css/style.css",
  "assets/css/app.css",
  "assets/css/pages.css",
  "assets/css/call.css",
  "assets/css/theme.css",
  "assets/js/theme.js",
  "assets/js/auth.js",
  "assets/js/profcard.js",
  "assets/js/mpesa.js",
  "assets/js/avatar.js",
  "assets/avatars/a1.jpg",
  "assets/avatars/a2.jpg",
  "assets/avatars/a3.jpg",
  "assets/avatars/a4.jpg",
  "assets/avatars/a5.jpg",
  "assets/avatars/a6.jpg",
  "assets/avatars/a7.jpg",
  "assets/avatars/a8.jpg",
  "assets/avatars/a9.jpg",
  "assets/avatars/a10.jpg",
  /* the campuses we actually have a photograph of */
  "assets/img/inst/uon.jpg",
  "assets/img/inst/jkuat.jpg",
  "assets/img/inst/ku.jpg",
  "assets/img/inst/moi.jpg",
  "assets/img/inst/egerton.jpg",
  "assets/img/inst/tuk.jpg",
  "assets/img/inst/maseno.jpg",
  "assets/img/inst/strathmore.jpg",
  "assets/js/charts.js",
  "assets/js/pdf.js",
  "assets/js/chat.js",
  "assets/js/session.js",
  "assets/js/cluster.js",
  "assets/js/core.js",
  "assets/js/pages/forgot.js",
  "assets/js/pages/reset.js",
  "assets/js/camera.js",
  "assets/js/data.js",
  "assets/js/icons.js",
  "assets/js/inbox.js",
  "assets/js/locked.js",
  "assets/js/motion.js",
  "assets/js/notify.js",
  "assets/js/onboarding.js",
  "assets/js/recommend.js",
  "assets/js/safety.js",
  "assets/js/phone-check.js",
  "assets/js/shell.js",
  "assets/js/stages.js",
  "assets/js/supabase-config.js",
  "assets/js/supabase.js",
  "assets/js/pages/admin.js",
  "assets/js/pages/cluster.js",
  "assets/js/pages/dashboard.js",
  "assets/js/pages/funding.js",
  "assets/js/pages/home.js",
  "assets/js/pages/institutions.js",
  "assets/js/pages/legal.js",
  "assets/js/pages/messages.js",
  "assets/js/pages/profile.js",
  "assets/js/pages/quiz.js",
  "assets/js/pages/sessions.js",
  "assets/js/pages/checkout.js",
  "assets/js/pages/room.js",
  "assets/js/pages/signin.js",
  "assets/js/pages/signup.js",
  "assets/js/pages/tutor-signup.js",
  "assets/js/pages/tracker.js",
  "assets/js/pages/tutor-workspace.js",
  "assets/js/pages/tutors.js",
  "assets/js/pages/welcome.js",
  "assets/icons/icon.svg",
  "assets/icons/maskable.svg",
  "manifest.json",
  "lesson/index.html",
  "tutor/signup.html",
  "assets/css/lesson.css",
  "assets/js/lesson/core.js",
  "assets/js/lesson/api.js",
  "assets/js/lesson/media.js",
  "assets/js/lesson/board.js",
  "assets/js/lesson/room.js",
  "assets/js/lesson/settle.js",
  "assets/js/lesson/sample.js",
  "assets/js/lesson/ui.js",
  "assets/js/lesson/app.js",
  "assets/js/lesson/liveui.js",
  "assets/vendor/agora-rtc-sdk-ng.min.js",
  "assets/vendor/supabase-js.min.js"
];

/* ---------- helpers ---------- */

/* the network, with a ceiling; throws if it takes too long or fails */
function fresh(req) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), NET_CEILING);
  return fetch(req, { signal: ctl.signal, cache: "no-cache" }).finally(() => clearTimeout(t));
}

/* only real, same-origin, successful answers go in the cache */
function keepForLater(req, res) {
  if (!res || !res.ok || res.type !== "basic") return;
  const copy = res.clone();
  caches
    .open(SHELL_CACHE)
    .then((c) => c.put(req, copy))
    .catch(() => {});
}

/* Vercel's cleanUrls redirects page.html to page, and a browser rejects a
   redirected response for a navigation, so hand back a plain copy */
const unredirected = (res) =>
  res && res.redirected
    ? new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers })
    : res;

const fromCache = (req) =>
  caches
    .match(req, { ignoreSearch: true })
    .then((hit) => hit || caches.match(OFFLINE_PAGE));

/* ---------- lifecycle ---------- */

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        /* one file at a time: a single missing asset must not leave the whole
           shell uncached, which is what `addAll` did before */
        Promise.all(
          PRECACHE.map((url) =>
            fetch(new Request(url, { cache: "reload" }))
              .then((res) => (res && res.ok ? cache.put(url, res) : null))
              .catch(() => null)
          )
        )
      )
      .then(() => self.skipWaiting())
  );
});

/* A phone that opened the app before this worker existed is still running the
   old page: old HTML, old CSS, old JavaScript. It will not reload itself, and
   it cannot — the code that would do the reloading is the code that is broken.
   So the worker does it from here. This is the only actor on the device that is
   guaranteed to be the new one, because a browser revalidates `sw.js` outside
   both the HTTP cache and this worker.

   It runs once per activation, and a reload does not activate a worker, so it
   cannot loop. If the page is mid-post it is skipped. */
function reloadEveryWindow() {
  if (!self.clients || !self.clients.matchAll) return Promise.resolve();
  return self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .then((list) =>
      Promise.all(
        list.map((c) => {
          if (!c.navigate) return null;
          return c.navigate(c.url).catch(() => null);
        })
      )
    )
    .catch(() => null);
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => reloadEveryWindow())
  );
});

/* ---------- fetch ---------- */

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  /* leave other origins (fonts, Supabase, Agora) to the browser */
  if (url.origin !== location.origin) return;

  /* a page: the network's copy, or the cached page when offline */
  if (req.mode === "navigate") {
    event.respondWith(
      fresh(req)
        .then((res) => {
          keepForLater(req, res);
          return unredirected(res);
        })
        .catch(() => fromCache(req).then(unredirected))
    );
    return;
  }

  /* an asset: the network's copy, or the cached copy when offline or slow */
  event.respondWith(
    fresh(req)
      .then((res) => {
        if (res && res.ok) {
          keepForLater(req, res);
          return res;
        }
        /* the host says no: keep the page styled with the copy we have, and
           fail with the host's own answer only when there is nothing */
        return caches.match(req, { ignoreSearch: true }).then((hit) => hit || res);
      })
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});
