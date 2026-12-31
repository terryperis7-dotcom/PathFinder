/* ============================================================
   The sample lesson — /lesson/index.html?sample=1

   A room with people in it, for anyone who wants to see one before booking:
   the physics lesson the room was designed around, with its two photographs,
   its board, its formula and its two messages. It is one device on its own.
   No account, no camera, no server; the clock and the fee are worked out by the
   same code a real lesson uses.

     ?sample=1                the learner's side, from the lobby
     ?sample=1&live=1         straight into the room
     ?sample=1&as=tutor       a tutor's lobby, with the learner arriving
   ============================================================ */

const SAMPLE_BOARD =
  '<svg viewBox="0 0 500 560" fill="none" aria-hidden="true">' +
  '<line x1="32" y1="280" x2="468" y2="280" stroke="#64748b" stroke-width="2" />' +
  '<line x1="250" y1="44" x2="250" y2="516" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="7 7" />' +
  '<line x1="112" y1="64" x2="250" y2="280" stroke="#059669" stroke-width="3.5" />' +
  '<line x1="250" y1="280" x2="342" y2="490" stroke="#d97706" stroke-width="3.5" />' +
  '<circle cx="250" cy="280" r="5" fill="#059669" />' +
  '<text x="40" y="72">Air (n₁ = 1.00) · θ₁ = 42°</text>' +
  '<text x="40" y="314">Glass (n₂ = 1.50) · θ₂ = 26.5°</text>' +
  "</svg>";

function sampleQuery(key) {
  try {
    return new URLSearchParams(location.search).get(key) || "";
  } catch (e) {
    return "";
  }
}
function sampleWanted() {
  return sampleQuery("sample") === "1";
}

function sampleBrief(role) {
  const base = {
    mode_label: "Online",
    extra_minutes: 0,
    people_total: 2,
    seats_total: 2,
    guests: [],
    group: false,
    paid: true,
    settlement: null,
    state: "Confirmed",
    demo: true,
    sample: true
  };
  if (role === "tutor")
    return Object.assign(base, {
      booking_id: 482911,
      role: "tutor",
      subject: "English",
      slot_label: "Mon · 10 AM–12 PM",
      minutes: 30,
      rate_kes: 450,
      tutor_name: "Emmanuel Mwangi",
      learner_name: "TREVOR",
      my_id: "demo-tutor",
      my_name: "Emmanuel Mwangi",
      fee_label: "KSh 230"
    });
  return Object.assign(base, {
    booking_id: 482910,
    role: "learner",
    subject: "Physics Paper 2 · Optics & Waves",
    slot_label: "Thu · 2–3 PM",
    minutes: 52,
    rate_kes: 1500,
    tutor_name: "Mr. David Ochieng",
    learner_name: "Faith Wanjiku",
    tutor_verified: true,
    tutor_tsc: "482910",
    my_id: "demo-learner",
    my_name: "Faith Wanjiku",
    fee_label: "KSh 650",
    stills: { main: "../assets/img/call/tutor.jpg", self: "../assets/img/call/learner.jpg" },
    law: {
      name: "Snell's law",
      line: "n₁ sin θ₁ = n₂ sin θ₂",
      worked: "θ₂ = arcsin(sin 42° / 1.50) ≈ 26.5°"
    },
    messages: [
      {
        id: "s1",
        name: "Mr. David Ochieng",
        from_id: "demo-tutor",
        clock: "14:18",
        body: "Measure θ₁ from the normal line, not the surface."
      },
      { id: "s2", name: "Faith Wanjiku", from_id: "demo-learner", clock: "14:19", body: "Got it! Getting 26.5°." }
    ]
  });
}

/* The other seat, on the same local channel two real tabs would use, so the
   headcount in the sample is counted and not written in. */
const Sample = { other: null, timer: 0 };
function sampleOtherArrives(brief, afterMs) {
  if (Sample.other || Sample.timer) return;
  Sample.timer = setTimeout(() => {
    const side = brief.role === "tutor" ? "learner" : "tutor";
    Sample.other = roomLocalChannel("lesson:" + brief.booking_id, "demo-" + side);
    Sample.other.subscribe(() => {
      Sample.other.track({
        id: "demo-" + side,
        name: side === "tutor" ? brief.tutor_name : brief.learner_name,
        role: side,
        hand: false,
        at: Date.now()
      });
    });
  }, afterMs);
}
function sampleOtherLeaves() {
  if (Sample.timer) clearTimeout(Sample.timer);
  Sample.timer = 0;
  if (!Sample.other) return;
  Sample.other.untrack();
  Sample.other.close();
  Sample.other = null;
}

/* what is already in the room when you walk in */
function sampleDress(brief) {
  const wrap = document.getElementById("boardWrap");
  if (wrap && brief.role === "learner" && !wrap.querySelector("svg")) wrap.insertAdjacentHTML("afterbegin", SAMPLE_BOARD);
  if (brief.messages) uiChatLoad(brief.messages);
}
/* 25:42 left, twenty-six minutes used: the clock runs on from there */
function sampleClock() {
  if (LSN.role !== "learner") return;
  Settle.minutes = 51 + 13 / 60;
  settleSetStart(Date.now() - (25 * 60 + 31) * 1000);
}
