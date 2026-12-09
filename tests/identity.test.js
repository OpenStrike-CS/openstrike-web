import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanNick, cleanTag, cleanSite, playerName, NAME_MAX,
  normaliseSites, siteOrder
} from "../src/core/identity/player.js";

/* The four sites a four-room deployment has. They live in that theme's
   theme.json now, not in the code: a stranger's OpenStrike server has
   no Brasil and no Argentina. The tests keep a copy so they can check
   that a four-room deployment still behaves. */
const SITES = { MLB: "Brasil", MLA: "Argentina", MLC: "Chile", MCO: "Colombia" };

test("a nick is trimmed and capped at 24", () => {
  assert.equal(cleanNick("  jaguar  "), "jaguar");
  assert.equal(cleanNick("x".repeat(40)).length, 24);
  assert.equal(cleanNick(null), "");
});

test("a tag keeps only # and uppercase alphanumerics", () => {
  assert.equal(cleanTag("#6HKC7F"), "#6HKC7F");
  assert.equal(cleanTag("#6h k<script>"), "#6");
  assert.equal(cleanTag(null), "");
});

test("a site must be one we know", () => {
  assert.equal(cleanSite("mla", null, SITES), "MLA");
  assert.equal(cleanSite(null, "mco", SITES), "MCO");
  assert.equal(cleanSite("XX", "YY", SITES), "");
  assert.equal(cleanSite(null, null, SITES), "");
  for (const code of Object.keys(SITES)) {
    assert.equal(cleanSite(code, null, SITES), code);
  }
});

test("the stored site wins over the query string", () => {
  assert.equal(cleanSite("MLA", "MLB", SITES), "MLA");
});

test("the player name never exceeds the GoldSrc cap", () => {
  const name = playerName("x".repeat(30), "#ABCDEF");
  assert.ok(name.length <= NAME_MAX, `${name.length} > ${NAME_MAX}`);
});

test("the nick is truncated, never the tag", () => {
  // A truncated tag identifies nobody, which is the whole point of it.
  const tag = "#ABCDEF";
  const name = playerName("x".repeat(40), tag);
  assert.ok(name.endsWith(tag), `${name} must still end with ${tag}`);
});

test("a tag is separated by a space so the eye can find the nick", () => {
  assert.equal(playerName("jaguar", "#6HKC7F"), "jaguar #6HKC7F");
});

test("no tag means no trailing space", () => {
  assert.equal(playerName("jaguar", ""), "jaguar");
});

test("a site list is a deployment's own, and arrives untrusted", () => {
  // The default deployment has one room. Nothing in the identity layer
  // knows about MLB or MLA any more, and that is the point: those are
  // one company's marketplace codes.
  const one = normaliseSites({ "OpenStrike-1": "Servidor principal" });
  assert.deepEqual(siteOrder(one), ["OpenStrike-1"]);
  // Stored in any case, returned as the theme spells it.
  assert.equal(cleanSite("openstrike-1", null, one), "OpenStrike-1");
  assert.equal(cleanSite("OPENSTRIKE-1", null, one), "OpenStrike-1");
  assert.equal(cleanSite("OpenStrike-1", null, one), "OpenStrike-1");

  // The theme's order is the offered order; nothing sorts it.
  const four = normaliseSites({ MLB: "Brasil", MLA: "Argentina", MLC: "Chile", MCO: "Colombia" });
  assert.deepEqual(siteOrder(four), ["MLB", "MLA", "MLC", "MCO"]);

  // A code that would need escaping where it is rendered is dropped,
  // not sanitised: a half-cleaned code is still a code nobody meant.
  const hostile = normaliseSites({
    "<img src=x onerror=alert(1)>": "pwn",
    "OK-1": "fine",
    "A B": "space",
    "": "empty",
    "TOOLONGTOOLONGTOOLONGTOOLONG": "24 chars max",
    GOOD: 42,
    ALSO: "   ",
    FINE: "  trimmed  "
  });
  assert.deepEqual(Object.keys(hostile), ["OK-1", "FINE"]);
  // One room, not two: a theme cannot split players by casing.
  assert.deepEqual(siteOrder({ Main: "a", MAIN: "b", main: "c" }), ["Main"]);
  assert.equal(hostile.FINE, "trimmed");

  // Nothing at all is empty, not a throw: the page then offers no
  // room and sends the player home.
  assert.deepEqual(normaliseSites(undefined), {});
  assert.deepEqual(normaliseSites(null), {});
  assert.deepEqual(normaliseSites("MLB"), {});
  assert.deepEqual(siteOrder(undefined), []);
  assert.equal(cleanSite("MLB", null, undefined), "");

  // And the result is frozen, so a caller cannot add a room at runtime.
  assert.throws(() => { normaliseSites(one).SNEAK = "x"; }, TypeError);
});
