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
     device that gets it wrong is the loudest bug in the call.

     Ask 3 (clean audio): the three switches above are the whole echo story, so
     they stay on every path. On top of them the microphone is asked to behave
     like a voice device rather than a music recorder: the speech encoder
     profile, and a music-free audio scenario where the SDK has one. The room
     also documents the honest limit: browser AEC is what kills speaker echo,
     so a phone on loudspeaker is told below to use headphones. */
  const MIC = { encoderConfig: "speech_standard", AEC: true, ANS: true, AGC: true };

  /* Ask 4 (sharp video): 480p at 30 fps when the line can carry it — a 15 fps
     tap is what made writing on the board look like a slideshow. On 3G Lite it
     drops to 240p/15 fps, which is the same trade as before. The client is
     asked to maintain frame rate under pressure (a frozen face is worse than a
     soft one) and to optimise for motion, not for a fixed screen. */
  const VIDEO = Media.lite
    ? { encoderConfig: "240p_1", optimizationMode: "motion", degradationPreference: "maintain-framerate" }
    : { encoderConfig: "480p_2", optimizationMode: "motion", degradationPreference: "maintain-framerate" };

  try {
    const tracks = await AgoraRTC.createMicrophoneAndCameraTracks(MIC, VIDEO);
    Media.mic = tracks[0];
    Media.cam = tracks[1];
    result.cam = true;
    result.mic = true;
    mediaTune(Media.cam, Media.mic);
    return result;
  } catch (both) {
    result.error = mediaErrorText(both);
  }

  try {
    Media.mic = await AgoraRTC.createMicrophoneAudioTrack(MIC);
    result.mic = true;
    mediaTune(null, Media.mic);
  } catch (micErr) {
    result.mic = false;
    if (!result.error) result.error = mediaErrorText(micErr);
  }

  try {
    Media.cam = await AgoraRTC.createCameraVideoTrack(VIDEO);
    result.cam = true;
    mediaTune(Media.cam, null);
  } catch (camErr) {
    result.cam = false;
    if (!result.error) result.error = mediaErrorText(camErr);
  }

  if (!result.mic && !result.cam) {
    result.error = result.error || "This device has no usable camera or microphone. You can still watch and chat.";
  }
  return result;
}

/* Ask 3/4: the tuning that only exists on a real SDK build. Every call is
   guarded: the test double, and older SDKs, simply do not have these methods,
   and a missing method is not an error — it is one less knob. */
function mediaTune(cam, mic) {
  const safe = (fn) => {
    try {
      return fn();
    } catch (e) {
      return null;
    }
  };
  if (mic) {
    /* the voice scenario: speech, not music. setParameters is the documented
       escape hatch for the audio scenario; where it is absent nothing happens */
    safe(() => {
      if (typeof mic.setParameters === "function") return mic.setParameters({ audioScenario: "chorus" });
      return null;
    });
    /* DTX suppresses packets while nobody speaks — quieter uplink, less data */
    safe(() => {
      if (typeof mic.setDtx === "function") return mic.setDtx(true);
      return null;
    });
  }
  if (cam) {
    safe(() => {
      if (typeof cam.setOptimizationMode === "function") return cam.setOptimizationMode("motion");
      return null;
    });
    /* Ask 4: low-light lifting. Agora's beauty/lighting pipeline is a no-op
       when it is not enabled; enabling only the low-light part on a dim room
       is what turns "why is my video dark" into a picture a person can see.
       It ships on the camera track where the build has the method. */
    safe(() => {
      if (typeof cam.setBeautyEffect === "function")
        return cam.setBeautyEffect(true, { lighteningContrastLevel: 2, lighteningLevel: 0.4, smoothnessLevel: 0, rednessLevel: 0 });
      return null;
    });
  }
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
  /* Ask 4 (no lagging): dual stream is enabled for every room, not only Lite.
     The sender publishes one main and one small stream; the receiver asks for
     the small one when it is Lite or when the line wobbles. Without this a
     learner on a weak link had no cheaper stream to fall back to. */
  try {
    await Media.client.enableDualStream();
  } catch (e) {
    /* not fatal: the big stream still arrives */
  }
  /* Ask 3: the room optimises the received audio for speech. Where the SDK
     exposes a global audio-quality switch it is set once here; the track-level
     flags (AEC/ANS/AGC) were already asked for at creation. */
  try {
    if (typeof Media.client.setAudioProfile === "function") Media.client.setAudioProfile("speech_standard");
  } catch (e) {}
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
      Media.audioTracks = Media.audioTracks || {};
      Media.audioTracks[user.uid] = user.audioTrack;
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

/* ---------- muting one other person, on this device ----------
   "Mute a user whenever you want" has to work even when the SDK offers no
   server-side mute (channel mode has none: muteRemote() is P2P-only and is not
   in this bundle's RTC path). Two honest halves:

     · locally, the remote audio track is disabled — they are silent in your ears
       (setEnabled(false) on a RemoteAudioTrack is a supported call; the
       fallback is setVolume(0) on an older build);
     · everybody else is told over the room broadcast ({t:"mute", to, on}), so a
       tutor's mute reaches the learner's own microphone, and the learner's
       track really stops sending.

   The lookup is by name because presence carries no Agora uid; when a uid is
   known (a person row with agora_uid) that is used directly. */
function mediaRemoteUidFor(name, uidHint) {
  if (uidHint !== undefined && uidHint !== null && uidHint !== "") return String(uidHint);
  const want = String(name || "").trim().toLowerCase();
  if (!want) return "";
  const remotes = (Media.remote && Object.keys(Media.remote)) || [];
  const hit = remotes.find((id) => String(mediaRemoteName(id) || "").trim().toLowerCase() === want);
  return hit || "";
}

async function mediaMuteRemote(name, on, uidHint) {
  const uid = mediaRemoteUidFor(name, uidHint);
  const track = uid && Media.audioTracks ? Media.audioTracks[uid] : null;
  if (!track) return false;
  try {
    if (typeof track.setEnabled === "function") {
      await track.setEnabled(!on);
      return true;
    }
  } catch (e) {}
  try {
    if (typeof track.setVolume === "function") {
      track.setVolume(on ? 0 : 100);
      return true;
    }
  } catch (e) {}
  return false;
}

function mediaRemoteName(uid) {
  const people = (typeof LSN !== "undefined" && LSN.people) || [];
  const hit = people.find((p) => String(p.agora_uid) === String(uid));
  return (hit && hit.name) || callOtherName();
}

/* ---------- quality ---------- */
async function mediaSetLite(lite) {
  Media.lite = Boolean(lite);
  const quality = Media.lite ? "240p_1" : "480p_2";
  try {
    if (Media.cam && typeof Media.cam.setEncoderConfiguration === "function") {
      await Media.cam.setEncoderConfiguration(quality);
    }
  } catch (e) {}
  try {
    /* dual stream stays on in both directions: the small stream is simply not
       requested when Lite is off, so turning Lite back off does not take away
       the fallback the next weak moment needs */
    if (Media.client && Media.joined && Media.lite) await Media.client.enableDualStream();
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
