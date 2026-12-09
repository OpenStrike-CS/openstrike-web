/* Voice anonymizer — the adapter (Web Audio + getUserMedia).
 *
 * The WASM engine captures the mic through the browser's getUserMedia.
 * We wrap it: when the engine asks for an audio stream we fetch the real
 * mic, route it through an AudioWorklet (pitch shift or ring-mod), and
 * hand the engine the processed stream instead. The real voice never
 * leaves the machine un-distorted.
 *
 * Rules that keep voice working no matter what:
 *   - off  -> return the real stream untouched (no graph, no latency).
 *   - a video-only or non-audio getUserMedia -> untouched.
 *   - worklet or AudioContext fails -> return the real stream and warn
 *     once. Never throw out of the wrapper.
 */
import { semitonesFor, pitchRatio, ringModHz } from "../../core/voice/settings.js";

const WORKLET_URL = "/play/voice-worklet.js";

let installed = false;
let readSettings = () => ({ on: false, preset: "grave", intensity: 3 });
let warned = false;

// The live graph, so UI changes while the mic is open take effect at
// once rather than on the next capture.
let node = null;

function warnOnce(e) {
  if (warned) return;
  warned = true;
  console.warn("[voice] anonymizer unavailable, passing voice through", e);
}

/** Numbers the worklet needs for the current settings. */
function graphParams(s) {
  const semis = semitonesFor(s.preset, s.intensity);
  return { ratio: pitchRatio(semis), ringHz: ringModHz(s.preset, s.intensity) };
}

/** Push settings to a live worklet node (no-op if none). */
export function applyVoiceSettings(s) {
  if (node) {
    try { node.port.postMessage(graphParams(s)); } catch { /* detached */ }
  }
}

async function process(stream) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !stream.getAudioTracks || stream.getAudioTracks().length === 0) {
    return stream;
  }
  const ctx = new AC();
  await ctx.audioWorklet.addModule(WORKLET_URL);
  const src = ctx.createMediaStreamSource(stream);
  const dest = ctx.createMediaStreamDestination();
  node = new AudioWorkletNode(ctx, "voice-anon");
  applyVoiceSettings(readSettings());
  src.connect(node).connect(dest);

  // Keep the engine's video tracks (there are none for CS, but be safe)
  // and swap in the processed audio track.
  const out = new MediaStream();
  dest.stream.getAudioTracks().forEach((t) => out.addTrack(t));
  stream.getVideoTracks().forEach((t) => out.addTrack(t));
  return out;
}

async function wrap(getStream, constraints) {
  const real = await getStream();
  const wantsAudio = constraints && constraints.audio;
  if (!wantsAudio) return real;
  const s = readSettings();
  if (!s || !s.on) return real;
  try {
    return await process(real);
  } catch (e) {
    warnOnce(e);
    return real;
  }
}

/** Install the wrapper once, before the engine's first mic call.
 *  `settingsFn` returns the current, normalised voice settings. */
export function installVoiceAnonymizer(settingsFn) {
  if (installed) return;
  installed = true;
  if (typeof settingsFn === "function") readSettings = settingsFn;

  const md = navigator.mediaDevices;
  if (md && typeof md.getUserMedia === "function") {
    const orig = md.getUserMedia.bind(md);
    md.getUserMedia = (constraints) =>
      wrap(() => orig(constraints), constraints);
  }

  // Legacy navigator.getUserMedia (callback style), still referenced by
  // the compiled engine. Bridge it to the promise path.
  const legacy = navigator.getUserMedia || navigator.webkitGetUserMedia ||
                 navigator.mozGetUserMedia;
  if (legacy) {
    const origLegacy = legacy.bind(navigator);
    const patched = (constraints, success, failure) => {
      wrap(() => new Promise((res, rej) => origLegacy(constraints, res, rej)),
           constraints).then(success, failure);
    };
    navigator.getUserMedia = patched;
    if (navigator.webkitGetUserMedia) navigator.webkitGetUserMedia = patched;
    if (navigator.mozGetUserMedia) navigator.mozGetUserMedia = patched;
  }

  // Bridge for the overlay (a classic script, not a module).
  window.OpenStrikeVoice = {
    apply: (s) => { try { applyVoiceSettings(s); } catch { /* ignore */ } }
  };
}
