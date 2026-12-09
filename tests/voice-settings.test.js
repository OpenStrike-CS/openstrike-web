import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PRESETS, normalizeVoice, semitonesFor, pitchRatio, ringModHz,
  parseVoice, serializeVoice
} from "../src/core/voice/settings.js";

test("normalizeVoice: defaults off/grave/3 for junk", () => {
  assert.deepEqual(normalizeVoice(null), { on: false, preset: "grave", intensity: 3 });
  assert.deepEqual(normalizeVoice("nope"), { on: false, preset: "grave", intensity: 3 });
  assert.deepEqual(normalizeVoice({}), { on: false, preset: "grave", intensity: 3 });
});

test("normalizeVoice: clamps intensity to 1..5 and rounds", () => {
  assert.equal(normalizeVoice({ intensity: 99 }).intensity, 5);
  assert.equal(normalizeVoice({ intensity: 0 }).intensity, 1);
  assert.equal(normalizeVoice({ intensity: 3.7 }).intensity, 4);
});

test("normalizeVoice: unknown preset falls back, on only when true", () => {
  assert.equal(normalizeVoice({ preset: "banana" }).preset, "grave");
  assert.equal(normalizeVoice({ on: "yes" }).on, false);
  assert.equal(normalizeVoice({ on: true, preset: "robot" }).on, true);
  for (const p of PRESETS) assert.equal(normalizeVoice({ preset: p }).preset, p);
});

test("semitonesFor: grave down, agudo up, robot zero; magnitude 2..6", () => {
  assert.equal(semitonesFor("grave", 1), -2);
  assert.equal(semitonesFor("grave", 5), -6);
  assert.equal(semitonesFor("agudo", 1), 2);
  assert.equal(semitonesFor("agudo", 5), 6);
  assert.equal(semitonesFor("robot", 3), 0);
});

test("pitchRatio: 0 semitones = 1, octave = 2", () => {
  assert.equal(pitchRatio(0), 1);
  assert.ok(Math.abs(pitchRatio(12) - 2) < 1e-9);
  assert.ok(pitchRatio(-6) < 1);
});

test("ringModHz: only for robot, 70..190", () => {
  assert.equal(ringModHz("grave", 5), 0);
  assert.equal(ringModHz("robot", 1), 70);
  assert.equal(ringModHz("robot", 5), 190);
});

test("parse/serialize round-trips through normalisation", () => {
  const s = serializeVoice({ on: true, preset: "agudo", intensity: 4 });
  assert.deepEqual(parseVoice(s), { on: true, preset: "agudo", intensity: 4 });
  assert.deepEqual(parseVoice("{bad json"), { on: false, preset: "grave", intensity: 3 });
});
