/* Voice anonymizer settings — the pure part.
 *
 * The anonymizer distorts the player's mic before it reaches the
 * engine, so what the server and other players hear is never the real
 * voice. This module holds only the decisions a unit test can check:
 * what a stored setting normalises to, and how a preset + intensity map
 * to the numbers the Web Audio graph needs. No DOM, no audio, no I/O.
 */

/** The presets offered in the UI. `robot` uses ring modulation; the
 *  other two are pitch shifts. */
export const PRESETS = Object.freeze(["grave", "agudo", "robot"]);

const DEFAULT = Object.freeze({ on: false, preset: "grave", intensity: 3 });

/** Normalise anything (a parsed JSON blob, a partial object, junk) into
 *  a valid settings object. Never throws. */
export function normalizeVoice(raw) {
  const o = raw && typeof raw === "object" ? raw : {};
  const preset = PRESETS.includes(o.preset) ? o.preset : DEFAULT.preset;
  let intensity = Math.round(Number(o.intensity));
  if (!Number.isFinite(intensity)) intensity = DEFAULT.intensity;
  intensity = Math.min(5, Math.max(1, intensity));
  return { on: o.on === true, preset, intensity };
}

/** Semitones to shift for a preset at an intensity. Grave is down,
 *  agudo is up, robot does not pitch-shift (returns 0). Intensity 1..5
 *  maps to a 2..6 semitone magnitude — enough to anonymise CS voice,
 *  which downsamples to ~11-22 kHz, without chasing quality. */
export function semitonesFor(preset, intensity) {
  const i = Math.min(5, Math.max(1, Math.round(Number(intensity)) || 3));
  const magnitude = 1 + i;
  if (preset === "agudo") return magnitude;
  if (preset === "grave") return -magnitude;
  return 0;
}

/** The playback-rate ratio for a semitone shift. 1 = no change. */
export function pitchRatio(semitones) {
  return Math.pow(2, Number(semitones) / 12);
}

/** Carrier frequency (Hz) for the robot ring-modulator, or 0 when the
 *  preset is not robot. */
export function ringModHz(preset, intensity) {
  if (preset !== "robot") return 0;
  const i = Math.min(5, Math.max(1, Math.round(Number(intensity)) || 3));
  return 40 + i * 30; // 70..190 Hz
}

/** Parse a stored JSON string into settings, falling back to defaults. */
export function parseVoice(str) {
  try {
    return normalizeVoice(JSON.parse(str));
  } catch {
    return normalizeVoice(null);
  }
}

/** Serialise settings to the string stored in localStorage. */
export function serializeVoice(value) {
  return JSON.stringify(normalizeVoice(value));
}
