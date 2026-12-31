/* ============================================================
   The live room's second layer.

   app.js runs the lesson — the channel, the tracks, the board, the chat and the
   settlement. This file decorates the room around it and never touches any of
   that: the header, the overlay on the person you are talking to, the note card
   in the panel, the safeguard strip, and the two small sheets (connection and
   safeguarding) that open from them.

   Everything here is defensive on purpose. A missing element, an SDK that was
   blocked, a browser without Web Audio — none of it may stop a lesson being
   joined, so every paint is guarded and every timer is allowed to find its
   element gone.

   It loads after app.js and reads the same globals: LSN (state), UI (what is
   painted), Media (tracks). Nothing new is required to exist for it to run.
   ============================================================ */

(function liveRoom() {
  if (typeof document === "undefined") return;

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const setText = (sel, text) => {
    const el = typeof sel === "string" ? $(sel) : sel;
    if (el && el.textContent !== String(text)) el.textContent = String(text);
  };
  const esc = (s) =>
    String(s == null ? "" : s).replace(
      /[<>&"]/g,
      (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]
    );
  const brief = () => (typeof LSN !== "undefined" && LSN.brief) || {};
  const myRole = () => (brief().role === "tutor" ? "tutor" : "learner");
  const isTutor = () => myRole() === "tutor";

  /* ---------- one topic, from the lesson's own agenda ----------
     The design asks for a breadcrumb like "1-on-1 Coaching · Optics & Waves".
     That second half is a real thing — the first topic on this subject's agenda,
     which the lobby already shows. Nothing is invented: if the subject has no
     agenda, the crumb is just the mode and the time. */
  function crumb() {
    const b = brief();
    const mode = b.mode_label || (b.mode === "home" ? "Home visit" : "1-on-1 coaching");
    let topic = "";
    try {
      if (typeof lessonAgenda === "function") topic = lessonAgenda(b.subject)[0] || "";
    } catch (e) {
      topic = "";
    }
    return [mode, topic].filter(Boolean).join(" · ");
  }

  /* ---------- the header ---------- */
  function paintHeader() {
    const b = brief();
    setText("#liveTitle", b.subject || "Lesson");
    /* app.js appends "demo call · only you" to #liveMeta; keep its words and put
       the breadcrumb in front rather than replacing them */
    const meta = $("#liveMeta");
    if (meta) {
      const tail = meta.dataset.lsnTail || (meta.textContent || "").includes("demo call") ? "demo call · only you" : "";
      if ((meta.textContent || "").includes("demo call")) meta.dataset.lsnTail = "demo call · only you";
      const line = [crumb(), tail].filter(Boolean).join(" · ");
      if (line && meta.textContent !== line) meta.textContent = line;
    }

    /* the verified chip is only shown when this tutor's registration has really
       been recorded — never as decoration. In a demo it stays hidden too: a demo
       is not a verified tutor. */
    const chip = $("#liveVerified");
    if (chip) {
      const verified = Boolean(b.tutor_verified) && !b.demo;
      chip.hidden = !verified;
      if (verified) chip.title = "TSC registration on file and checked: " + (b.tutor_tsc || "on record");
    }

    /* who is on the other side of this call, with their own number under their
       name rather than a generic "Tutor". In the demo call there is nobody on
       the other side, so the name stays whatever the video really is. */
    const who = isTutor() ? b.learner_name : b.tutor_name;
    const nameEl = $("#mainVideoNameText");
    if (who && !b.demo) setText(nameEl || "#mainVideoName", who);
    const check = $(".lsn-name-check");
    if (check) check.style.display = b.tutor_tsc && !b.demo && !isTutor() ? "" : "none";
    const tsc = $("#ovTsc");
    if (tsc) {
      const num = isTutor() ? "" : b.tutor_tsc;
      tsc.textContent = num ? "TSC #" + num : b.demo ? "Demo call" : isTutor() ? "Learner" : "Tutor";
    }
    setText(
      "#ovSubject",
      b.demo ? "Demo call" : [b.subject, isTutor() ? "your lesson" : "1-on-1"].filter(Boolean).join(" · ")
    );

    /* New-1: there is no guardian block here any more.
       It read "Guardian summary shared with the guardian on record" (or named a
       `b.guardian_name` that no endpoint has ever returned). No server code sends
       a guardian anything, so the sentence was a promise the room could not keep.
       Removed rather than reworded: the strip keeps the Act, the safety sheet and
       the downloadable summary, which are all things that exist. */
  }

  /* ---------- who is talking ----------
     Two honest sources and nothing else: the local microphone's own level, and
     Agora's volume indicator for the remote person. If neither reports, the
     pill stays hidden rather than pretending somebody is speaking. */
  const speak = { local: 0, remote: 0, stopLocal: null, hooked: false };
  const SPEAK_ON = 0.06;
  const SPEAK_OFF = 0.02;
  let speaking = false;

  function paintSpeaking() {
    const pill = $("#speakingNow");
    if (!pill) return;
    const level = Math.max(speak.local, speak.remote);
    if (level > SPEAK_ON) speaking = true;
    else if (level < SPEAK_OFF) speaking = false;
    pill.hidden = !speaking;
  }

  function hookVolume() {
    if (speak.hooked) return;
    try {
      const client = typeof Media !== "undefined" && Media.client;
      if (!client) return;
      speak.hooked = true;
      if (typeof client.enableAudioVolumeIndicator === "function") {
        client.enableAudioVolumeIndicator();
        client.on("volume-indicator", (volumes) => {
          let top = 0;
          (volumes || []).forEach((v) => {
            /* local microphone: the engine reports a uid of 0 for it */
            const level = Number(v.level) || 0;
            if (v.uid === 0) speak.local = level / 100;
            else top = Math.max(top, level / 100);
          });
          speak.remote = top;
          paintSpeaking();
        });
      }
    } catch (e) {
      /* an SDK without the indicator simply has no speaking pill */
    }
  }

  function watchLocalMic() {
    if (speak.stopLocal || typeof mediaMicLevel !== "function") return;
    try {
      speak.stopLocal = mediaMicLevel((level) => {
        speak.local = level;
        paintSpeaking();
      });
    } catch (e) {
      speak.stopLocal = null;
    }
  }

  /* ---------- the connection sheet ----------
     The pill in the header is a button because "Connecting" is the sentence
     people stare at when a lesson will not start. Pressing it says exactly what
     each half of the room is doing, and what to do about it. */
  function sheet(html) {
    closeSheet();
    const wrap = document.createElement("div");
    wrap.className = "lsn-card-sheet";
    wrap.id = "lsnSheet";
    wrap.innerHTML = `<div class="lsn-card-sheet-in" role="dialog" aria-modal="true">${html}</div>`;
    wrap.addEventListener("click", (e) => {
      if (e.target === wrap || e.target.closest("[data-sheet-close]")) closeSheet();
    });
    document.body.appendChild(wrap);
    const first = wrap.querySelector("button");
    if (first) first.focus();
    return wrap;
  }
  function closeSheet() {
    const old = document.getElementById("lsnSheet");
    if (old) old.remove();
  }
  /* Call-16: the room's own accessible Yes/Stay dialog. Promise resolves true
     only on the confirm button; Escape, backdrop, Close or Stay resolves false. */
  function confirmSheet(message, yesLabel) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        document.removeEventListener("keydown", onKey, true);
        closeSheet();
        resolve(value);
      };
      const onKey = (e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          finish(false);
        }
      };
      const wrap = sheet(
        `<h3>Leave this lesson?</h3>
         <p>${esc(message || "")}</p>
         <div class="lsn-card-sheet-acts">
           <button class="lsn-btn is-ghost is-sm" data-sheet-close type="button">Stay</button>
           <button class="lsn-btn is-sm is-danger" id="sheetConfirm" type="button">${esc(yesLabel || "Leave")}</button>
         </div>`
      );
      document.addEventListener("keydown", onKey, true);
      wrap.addEventListener("click", (e) => {
        if (e.target === wrap || e.target.closest("[data-sheet-close]")) finish(false);
        if (e.target.closest("#sheetConfirm")) finish(true);
      });
      const stay = wrap.querySelector("[data-sheet-close]");
      if (stay) stay.focus();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    closeSheet();
    /* Escape puts the editor away again: the card is the view, the box is the
       tool, and a tool that will not close is in the way */
    const pane = $("#paneNotes");
    if (pane && pane.classList.contains("is-editing")) {
      pane.classList.remove("is-editing");
      const box = $("#notesBox");
      if (box) box.blur();
    }
  });

  function connectionSheet() {
    const net = (typeof UI !== "undefined" && UI.net) || "connecting";
    const state = String(net).toUpperCase();
    const good = /CONNECTED|SUBSCRIBED/.test(state);
    const remote = (() => {
      try {
        return typeof Media !== "undefined" ? Object.keys(Media.remote || {}).length : 0;
      } catch (e) {
        return 0;
      }
    })();
    const lite = Boolean(typeof LSN !== "undefined" && LSN.lite);
    sheet(`<h3>Connection</h3>
      <p>${good ? "The room is connected." : "The room is not fully connected yet."} A lesson runs on the audio track first — if the video stutters, your voice still gets through.</p>
      <dl>
        <dt>Room</dt><dd>${esc(good ? "Connected" : net)}</dd>
        <dt>Others on screen</dt><dd>${remote ? remote + " camera" + (remote > 1 ? "s" : "") : "nobody else yet"}</dd>
        <dt>Video quality</dt><dd>${lite ? "3G Lite — 240p, uses about a third of the data" : "Standard — 480p"}</dd>
        <dt>What is stored</dt><dd>Nothing. No audio and no video is recorded, and none of it leaves the two of you.</dd>
      </dl>
      <div class="lsn-card-sheet-acts">
        ${lite ? "" : '<button class="lsn-btn is-ghost is-sm" id="sheetLite" type="button">Use 3G Lite</button>'}
        <button class="lsn-btn is-sm" data-sheet-close type="button">Done</button>
      </div>`);
    /* the sheet offers the one thing that actually helps on a weak line */
    const liteBtn = document.getElementById("sheetLite");
    if (liteBtn)
      liteBtn.addEventListener("click", () => {
        try {
          if (typeof lessonSetLite === "function") lessonSetLite(true);
          say("3G Lite is on — 240p video from now on");
        } catch (e) {
          say("3G Lite could not be changed right now", "warn");
        }
        closeSheet();
      });
  }

  function safetySheet() {
    sheet(`<h3>How this room is protected</h3>
      <p>Everything here is a rule the platform is held to, not a promise:</p>
      <dl>
        <dt>Kenya Children Act 2022</dt><dd>An adult tutor and a learner are never alone off-platform. This room stays inside Pathfinder, where both sides can be reviewed.</dd>
        <dt>Who holds the booking</dt><dd>The learner who booked it sees the booking, the receipt and the notes on their own account, on their own page. A guardian can see any of it by being shown the screen — there is no guardian login yet, and nothing is sent to one.</dd>
        <dt>Nothing is recorded</dt><dd>No audio, no video and no screen capture is stored. The notes and the board are the only things kept, and both people can see them.</dd>
        <dt>No contact details</dt><dd>Phone numbers, handles and links are not allowed in the chat. If someone asks you to move the lesson to WhatsApp, report it — the report reaches a person.</dd>
        <dt>One tap to leave</dt><dd>End call closes the room for both sides. Nothing after that can reopen it without a new booking.</dd>
      </dl>
      <div class="lsn-card-sheet-acts">
        <button class="lsn-btn is-sm" data-sheet-close type="button">Close</button>
      </div>`);
  }

  /* A summary you can keep: what the lesson was, how long it ran, what is in
     the shared notes, and the board's stroke count. It writes a text file on
     the device — nothing is uploaded, and the guardian can be handed the file. */
  function downloadSummary() {
    const brief = (typeof LSN !== "undefined" && LSN.brief) || {};
    const notesBox = document.getElementById("notesBox");
    const notes = (notesBox && notesBox.value.trim()) || "";
    const clock = document.getElementById("clockValue");
    const lines = [
      "Pathfinder — lesson summary",
      "",
      "Lesson:   " + (brief.subject || "Lesson"),
      "With:     " + (brief.other_name || brief.tutor_name || brief.learner_name || "your tutor"),
      "When:     " + (brief.slot_label || ""),
      "Length:   " + ((clock && clock.textContent) || "not started"),
      "Room:     " + (brief.mode_label || "Online"),
      "",
      "Notes",
      "-----",
      notes || "(nothing was written down)",
      "",
      "This summary was written on the device that was in the lesson. No audio,",
      "video or screen capture is recorded by Pathfinder."
    ];
    try {
      const blob = new Blob([lines.join("\n")], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "lesson-summary-" + (brief.booking_id || "lesson") + ".txt";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      say("Summary downloaded");
    } catch (e) {
      say("This browser could not save the file", "warn");
    }
  }

  /* ---------- the note card ----------
     Live notes are just the lesson's shared notes, rendered. The card is a
     read-back of what is in the textarea plus the one formula the subject is
     about, so a learner who looks away for a minute can catch up. */
  const FORMULA = {
    Mathematics: {
      line: "a² = b² + c² − 2bc·cos A",
      worked: "b = 7, c = 9, A = 60° → a ≈ 8.2",
      tip: "Write the formula on the board first, substitute second. Marks come from the substitution."
    },
    Physics: {
      line: "v = f λ   ·   V = IR   ·   P = IV",
      worked: "f = 50 Hz, λ = 6.8 m → v ≈ 340 m/s",
      tip: "Always carry the unit into the answer. A number without a unit loses the last mark."
    },
    Chemistry: {
      line: "moles = mass ÷ molar mass",
      worked: "8 g of NaOH (M = 40) → 0.2 mol",
      tip: "Balance the equation before you touch the mole ratio."
    },
    Biology: {
      line: "Rate = change ÷ time",
      worked: "12 cm³ of O₂ in 4 min → 3 cm³/min",
      tip: "Label the axes and the units first — examiners give the mark for the label."
    },
    English: {
      line: "Point · Evidence · Explanation",
      worked: "Claim → quote → why it proves the claim",
      tip: "One idea per paragraph. Two half-ideas score less than one made properly."
    },
    Kiswahili: {
      line: "Kichwa · Utangulizi · Kiini · Hitimisho",
      worked: "Insha ya hoja: hoja tatu, kila moja na mfano",
      tip: "Tumia msamiati wa fasihi; usirudie neno moja mara tatu."
    }
  };
  function formulaFor() {
    const subject = String(brief().subject || "");
    const hit = Object.keys(FORMULA).find((k) => subject.toLowerCase().includes(k.toLowerCase()));
    return hit ? FORMULA[hit] : null;
  }

  function paintNotes() {
    const box = $("#notesBox");
    const body = $("#liveNoteBody");
    if (body && box) {
      /* the card is a read-back pinned to the top of the panel, not a second
         copy of the editor under it: long notes are shortened here and stay
         whole in the box below */
      const text = (box.value || "").trim();
      const lines = text ? text.split(/\n+/).length : 0;
      body.textContent = text.length > 260 ? text.slice(0, 260).replace(/\s+\S*$/, "") + "…" : text;
      body.dataset.meta = lines ? lines + (lines === 1 ? " line" : " lines") : "";
      /* the card's own head: the note's first line as its title, how much is in
         it, and the word that tells you it is not a local draft */
      const sync = $("#liveNoteSync");
      if (sync) sync.textContent = "Synced";
      const title = $("#liveNoteTitle");
      if (title) {
        const first = (text.split(/\n+/)[0] || "").trim();
        title.textContent = first ? first.replace(/^•\s*\d{2}:\d{2}\s*—\s*/, "").slice(0, 68) : "Live notes";
      }
      const bodyEl = $("#liveNoteBody");
      if (bodyEl) bodyEl.title = lines ? "Click to edit the shared notes" : "Click to write the first line";
      const meta = $("#liveNoteMeta");
      if (meta) meta.textContent = lines ? (lines === 1 ? "1 line" : lines + " lines") : "Nothing yet";
    }
    const f = formulaFor();
    const wrap = $("#liveNoteFormula");
    if (wrap) {
      wrap.hidden = !f;
      if (f) {
        setText("#liveNoteFormulaText", f.line);
        setText("#liveNoteWorked", "Worked: " + f.worked);
      }
    }
    const tip = $("#liveNoteTip");
    if (tip) {
      tip.hidden = !f;
      if (f) tip.textContent = "Examiner tip — " + f.tip;
    }
  }

  /* the editor is not open until somebody types in it: the design's rail is a
     note to read, and a box that is always there costs the two buttons below
     it their place on the screen */
  function openEditor(focus) {
    const pane = $("#paneNotes");
    if (!pane) return;
    pane.classList.add("is-editing");
    const box = $("#notesBox");
    if (focus && box) box.focus();
  }

  function addNote() {
    const box = $("#notesBox");
    if (!box) return;
    openEditor(false);
    const stamp = new Date().toLocaleTimeString("en-KE", { hour: "2-digit", minute: "2-digit", hour12: false });
    const line = "• " + stamp + " — ";
    const cur = box.value;
    box.value = (cur ? cur.replace(/\s+$/, "") + "\n" : "") + line;
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
    box.dispatchEvent(new Event("input", { bubbles: true }));
    paintNotes();
  }

  /* Saving to revision is a local promise, so it is labelled as one: the note
     goes into this lesson's own revision entry on this device, and the toast
     says exactly that. It never claims to have sent anything anywhere. */
  function saveRevision() {
    const box = $("#notesBox");
    const b = brief();
    const text = box ? box.value.trim() : "";
    if (!text) {
      say("There is nothing to save yet — write a line first.", "warn");
      return;
    }
    const key = "pf-lesson-revision-v1";
    let all = {};
    try {
      all = JSON.parse(localStorage.getItem(key) || "{}") || {};
    } catch (e) {
      all = {};
    }
    const id = String(b.booking_id || b.id || "lesson");
    all[id] = {
      subject: b.subject || "",
      topic: crumb().split(" · ")[1] || "",
      text: text.slice(0, 4000),
      savedAt: Date.now()
    };
    try {
      localStorage.setItem(key, JSON.stringify(all));
      say("Saved to revision on this device");
    } catch (e) {
      say("This device is full — the note could not be saved here.", "warn");
    }
  }

  /* the room already has one toast: same element, same tone vocabulary */
  function say(message, tone) {
    if (typeof toast === "function") toast(message, tone);
  }

  /* ---------- the fee, pro-rated as the clock runs ----------
     The design's rail ends with one line: "Pro-rated Fee  KSh 650". It is the
     published rate applied to the minutes used so far — the same arithmetic as
     pf_session_fee() and the settlement — so the number the learner glances at
     mid-lesson is the number they will be asked for at the end. In a demo it
     reads from the brief's own rate; in a live lesson from the same fields the
     settlement uses. Nothing here invents a currency or a discount. */
  function paintFee() {
    const el = $("#liveFee");
    if (!el) return;
    const b = brief();
    let fee = 0;
    try {
      const rate = Math.max(0, Math.round(Number(b.rate_kes) || 0));
      const started = typeof Settle !== "undefined" && Settle.startedAt ? Settle.startedAt : 0;
      const agreed = Math.max(15, Math.round(Number(b.minutes) || 60));
      const extra = Math.max(0, Math.round(Number(b.extra_minutes) || 0));
      if (!rate) {
        /* no rate on the brief: the server's own figure is the honest one */
        el.textContent = b.fee_label || "—";
        return;
      }
      const used = started ? Math.max(1, Math.round((Date.now() - started) / 60000)) : agreed;
      const billed = started ? Math.min(Math.max(used, 1), agreed + extra + 15) : agreed;
      fee = Math.min(100000, Math.max(10, Math.round((rate * billed) / 60 / 10) * 10));
    } catch (e) {
      return;
    }
    const label = "KSh " + fee.toLocaleString();
    if (el.textContent !== label) el.textContent = label;
  }

  /* ---------- the board, from both ends ----------
     The bar's Whiteboard button and the header's "Full whiteboard" segment are
     the same idea, so they stay in step. */
  function paintBoardButton() {
    const btn = $("#ctlBoard");
    const live = document.getElementById("liveScreen");
    if (!btn || !live) return;
    const on = live.getAttribute("data-view") === "board";
    btn.setAttribute("aria-pressed", String(on));
    btn.classList.toggle("is-on", on);
  }

  /* ---------- wiring ---------- */
  function wire() {
    const netPill = $("#netPill");
    if (netPill) netPill.addEventListener("click", connectionSheet);
    const guardMore = $("#guardMore");
    if (guardMore) guardMore.addEventListener("click", safetySheet);

    /* "who is in the room" is a question with one answer: the People tab */
    const peoplePill = $("#peoplePill");
    if (peoplePill)
      peoplePill.addEventListener("click", () => {
        const tab = $("#tabPeople");
        if (tab) tab.click();
        if (typeof lessonTogglePanel === "function") lessonTogglePanel(true);
      });

    /* the waiting card offers the same thing the header does */
    const waitInvite = $("#waitInvite");
    if (waitInvite)
      waitInvite.addEventListener("click", () => {
        const real = $("#inviteBtn");
        if (real) real.click();
      });

    const summaryLink = $("#summaryLink");
    if (summaryLink) summaryLink.addEventListener("click", downloadSummary);

    const litePill = $("#litePill");
    if (litePill)
      litePill.addEventListener("click", () => {
        if (typeof lessonSetLite === "function") lessonSetLite(!(typeof LSN !== "undefined" && LSN.lite));
      });

    const addBtn = $("#addNoteBtn");
    if (addBtn) addBtn.addEventListener("click", addNote);
    const editBtn = $("#editNotes");
    if (editBtn) editBtn.addEventListener("click", () => openEditor(true));
    const bodyEl = $("#liveNoteBody");
    if (bodyEl) {
      bodyEl.addEventListener("click", () => openEditor(true));
      bodyEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openEditor(true);
        }
      });
    }
    const saveBtn = $("#saveRevisionBtn");
    if (saveBtn) saveBtn.addEventListener("click", saveRevision);

    const chatList = $("#chatList");
    if (chatList) {
      const mo = new MutationObserver(paintChatCount);
      mo.observe(chatList, { childList: true });
    }

    const box = $("#notesBox");
    if (box) {
      box.addEventListener("input", paintNotes);
      /* the shared-notes write is debounced by app.js; read it back on blur too */
      box.addEventListener("blur", paintNotes);
    }

    /* full whiteboard from the bar, mirrored from the header segment */
    const ctlBoard = $("#ctlBoard");
    if (ctlBoard)
      ctlBoard.addEventListener("click", () => {
        const live = document.getElementById("liveScreen");
        const on = live && live.getAttribute("data-view") === "board";
        /* on → back to the call; the board is not a second layout you get stuck in */
        const target = document.querySelector(`#viewSwitch [data-view="${on ? "gallery" : "board"}"]`);
        if (target) target.click();
        setTimeout(paintBoardButton, 30);
      });
    $$("#viewSwitch [data-view]").forEach((b) => b.addEventListener("click", () => setTimeout(paintBoardButton, 30)));

    /* "full screen" on the video: the gallery layout is the honest version of
       it on a two-person call, and the board comes back with one press */
    const ovBoard = $("#ovBoard");
    if (ovBoard)
      ovBoard.addEventListener("click", () => {
        const target = document.querySelector('#viewSwitch [data-view="board"]');
        if (target) {
          /* pressing it while already on the board comes back to the call */
          const live = document.getElementById("liveScreen");
          if (live && live.getAttribute("data-view") === "board") {
            const back = document.querySelector('#viewSwitch [data-view="split"]');
            if (back) back.click();
          } else target.click();
        }
      });

    /* Full screen, honestly: on a phone the browser's own bars are a third of
       the height of the room, and a lesson is the one screen in this site where
       that trade is worth making. The layout switch below it stays exactly what
       it was — this only also asks the browser to drop its chrome, and only
       where the browser allows it (Chrome on Android does; an iPhone tab
       cannot, which is what Add to Home Screen is for). */
    function roomFullscreen(want) {
      try {
        const d = document;
        const el = d.documentElement;
        const on = d.fullscreenElement || d.webkitFullscreenElement;
        if (want === false) {
          if (!on) return false;
          (d.exitFullscreen || d.webkitExitFullscreen || function () {}).call(d);
          return true;
        }
        if (on) return false;
        const ask = el.requestFullscreen || el.webkitRequestFullscreen;
        if (!ask) return false;
        ask.call(el).catch(() => {});
        return true;
      } catch (e) {
        /* a browser that says no keeps its bars, and the room still works */
        return false;
      }
    }

    const ovFull = $("#ovFull");
    if (ovFull)
      ovFull.addEventListener("click", () => {
        if (window.matchMedia && window.matchMedia("(max-width: 1023px)").matches) roomFullscreen(true);
        const live = document.getElementById("liveScreen");
        const on = live && live.getAttribute("data-view") === "gallery";
        const target = document.querySelector(`#viewSwitch [data-view="${on ? "split" : "gallery"}"]`);
        if (target) target.click();
      });

    /* the board's own Full button keeps the bar button honest too */
    const boardFull = $("#boardFull");
    if (boardFull)
      boardFull.addEventListener("click", () => {
        roomFullscreen(true);
        setTimeout(paintBoardButton, 30);
      });

    /* the leave button says "End call", as the design asks, and still warns a
       tutor that ending closes the room for both of them */
    const leave = $("#ctlLeave");
    if (leave)
      leave.addEventListener(
        "click",
        () => {
          if (isTutor() && leave.dataset.warned !== "1") {
            leave.dataset.warned = "1";
            say("Ending now closes the room for your learner too.", "warn");
          }
        },
        true
      );
  }

  /* the chat tab says how many messages are in it */
  function paintChatCount() {
    const badge = $("#chatCount");
    const list = $("#chatList");
    if (!badge || !list) return;
    const n = list.querySelectorAll(".lsn-msg").length;
    badge.textContent = String(n);
    badge.hidden = n === 0;
  }

  /* ---------- when the room opens ---------- */
  let painted = false;
  function paintAll() {
    paintHeader();
    paintNotes();
    paintChatCount();
    paintBoardButton();
    paintFee();
    watchLocalMic();
    hookVolume();
    painted = true;
  }

  /* app.js reveals #liveScreen and adds .is-on; watch for it rather than
     assuming when it happens */
  /* ---------- where the faces sit ----------
     Two people in a call: the picture is the point and the board is beside it.
     Full whiteboard: the board is the point, and the video used to be a floating
     tile on top of it — covering the very corner the tutor was writing in. In
     that view the faces move into the rail, under the messages: still visible,
     costing the board nothing.

     Both people are on screen in every view — the other person large, you small —
     which is what a two-person call is meant to look like. On a phone the rail is
     a sheet that can be closed, so the faces stay on the picture there. */
  function placeVideos() {
    const live = document.getElementById("liveScreen");
    const canvas = document.getElementById("liveCanvas");
    const rail = document.getElementById("railVideo");
    const main = document.getElementById("mainVideoBox");
    const tiles = document.getElementById("tileBox");
    if (!live || !canvas || !rail || !main || !tiles) return false;

    const view = live.getAttribute("data-view") || "split";
    const narrow =
      typeof window.matchMedia === "function" && window.matchMedia("(max-width: 1023px)").matches;
    /* the rail slot lives in the chat pane, so it is only a home for the faces
       while that pane is the one showing — on the Notes or People tab the slot is
       display:none and the faces would vanish with it */
    const paneChat = document.getElementById("paneChat");
    const chatShown = !paneChat || paneChat.classList.contains("is-on");
    const wanted = view === "board" && !narrow && live.classList.contains("is-panel") && chatShown;
    const there = main.parentNode === rail;
    if (wanted === there) return wanted;

    if (wanted) {
      rail.hidden = false;
      rail.appendChild(main);
      rail.appendChild(tiles);
      main.classList.add("is-rail");
      tiles.classList.add("is-rail");
    } else {
      /* back where the markup put them: in the canvas, before the board */
      const board = canvas.querySelector(".lsn-board-wrap");
      if (board && board.parentNode === canvas) {
        canvas.insertBefore(main, board);
        canvas.insertBefore(tiles, board);
      } else {
        canvas.appendChild(main);
        canvas.appendChild(tiles);
      }
      rail.hidden = true;
      main.classList.remove("is-rail");
      tiles.classList.remove("is-rail");
    }

    /* Moving a node does not interrupt an Agora track — the <video> travels with
       its box — but the canvas has changed width, so the board is measured again. */
    if (typeof boardResize === "function") setTimeout(boardResize, 30);
    return wanted;
  }

  /* Call-17: with two people on screen, keep your own tile small and let the
     learner/tutor move it out of the way of the other face or the controls. */
  function wireSelfDrag() {
    const box = $("#tileBox");
    if (!box || box.dataset.dragWired === "1") return;
    box.dataset.dragWired = "1";
    let drag = null;
    box.addEventListener("pointerdown", (e) => {
      const tile = e.target.closest('.lsn-tile[data-key="self"]');
      if (!tile || !tile.classList.contains("is-draggable")) return;
      const canvas = $("#liveCanvas");
      if (!canvas) return;
      const cr = canvas.getBoundingClientRect();
      const tr = tile.getBoundingClientRect();
      drag = { tile, dx: e.clientX - tr.left, dy: e.clientY - tr.top, cr, tr };
      try { tile.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    box.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const { tile, dx, dy, cr, tr } = drag;
      /* the tile travels with the pointer, but never off the canvas and never
         over the control bar at the bottom of it */
      const x = Math.max(4, Math.min(cr.width - tr.width - 4, e.clientX - cr.left - dx));
      const y = Math.max(4, Math.min(cr.height - tr.height - 4, e.clientY - cr.top - dy));
      tile.style.transform =
        "translate(" +
        Math.round(x - (tr.left - cr.left)) +
        "px," +
        Math.round(y - (tr.top - cr.top)) +
        "px)";
    });
    const end = () => { drag = null; };
    box.addEventListener("pointerup", end);
    box.addEventListener("pointercancel", end);
  }

  function watchRoom() {
    const live = document.getElementById("liveScreen");
    if (!live) return;
    const tick = () => {
      placeVideos();
      if (live.classList.contains("is-on")) paintAll();
      else if (painted) painted = false;
    };
    tick();
    const mo = new MutationObserver(tick);
    mo.observe(live, { attributes: true, attributeFilter: ["class", "data-view"] });
    /* the panel's tabs change which pane is showing, and a pane is not the live
       screen — without this, opening Notes on the whiteboard would hide the faces */
    const paneChat = document.getElementById("paneChat");
    if (paneChat) {
      const paneMo = new MutationObserver(() => placeVideos());
      paneMo.observe(paneChat, { attributes: true, attributeFilter: ["class"] });
    }
    wireSelfDrag();
    /* a view switch changes the board's box, so the canvas has to be measured
       again — without this the board keeps the size of the view it was born in */
    mo.callback = null;
    const onView = () => {
      placeVideos();
      if (typeof boardResize === "function") boardResize();
      if (typeof boardRepaint === "function") boardRepaint();
    };
    $$("#viewSwitch [data-view]").forEach((b) => b.addEventListener("click", () => setTimeout(onView, 60)));
    const railToggle = document.querySelector("#panelToggle, #railToggle");
    if (railToggle) railToggle.addEventListener("click", () => setTimeout(onView, 60));
    /* the brief arrives after the first paint in every path */
    let tries = 0;
    const poll = setInterval(() => {
      tries += 1;
      if (brief().subject || tries > 40) {
        clearInterval(poll);
        paintAll();
      }
    }, 250);
  }

  function boot() {
    wire();
    watchRoom();
    paintAll();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  /* exported for the tests, and for app.js if it ever wants to repaint */
  window.LiveUI = {
    paintAll,
    paintNotes,
    paintChatCount,
    addNote,
    openEditor,
    saveRevision,
    crumb,
    connectionSheet,
    safetySheet,
    confirmSheet,
    placeVideos
  };
})();
