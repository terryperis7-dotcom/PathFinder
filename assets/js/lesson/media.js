/* ============================================================
   Live lesson — video and audio (Agora, vendored; mode "rtc", codec "vp8").

   Two rules shape this file.

   1. Media is bought in stages. Ask for camera and microphone together; if that
      fails, ask for the microphone alone, then the camera alone, then join with
      no tracks at all. Somebody on a laptop with a broken camera should still
      be able to watch the board and type in the chat.
   2. 480p by default, 240p with dual-stream when 3G Lite is on, so a phone on
      mobile data receives the small stream instead of being starved of the big
      one.

   Nothing here reads a secret: the appId and the token arrive from the edge
   function, and the App Certificate never exists in the browser.
   ============================================================ */

const Media = {
  client: null,
  mic: null,
  cam: null,
  screen: null,
  sharing: false,
  joined: false,
  lite: false,
  remote: {},
  audioHeard: {},
  on: {},
  videoEl: null
};

function mediaSupported() {
  return typeof AgoraRTC !== "undefined";
}

function mediaEmit(name, payload) {
  const fn = Media.on[name];
  if (typeof fn === "function") fn(payload);
}

function mediaErrorText(err) {
  const code = err && (err.code || err.name);
  const message = String((err && (err.message || err.reason)) || "");
  if (code === "PERMISSION_DENIED" || /permission|denied|NotAllowed/i.test(message + " " + code))
    return "The browser blocked the camera or microphone. Allow access in the address bar, then try again.";
  if (code === "DEVICE_NOT_FOUND" || /not found|no device|NotFound/i.test(message + " " + code))
    return "No camera or microphone was found on this device.";
  if (code === "NOT_READABLE" || /could not start|NotReadable|track/i.test(message + " " + code))
    return "The camera is already in use by another app. Close it and try again.";
  if (code === "INVALID_TOKEN" || /token/i.test(message))
    return "The lesson token was refused. Rejoin to get a fresh one.";
  if (/full|Too many|500/i.test(message)) return "This room is full. Ask the tutor to make space and try again.";
  return message || "Video could not start on this device.";
}

/* ---------- buying media, in stages ---------- */
async function mediaAcquire(lite) {
  Media.lite = Boolean(lite);
  const quality = Media.lite ? "240p_1" : "480p_1";
  const result = { cam: false, mic: false, error: "" };

  if (!mediaSupported()) {
    result.error = "The video library did not load. Check the connection and reload the page.";
    return result;
  }

  /* Echo is a property of the room, not of the person who notices it: one open
     speaker and one open microphone in the same room and everybody hears
     themselves. Agora's echo canceller, noise suppressor and gain control are
     asked for explicitly here rather than relied on as defaults, because a
     device that gets it wrong is the loudest bug in the call. */
  const MIC = { encoderConfig: "speech_standard", AEC: true, ANS: true, AGC: true };

  try {
    const tracks = await AgoraRTC.createMicrophoneAndCameraTracks(MIC, { encoderConfig: quality });
    Media.mic = tracks[0];
    Media.cam = tracks[1];
    result.cam = true;
    result.mic = true;
    return result;
  } catch (both) {
    result.error = mediaErrorText(both);
  }

  try {
    Media.mic = await AgoraRTC.createMicrophoneAudioTrack(MIC);
    result.mic = true;
  } catch (micErr) {
    result.mic = false;
    if (!result.error) result.error = mediaErrorText(micErr);
  }

  try {
    Media.cam = await AgoraRTC.createCameraVideoTrack({ encoderConfig: quality });
    result.cam = true;
  } catch (camErr) {
    result.cam = false;
    if (!result.error) result.error = mediaErrorText(camErr);
  }

  if (!result.mic && !result.cam) {
    result.error = result.error || "This device has no usable camera or microphone. You can still watch and chat.";
  }
  return result;
}

function mediaPlayLocal(el) {
  if (!el) return;
  Media.videoEl = el;
  if (!Media.cam) return;
  try {
    Media.cam.play(el);
  } catch (e) {
    /* a detached element is not worth a crash: the join button still works */
  }
}

function mediaMicLevel(cb) {
  const timer = setInterval(() => {
    if (!Media.mic || typeof Media.mic.getVolumeLevel !== "function") return;
    let level = 0;
    try {
      level = Number(Media.mic.getVolumeLevel()) || 0;
    } catch (e) {
      level = 0;
    }
    cb(Math.max(0, Math.min(1, level)));
  }, 140);
  return () => clearInterval(timer);
}

async function mediaSetMic(on) {
  if (!Media.mic) return false;
  try {
    await Media.mic.setEnabled(Boolean(on));
    return true;
  } catch (e) {
    return false;
  }
}

async function mediaSetCam(on) {
  if (!Media.cam) return false;
  try {
    await Media.cam.setEnabled(Boolean(on));
    return true;
  } catch (e) {
    return false;
  }
}

/* ---------- joining the channel ---------- */
async function mediaJoin(cfg) {
  if (!mediaSupported()) throw new Error("The video library did not load. Reload the page.");
  if (!Media.client) {
    Media.client = AgoraRTC.createClient({ mode: "rtc", codec: "vp8" });
    mediaWireClient();
    /* the receipt's low stream: what a weak connection is sent */
    if (typeof Media.client.setLowStreamParameter === "function") {
      try {
        Media.client.setLowStreamParameter({ width: 320, height: 180, framerate: 15, bitrate: 140 });
      } catch (e) {
        /* older builds ignore this; dual stream still works with their default */
      }
    }
  }
  await Media.client.join(cfg.appId, cfg.channel, cfg.token, cfg.uid);
  Media.joined = true;
  if (Media.lite) {
    try {
      await Media.client.enableDualStream();
    } catch (e) {
      /* not fatal: the big stream still arrives */
    }
  }
  return Media.client;
}

async function mediaPublish() {
  if (!Media.client || !Media.joined) return false;
  const tracks = [];
  if (Media.mic) tracks.push(Media.mic);
  if (Media.screen) tracks.push(Media.screen);
  else if (Media.cam) tracks.push(Media.cam);
  if (!tracks.length) return false;
  if (Media.sharing && Media.cam) {
    try {
      await Media.client.unpublish(Media.cam);
    } catch (e) {}
  }
  await Media.client.publish(tracks);
  return true;
}

/* ---------- remote tiles ---------- */
function mediaWireClient() {
  const c = Media.client;

  c.on("user-published", async (user, mediaType) => {
    try {
      await c.subscribe(user, mediaType);
    } catch (e) {
      return;
    }
    if (mediaType === "video") {
      if (Media.lite) {
        try {
          await c.setRemoteVideoStreamType(user.uid, 1);
        } catch (e) {}
      }
      Media.remote[user.uid] = user;
      /* when their uplink drops, show a still picture and keep the voice */
      try {
        await c.setStreamFallbackOption(user.uid, 2);
      } catch (e) {}
      mediaEmit("tiles", Media.tileList());
    }
    if (mediaType === "audio" && user.audioTrack) {
      /* One speaker per person. Playing the same remote audio track twice — a
         re-subscribe after a reconnect will do it — doubles their volume and
         sounds like an echo, so the room keeps a list of who is already heard. */
      Media.audioHeard = Media.audioHeard || {};
      if (Media.audioHeard[user.uid]) return;
      try {
        user.audioTrack.play();
        Media.audioHeard[user.uid] = true;
      } catch (e) {}
    }
  });

  c.on("user-unpublished", (user, mediaType) => {
    if (mediaType === "video") {
      delete Media.remote[user.uid];
      mediaEmit("tiles", Media.tileList());
    }
  });

  c.on("user-left", (user) => {
    delete Media.remote[user.uid];
    if (Media.audioHeard) delete Media.audioHeard[user.uid];
    mediaEmit("tiles", Media.tileList());
  });

  c.on("user-joined", () => mediaEmit("people", null));

  c.on("connection-state-change", (cur, prev) => {
    mediaEmit("net", cur);
  });

  c.on("token-privilege-will-expire", () => mediaEmit("renew", null));
}

/* A flat list of the remote cameras on screen, newest last. */
Media.tileList = function tileList() {
  const user = (typeof LSN !== "undefined" && LSN.brief && (LSN.brief.tutor_name || LSN.brief.learner_name)) || "";
  return Object.keys(Media.remote).map((id) => {
    const u = Media.remote[id];
    return { uid: u.uid, name: "", user: u };
  });
};

function mediaRemoteName(uid) {
  const people = (typeof LSN !== "undefined" && LSN.people) || [];
  const hit = people.find((p) => String(p.agora_uid) === String(uid));
  return (hit && hit.name) || callOtherName();
}

/* ---------- quality ---------- */
async function mediaSetLite(lite) {
  Media.lite = Boolean(lite);
  const quality = Media.lite ? "240p_1" : "480p_1";
  try {
    if (Media.cam && typeof Media.cam.setEncoderConfiguration === "function") {
      await Media.cam.setEncoderConfiguration(quality);
    }
  } catch (e) {}
  try {
    if (Media.client && Media.joined) {
      if (Media.lite) await Media.client.enableDualStream();
      else await Media.client.disableDualStream();
    }
  } catch (e) {}
  const remotes = Object.keys(Media.remote);
  for (let i = 0; i < remotes.length; i++) {
    try {
      await Media.client.setRemoteVideoStreamType(remotes[i], Media.lite ? 1 : 0);
    } catch (e) {}
  }
}

/* ---------- screen share ---------- */
async function mediaShareStart() {
  if (!mediaSupported()) throw new Error("Screen sharing needs the video library.");
  const made = await AgoraRTC.createScreenVideoTrack({ encoderConfig: "1080p_1" }, "disable");
  Media.screen = Array.isArray(made) ? made[0] : made;
  Media.sharing = true;
  if (Media.client && Media.joined) {
    if (Media.cam) {
      try {
        await Media.client.unpublish(Media.cam);
      } catch (e) {}
    }
    await Media.client.publish(Media.screen);
  }
  if (Media.screen && typeof Media.screen.on === "function") {
    Media.screen.on("track-ended", () => mediaShareStop());
  }
  return true;
}

async function mediaShareStop() {
  const track = Media.screen;
  Media.screen = null;
  Media.sharing = false;
  if (Media.client && Media.joined) {
    try {
      if (track) await Media.client.unpublish(track);
    } catch (e) {}
    if (Media.cam) {
      try {
        await Media.client.publish(Media.cam);
      } catch (e) {}
    }
  }
  if (track) {
    try {
      track.stop();
      track.close();
    } catch (e) {}
  }
  return true;
}

/* ---------- leaving ---------- */
async function mediaLeave() {
  Media.joined = false;
  const stop = (track) => {
    if (!track) return;
    try {
      track.stop();
    } catch (e) {}
    try {
      track.close();
    } catch (e) {}
  };
  stop(Media.screen);
  stop(Media.cam);
  stop(Media.mic);
  Media.screen = null;
  Media.cam = null;
  Media.mic = null;
  Media.remote = {};
  if (Media.client) {
    try {
      await Media.client.leave();
    } catch (e) {}
    try {
      Media.client.removeAllListeners();
    } catch (e) {}
    Media.client = null;
  }
  Media.videoEl = null;
}
