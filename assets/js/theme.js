/* PathFinder Kenya — light and dark, chosen by the person reading.
 *
 * This file is loaded in <head>, synchronously, before the page is painted.
 * That is the whole point: if the choice were applied after the page appeared,
 * a dark-mode reader would get a flash of white every time they moved between
 * pages. The site allows no inline script (Content-Security-Policy: script-src
 * 'self'), so this small same-origin file is the only place it can happen.
 *
 * Three answers are possible:
 *   "light"   the person chose light
 *   "dark"    the person chose dark
 *   "system"  nobody has chosen: follow the phone (the default)
 *
 * The choice is stored in localStorage under pf-theme-v1 and is per browser,
 * not per account: a shared phone in a cyber café should not carry somebody
 * else's preference into the next person's session.
 */
(function () {
  "use strict";

  var KEY = "pf-theme-v1";
  var root = document.documentElement;
  var META_LIGHT = "#0e7357";
  var META_DARK = "#0f1013";

  function read() {
    try {
      var v = localStorage.getItem(KEY);
      return v === "light" || v === "dark" ? v : "system";
    } catch (e) {
      /* private mode, or storage turned off: follow the phone */
      return "system";
    }
  }

  function write(v) {
    try {
      localStorage.setItem(KEY, v);
    } catch (e) {
      /* the page still switches; it just will not be remembered */
    }
  }

  /* The site opens light. Always. A dark page on first load reads as "broken"
     to a learner in a bright classroom or a cyber café, and the phone's own
     setting is often inherited from a game or a video app. Somebody who wants
     dark taps the switch once and it is remembered under pf-theme-v1. */
  function resolve(choice) {
    return choice === "dark" ? "dark" : "light";
  }

  function apply(choice) {
    var now = resolve(choice);
    /* One attribute, always written. No "follow the phone" state is left, so
       the first paint and the hundredth are the same colour. */
    root.setAttribute("data-theme", now);
    root.setAttribute("data-theme-default", "light");
    root.style.colorScheme = now;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", now === "dark" ? META_DARK : META_LIGHT);
    return now;
  }

  function paint() {
    var now = resolve(read());
    var isDark = now === "dark";
    var btns = document.querySelectorAll("[data-theme-btn]");
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      b.setAttribute("aria-pressed", isDark ? "true" : "false");
      b.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
      b.setAttribute("title", isDark ? "Switch to light mode" : "Switch to dark mode");
      var ic = b.querySelector("svg use");
      if (ic) ic.setAttribute("href", isDark ? "#i-sun" : "#i-moon");
      var label = b.querySelector(".theme-btn-label");
      if (label) label.textContent = isDark ? "Light" : "Dark";
    }
    return isDark;
  }

  function set(choice) {
    var next = choice === "light" || choice === "dark" ? choice : "system";
    write(next);
    apply(next);
    paint();
    return next;
  }

  function toggle() {
    /* a tap always makes a choice, even if the phone was deciding before */
    return set(resolve(read()) === "dark" ? "light" : "dark");
  }

  /* the button does not exist yet when this file runs, so one listener on the
     document covers every page and every later re-render */
  document.addEventListener("click", function (e) {
    var t = e.target;
    while (t && t !== document) {
      if (t.hasAttribute && t.hasAttribute("data-theme-btn")) {
        e.preventDefault();
        toggle();
        return;
      }
      t = t.parentNode;
    }
  });

  apply(read());
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", paint);
  } else {
    paint();
  }

  window.pfTheme = {
    key: KEY,
    get: read,
    resolve: resolve,
    set: set,
    toggle: toggle,
    paint: paint,
    /* the markup both the top bar and the public header use */
    button: function () {
      return (
        '<button type="button" class="theme-btn" data-theme-btn aria-pressed="false" aria-label="Switch to dark mode" title="Switch to dark mode">' +
        '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-moon" /></svg>' +
        '<span class="theme-btn-label">Dark</span>' +
        "</button>"
      );
    }
  };
})();
