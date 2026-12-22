/* ============================================================
   Live lesson — Supabase Realtime.

   Vercel cannot hold a WebSocket open for us, so the live side of the room is
   Supabase Realtime: one channel per lesson, named after the lesson id, carrying
   broadcast events (chat, stroke, clear, hand, notes, ended) and presence (who is
   in the room).

   Broadcast is the fast path. It is not the record: every message, stroke and
   note is also written to the database, which is how a late joiner sees the
   board and the conversation that happened before they arrived.

   Reconnecting is the part that is easy to get wrong. Each event carries an id,
   and ids already applied are ignored — so a reconnect that replays a burst
   cannot produce a duplicated message or a second copy of a line on the board.
   ============================================================ */

const Room = {
  client: null,
  channel: null,
  me: null,
  channelName: "",
  status: "idle",
  everJoined: false,
  seen: new Set(),
  on: {}
};

function roomAvailable() {
  return Boolean(window.supabase && typeof window.supabase.createClient === "function");
}

function roomJoin(cfg) {
  if (!roomAvailable()) throw new Error("The realtime library did not load. Reload the page.");
  const c = cfg || {};
  Room.me = c.me || { id: "unknown", name: "Someone", role: "learner" };
  Room.on = c.on || {};
  Room.channelName = c.channel;
  Room.seen = new Set();

  Room.client = window.supabase.createClient(c.url, c.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: c.jwt ? { Authorization: "Bearer " + c.jwt } : {} },
    realtime: { params: { eventsPerSecond: 20 } }
  });

  const channel = Room.client.channel(c.channel, {
    config: {
      broadcast: { self: false, ack: false },
      presence: { key: String(Room.me.id) }
    }
  });

  channel.on("broadcast", { event: "lesson" }, (msg) => roomReceive(msg && msg.payload));
  channel.on("presence", { event: "sync" }, () => roomPeopleChanged());
  channel.on("presence", { event: "join" }, () => roomPeopleChanged());
  channel.on("presence", { event: "leave" }, () => roomPeopleChanged());

  Room.channel = channel;

  channel.subscribe((status) => {
    Room.status = status;
    if (typeof Room.on.status === "function") Room.on.status(status);
    if (status === "SUBSCRIBED") {
      channel.track({
        id: Room.me.id,
        name: Room.me.name,
        role: Room.me.role,
        hand: false,
        at: Date.now()
      });
      /* a reconnect must not leave a hole in the conversation */
      if (Room.everJoined && typeof Room.on.resync === "function") Room.on.resync();
      Room.everJoined = true;
    }
  });

  return channel;
}

function roomSend(payload) {
  if (!Room.channel || Room.status !== "SUBSCRIBED") return false;
  const body = Object.assign({ id: uid("e"), t: "?", at: Date.now(), from: Room.me.id }, payload || {});
  try {
    Room.channel.send({ type: "broadcast", event: "lesson", payload: body });
    return true;
  } catch (e) {
    return false;
  }
}

function roomReceive(payload) {
  if (!payload || !payload.t) return;
  /* our own events are not echoed back; this guards a client that does echo */
  if (String(payload.from) === String(Room.me.id)) return;
  const key = String(payload.id || "");
  if (key && Room.seen.has(key)) return;
  if (key) {
    Room.seen.add(key);
    if (Room.seen.size > 800) Room.seen = new Set(Array.from(Room.seen).slice(-400));
  }
  const fn = Room.on[payload.t];
  if (typeof fn === "function") fn(payload);
}

function roomPeople() {
  if (!Room.channel || typeof Room.channel.presenceState !== "function") return [];
  let state = {};
  try {
    state = Room.channel.presenceState() || {};
  } catch (e) {
    state = {};
  }
  const out = [];
  Object.keys(state).forEach((key) => {
    (state[key] || []).forEach((meta) => {
      if (!meta) return;
      out.push({
        id: String(meta.id || key),
        name: String(meta.name || "Someone"),
        role: String(meta.role || ""),
        hand: Boolean(meta.hand)
      });
    });
  });
  /* me first, then the tutor, then everyone else */
  out.sort((a, b) => {
    if (a.id === Room.me.id) return -1;
    if (b.id === Room.me.id) return 1;
    if (a.role === "tutor" && b.role !== "tutor") return -1;
    if (b.role === "tutor" && a.role !== "tutor") return 1;
    return a.name.localeCompare(b.name);
  });
  return out;
}

function roomPeopleChanged() {
  const people = roomPeople();
  if (typeof Room.on.people === "function") Room.on.people(people);
}

function roomSetHand(raised) {
  if (!Room.channel || typeof Room.channel.track !== "function") return false;
  try {
    Room.channel.track({
      id: Room.me.id,
      name: Room.me.name,
      role: Room.me.role,
      hand: Boolean(raised),
      at: Date.now()
    });
    return true;
  } catch (e) {
    return false;
  }
}

function roomLeave() {
  if (!Room.channel) return;
  try {
    Room.channel.untrack();
  } catch (e) {}
  try {
    Room.client.removeChannel(Room.channel);
  } catch (e) {}
  Room.channel = null;
  Room.client = null;
  Room.status = "idle";
  Room.everJoined = false;
  Room.seen = new Set();
}
