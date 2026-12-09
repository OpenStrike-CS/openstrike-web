import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/* The overlay store is the only part of the overlay with logic, so it
 * is the only part with unit tests. The rest is DOM and is covered by
 * the Playwright suite.
 *
 * state.js is a browser script that hangs itself off `window`, not a
 * module. Rather than rewrite it to be testable, the test gives it a
 * window to attach to. */
const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "../public/play/overlay/state.js"), "utf8");
const fakeWindow = {};
new Function("window", src)(fakeWindow);

const { Store, STALE_MS } = fakeWindow.MeliOverlayState;

/** A store with a clock the test drives. */
function at(ms) {
  const clock = { ms };
  const store = new Store(() => clock.ms);
  return { store, clock };
}

test("an empty store reports nothing rather than zero", () => {
  const { store } = at(1000);
  assert.equal(store.model().map, null);
  assert.equal(store.model().score, null);
  // Empty is not stale. Stale means "we had data and it aged out",
  // and showing a staleness warning before the first message would
  // just be wrong.
  assert.equal(store.isStale(), false);
});

test("a normal message is stored with its source", () => {
  const { store } = at(1000);
  store.apply({ map: "de_dust2", players: 18, maxPlayers: 20 }, "a2s");
  assert.equal(store.model().map, "de_dust2");
  assert.equal(store.model().players, 18);
  assert.equal(store.model().source, "a2s");
});

test("garbage never becomes a plausible value", () => {
  const { store } = at(1000);
  store.apply({ map: 42, players: "many", maxPlayers: null }, "x");
  assert.equal(store.model().map, null, "a non-string map must not render");
  assert.equal(store.model().players, null, "a non-number count must not render");
});

test("a half score is not shown", () => {
  const { store } = at(1000);
  store.apply({ map: "de_nuke", score: { ct: 5 } }, "x");
  assert.equal(store.model().score, null, "5 to nothing is a lie");
  store.apply({ map: "de_nuke", score: { ct: 5, t: 3 } }, "x");
  assert.deepEqual(store.model().score, { ct: 5, t: 3 });
});

test("roster rows without a name are dropped and bots are marked", () => {
  const { store } = at(1000);
  store.apply({ roster: [
    { name: "pepe", ping: 40 },
    { name: "", ping: 10 },
    { ping: 10 },
    null,
    { name: "bot-01", ping: 0, bot: true }
  ] }, "x");
  assert.equal(store.model().roster.length, 2);
  assert.equal(store.model().roster[0].ping, 40);
  assert.equal(store.model().roster[1].bot, true);
});

test("a very long name is cut, not rejected", () => {
  const { store } = at(1000);
  store.apply({ roster: [{ name: "a".repeat(99) }] }, "x");
  assert.equal(store.model().roster[0].name.length, 32);
});

test("data goes stale after the threshold", () => {
  const { store, clock } = at(1000);
  store.apply({ map: "de_dust2" }, "x");
  assert.equal(store.isStale(), false);
  clock.ms = 1000 + STALE_MS + 1;
  assert.equal(store.isStale(), true);
});

test("identity survives a state message", () => {
  const { store } = at(1000);
  store.setSelf("pepe", "#AB12CD");
  store.apply({ map: "de_train" }, "x");
  assert.deepEqual(store.model().self, { name: "pepe", tag: "#AB12CD" });
});

test("listeners fire once per valid message and never for garbage", () => {
  const { store } = at(1000);
  let seen = 0;
  store.onChange(() => { seen++; });
  store.apply({ map: "de_aztec" }, "x");
  store.apply(null, "x");
  assert.equal(seen, 1);
});
