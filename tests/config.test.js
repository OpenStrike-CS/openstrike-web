import { test } from "node:test";
import assert from "node:assert/strict";
import { cfgEscape } from "../src/core/config/escape.js";
import { videoCfg } from "../src/core/config/video.js";
import { userConfigCfg } from "../src/core/config/userconfig.js";
import { autoBuyTxt } from "../src/core/config/autobuy.js";
import { engineArgs } from "../src/core/config/engine-args.js";
import { viewportSize, hudScale } from "../src/core/viewport.js";

/* ---- the console injection path --------------------------------- */

test("cfgEscape removes every console terminator", () => {
  assert.equal(cfgEscape('a"b'), "ab");
  assert.equal(cfgEscape("a;quit"), "aquit");
  assert.equal(cfgEscape("a\nb"), "ab");
  assert.equal(cfgEscape("a\r\nb"), "ab");
});

test("a hostile nick cannot smuggle a command into the cfg", () => {
  const cfg = userConfigCfg({ name: 'x"; quit; name "y' });
  const nameLine = cfg.split("\n").find((l) => l.startsWith("name "));
  assert.equal(nameLine, 'name "x quit name y"');
  assert.ok(!cfg.includes("; quit"));
});

test("a hostile identity token cannot either", () => {
  const cfg = userConfigCfg({ name: "ok", identityToken: 'a"; rcon_password x' });
  assert.ok(!cfg.includes('"; rcon'));
});

/* ---- the ban-history contract ------------------------------------ */

test("the setinfo key stays openstrike_id by default", () => {
  // Changing this key makes every existing ban stop matching. It is a
  // migration, not a rename. See the note in userconfig.js.
  const cfg = userConfigCfg({ name: "ok", identityToken: "abc" });
  assert.ok(cfg.includes('setinfo "openstrike_id" "abc"'));
});

test("no setinfo line at all when there is no token", () => {
  const cfg = userConfigCfg({ name: "ok" });
  assert.ok(!cfg.includes("setinfo"));
});

/* ---- generated files are well formed ----------------------------- */

test("video.cfg carries the size it was given", () => {
  const cfg = videoCfg({ w: 1280, h: 720 });
  assert.ok(cfg.includes('width "1280"'));
  assert.ok(cfg.includes('height "720"'));
});

test("userconfig binds every weapon slot", () => {
  const cfg = userConfigCfg({ name: "ok" });
  for (let n = 1; n <= 9; n++) assert.ok(cfg.includes(`bind "${n}" "slot${n};`));
  assert.ok(cfg.includes('bind "0" "slot10;'));
});

test("autobuy lists primaries before armour", () => {
  const lines = autoBuyTxt().split("\n").filter((l) => !l.startsWith("//"));
  assert.ok(lines.indexOf("m4a1") < lines.indexOf("vesthelm"));
});

/* ---- geometry ----------------------------------------------------- */

test("the viewport is always even on both axes", () => {
  for (const [w, h] of [[1189, 667], [801, 601], [640, 360], [3000, 2000]]) {
    const s = viewportSize(w, h);
    assert.equal(s.w % 2, 0, `width ${s.w}`);
    assert.equal(s.h % 2, 0, `height ${s.h}`);
  }
});

test("the viewport has a floor and a ceiling", () => {
  assert.deepEqual(viewportSize(10, 10), { w: 640, h: 360 });
  assert.equal(viewportSize(4000, 2000).w, 1920);
});

test("a wide window keeps its aspect when clamped", () => {
  const s = viewportSize(3840, 2160);
  assert.equal(s.w, 1920);
  assert.ok(Math.abs(s.h - 1080) <= 2, `got ${s.h}`);
});

test("hud scale falls back to the default on nonsense", () => {
  const sane = hudScale(1440, "130");
  for (const bad of [null, "", "abc", "0", "500", "-20"]) {
    assert.equal(hudScale(1440, bad), sane, `${bad} should use the default`);
  }
});

test("hud scale stays inside the engine's usable range", () => {
  for (const w of [320, 1440, 8000]) {
    for (const p of [80, 130, 200]) {
      const v = hudScale(w, p);
      assert.ok(v >= 640 && v <= 2000, `${v} out of range`);
    }
  }
});

/* ---- engine argv --------------------------------------------------- */

test("argv carries the name and the server", () => {
  const argv = engineArgs({
    size: { w: 1280, h: 720 }, hudScale: 1108,
    name: "jaguar #ABC", serverAddr: "10.0.0.1:27015"
  });
  assert.ok(argv.includes("jaguar #ABC"));
  assert.equal(argv[argv.indexOf("+connect") + 1], "10.0.0.1:27015");
});

test("argv does not enable the builtin studio renderer", () => {
  // It lights the viewmodel but makes the weapon jump hands every
  // frame. Measured and reverted; see the note in engine-args.js.
  const argv = engineArgs({
    size: { w: 1280, h: 720 }, hudScale: 1108, name: "x", serverAddr: "a:1"
  });
  assert.ok(!argv.includes("+r_studio_builtin_renderer"));
});

test("C is the microphone, and every key in the help panel is really bound", () => {
  const cfg = userConfigCfg({ name: "x#AAAAAA" });

  // The bug: C was radio3 and +voicerecord sat on K, so holding C to
  // talk did nothing and nobody could tell why. Pinned because it is
  // invisible from the code: both lines looked fine on their own.
  assert.match(cfg, /bind "c" "\+voicerecord"/);
  assert.doesNotMatch(cfg, /bind "c" "radio3"/);
  assert.doesNotMatch(cfg, /bind "k" "\+voicerecord"/);

  // Radio keeps three keys, and the third is not the one the mic took.
  for (const [key, cmd] of [["z", "radio1"], ["x", "radio2"], ["h", "radio3"]]) {
    assert.match(cfg, new RegExp(`bind "${key}" "${cmd}"`));
  }

  // A menu with ten entries needs a key for the tenth.
  assert.match(cfg, /bind "0" "slot10; menuselect 10"/);

  // One key, one command. A second bind silently wins and the first
  // stops working, which is exactly how the mic was lost.
  const bound = [...cfg.matchAll(/^bind "([^"]+)"/gm)].map((m) => m[1]);
  const seen = new Set();
  const twice = bound.filter((k) => (seen.has(k) ? true : (seen.add(k), false)));
  assert.deepEqual(twice, [], `bound more than once: ${twice.join(", ")}`);
});
