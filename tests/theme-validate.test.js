import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validateTheme, isSafeAssetPath, isSafeColour, isSafeLink
} from "../src/core/theme/validate.js";

const good = () => ({
  id: "default",
  name: "OpenStrike",
  defaultLocale: "es",
  strings: { es: { tagline: "hola" }, en: { tagline: "hi" } },
  colors: { "--accent": "#1a7fe8" },
  assets: { logoWide: "assets/logo-wide.png" },
  links: { github: "https://github.com/OpenStrike-CS" }
});

test("accepts a well formed theme", () => {
  const r = validateTheme(good());
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.dropped, []);
  assert.equal(r.theme.defaultLocale, "es");
});

test("the returned theme is frozen", () => {
  const { theme } = validateTheme(good());
  assert.throws(() => { theme.id = "other"; }, TypeError);
});

/* ---- colours: the CSS injection path ---------------------------- */

test("rejects a colour that would close the declaration", () => {
  const t = good();
  t.colors["--accent"] = "red;background:url(//evil.example/x)";
  const r = validateTheme(t);
  assert.equal(r.ok, true, "one bad colour must not sink the theme");
  assert.equal(r.theme.colors["--accent"], undefined);
  assert.ok(r.dropped.some((d) => d.startsWith("colors.--accent")));
});

test("rejects named colours, rgb() and var()", () => {
  for (const bad of ["red", "rgb(1,2,3)", "var(--x)", "#fff", "#1a7fe8ff", ""]) {
    assert.equal(isSafeColour(bad), false, `${bad} must be refused`);
  }
  assert.equal(isSafeColour("#1a7fe8"), true);
  assert.equal(isSafeColour("#ABCDEF"), true);
});

test("drops an unknown colour key", () => {
  const t = good();
  t.colors["--not-a-token"] = "#000000";
  const r = validateTheme(t);
  assert.ok(r.dropped.some((d) => d.includes("--not-a-token")));
  assert.equal(r.theme.colors["--not-a-token"], undefined);
});

/* ---- assets: the exfiltration path ------------------------------ */

test("rejects every way out of the theme directory", () => {
  const bad = [
    "https://evil.example/x.png",
    "//evil.example/x.png",
    "/etc/passwd",
    "../../secrets/key.png",
    "assets/../../x.png",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
    "assets\\x.png",
    ""
  ];
  for (const path of bad) {
    assert.equal(isSafeAssetPath(path), false, `${path} must be refused`);
  }
});

test("accepts a plain relative asset path", () => {
  assert.equal(isSafeAssetPath("assets/logo-wide.png"), true);
  assert.equal(isSafeAssetPath("a/b/c.png"), true);
});

test("a nested .. is caught, not just a leading one", () => {
  const t = good();
  t.assets.logoWide = "assets/../../../etc/passwd";
  const r = validateTheme(t);
  assert.equal(r.theme.assets.logoWide, undefined);
});

/* ---- links ------------------------------------------------------- */

test("rejects a link that is not https", () => {
  for (const bad of ["javascript:alert(1)", "http://x.example", "ftp://x", "/relative"]) {
    assert.equal(isSafeLink(bad), false, `${bad} must be refused`);
  }
  assert.equal(isSafeLink("https://github.com/OpenStrike-CS"), true);
});

/* ---- structure --------------------------------------------------- */

test("rejects a theme that is not an object", () => {
  for (const bad of [null, undefined, 42, "x", [], true]) {
    assert.equal(validateTheme(bad).ok, false);
  }
});

test("rejects a theme with no usable locale", () => {
  const t = good();
  t.strings = {};
  const r = validateTheme(t);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("locale")));
});

test("falls back when defaultLocale names a locale with no strings", () => {
  const t = good();
  t.defaultLocale = "pt";
  const r = validateTheme(t);
  assert.equal(r.ok, true);
  assert.ok(["es", "en"].includes(r.theme.defaultLocale));
  assert.ok(r.dropped.some((d) => d.includes("defaultLocale")));
});

test("drops a bad locale tag", () => {
  const t = good();
  t.strings["../etc"] = { tagline: "x" };
  const r = validateTheme(t);
  assert.equal(r.theme.strings["../etc"], undefined);
});

test("drops an unknown top-level key", () => {
  const t = good();
  t.script = "alert(1)";
  const r = validateTheme(t);
  assert.ok(r.dropped.some((d) => d.includes("script")));
  assert.equal(r.theme.script, undefined);
});

test("rejects an id that is not a safe directory name", () => {
  for (const bad of ["../x", "A", "a b", "x".repeat(33), ""]) {
    const t = good();
    t.id = bad;
    assert.equal(validateTheme(t).ok, false, `id ${JSON.stringify(bad)} must be refused`);
  }
});

/* ---- i18n -------------------------------------------------------- */

import { translator, negotiate } from "../src/core/i18n.js";

const TABLES = {
  es: { "nav.play": "Jugar", "only.es": "solo" },
  en: { "nav.play": "Play" }
};

test("a translator falls back to the fallback locale", () => {
  const t = translator(TABLES, "en", "es");
  assert.equal(t("nav.play"), "Play");
  assert.equal(t("only.es"), "solo", "missing in en, present in es");
});

test("a missing key renders as the key, not as blank", () => {
  // A visible `nav.nope` on the page is a bug report. A blank space is
  // a mystery nobody files.
  const t = translator(TABLES, "en", "es");
  assert.equal(t("nav.nope"), "nav.nope");
});

test("an unknown locale still resolves through the fallback", () => {
  const t = translator(TABLES, "pt", "es");
  assert.equal(t("nav.play"), "Jugar");
});

test("negotiate matches on language when the region differs", () => {
  assert.equal(negotiate(["es", "en"], { accepted: ["es-AR"], fallback: "en" }), "es");
  assert.equal(negotiate(["es", "en"], { accepted: ["pt-BR", "en-GB"], fallback: "es" }), "en");
});

test("an explicit request beats the browser's preferences", () => {
  assert.equal(
    negotiate(["es", "en"], { requested: "en", accepted: ["es"], fallback: "es" }),
    "en"
  );
});

test("negotiate falls back when nothing matches", () => {
  assert.equal(negotiate(["es", "en"], { accepted: ["ja"], fallback: "es" }), "es");
});

test("the brand name is not a translated string", () => {
  // A community is called the same thing in every language, so `name`
  // sits at the top of the theme and never inside a locale table.
  const r = validateTheme(good());
  assert.equal(r.theme.name, "OpenStrike");
  assert.equal(r.theme.strings.es.name, undefined);
});

test("a theme's sites are validated like everything else it sends", () => {
  const base = good();

  // The good case: the author's casing survives, and the order they
  // wrote is the order players are offered.
  const ok = validateTheme({ ...base, sites: { "OpenStrike-1": "Principal", "OpenStrike-2": "Segundo" } });
  assert.deepEqual(Object.keys(ok.theme.sites), ["OpenStrike-1", "OpenStrike-2"]);

  // A code that would need escaping where it is rendered is dropped,
  // and the theme still loads: one bad room is not a reason to take
  // the page down.
  const hostile = validateTheme({
    ...base,
    sites: {
      "<script>alert(1)</script>": "xss",
      "a\"onmouseover=\"x": "quote break",
      "../../etc/passwd": "traversal",
      "ROOM": "fine"
    }
  });
  assert.deepEqual(Object.keys(hostile.theme.sites), ["ROOM"]);
  assert.ok(hostile.ok);
  assert.equal(hostile.dropped.filter((d) => d.startsWith("sites.")).length, 3);

  // Two spellings of one code is one room, and the drop is reported
  // rather than silent.
  const dupes = validateTheme({ ...base, sites: { Main: "first", MAIN: "second" } });
  assert.deepEqual(Object.keys(dupes.theme.sites), ["Main"]);
  assert.ok(dupes.dropped.some((d) => d.includes("duplicate")));

  // A label is text, and an object pretending to be one is not text.
  const labels = validateTheme({
    ...base,
    sites: { A: { toString: () => "pwn" }, B: "", C: "x".repeat(49), D: "ok" }
  });
  assert.deepEqual(Object.keys(labels.theme.sites), ["D"]);

  // No sites at all is allowed: a theme may not care, and the page
  // then has nothing to offer rather than a room that does not exist.
  const none = validateTheme(base);
  assert.deepEqual(none.theme.sites, {});
  assert.ok(none.ok);
});
