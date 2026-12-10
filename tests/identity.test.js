import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanNick, cleanTag, cleanSite, playerName, NAME_MAX,
  normaliseSites, siteOrder
} from "../src/core/identity/player.js";
import {
  newId, tagFromToken, parseWords, nickFromToken
} from "../src/core/identity/generate.js";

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

/* The generator's pure half. Every case below is a function of its
   arguments, so none of them needs a mock: the network and storage read
   that feeds these lives in adapters/identity.js and is not tested here. */

const ADJECTIVES = Array.from({ length: 50 }, (_, i) => `adj${i}`);
const ANIMALS = Array.from({ length: 50 }, (_, i) => `animal${i}`);

function wordlistBody(adjectives = ADJECTIVES, animals = ANIMALS) {
  return [
    "# openstrike wordlist: nick components.",
    "#",
    "# adjectives",
    ...adjectives,
    "#",
    "# animals",
    ...animals
  ].join("\n");
}

// The same FNV-1a the generator uses, over the bare token. The test needs
// it to prove the tag is not this hash: domain separation is the whole
// reason a tag can be shown where the token cannot.
function fnv1aDirect(token) {
  const lower = String(token).toLowerCase();
  let h = 18652613;
  for (let i = 0; i < lower.length; i++) {
    h = (Math.imul(h ^ lower.charCodeAt(i), 16777619) & 0x7FFFFFFF);
  }
  return h;
}

function base36(value, chars) {
  const digits = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let h = value;
  let out = "";
  for (let i = 0; i < chars; i++) {
    out = digits.charAt(h % 36) + out;
    h = Math.floor(h / 36);
  }
  return out;
}

test("a wordlist is fifty adjectives then fifty animals", () => {
  // Real files are indented, padded with blanks and carry comments between
  // sections. None of that is a word, and the order is the contract.
  const body = [
    "# openstrike wordlist: nick components.",
    "#",
    "# adjectives",
    ...ADJECTIVES.flatMap((w, i) => (i % 10 === 0 ? ["", `  ${w}\t`] : [w])),
    "#",
    "# a comment between sections is not a word",
    "# animals",
    ...ANIMALS.flatMap((w, i) => (i % 7 === 0 ? ["", w] : [w])),
    ""
  ].join("\n");

  assert.deepEqual(parseWords(body), { adjectives: ADJECTIVES, animals: ANIMALS });
});

test("a section with fewer than fifty words rejects the wordlist", () => {
  // Half a wordlist would make a nick the landing cannot reproduce, so it
  // is no wordlist at all: the caller keeps the typed nick instead.
  assert.equal(parseWords(wordlistBody(ADJECTIVES.slice(1))), null);
  assert.equal(parseWords(wordlistBody(ADJECTIVES, ANIMALS.slice(0, 49))), null);
  assert.equal(parseWords(""), null);
  assert.equal(parseWords("# adjectives\n# animals"), null);
});

test("a nick is deterministic and shaped adjective-animal", () => {
  const words = parseWords(wordlistBody());
  const token = "0123456789abcdef0123456789abcdef";
  const nick = nickFromToken(token, words);

  // Same token, same nick: this is what lets the landing, /play/ and the
  // AMXX plugin agree without talking to each other.
  assert.equal(nickFromToken(token, words), nick);

  const parts = nick.split("-");
  assert.equal(parts.length, 2, nick);
  assert.ok(words.adjectives.includes(parts[0]), parts[0]);
  assert.ok(words.animals.includes(parts[1]), parts[1]);
});

test("a tag is six base36 characters behind a hash", () => {
  const token = "0123456789abcdef0123456789abcdef";
  const tag = tagFromToken(token);

  assert.match(tag, /^#[0-9A-Z]{6}$/);
  assert.equal(tagFromToken(token), tag);

  // The prefix is not decoration: hashing the bare token would render the
  // token's own bits into the tag, which is a ban signal.
  assert.notEqual(tag, "#" + base36(fnv1aDirect(token), 6));

  // Case does not matter, because the hash lowercases first.
  assert.equal(tagFromToken(token.toUpperCase()), tag);
});

test("an id is 128 bits of lowercase hex", () => {
  const id = newId();
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.equal(id.length, 32);
  // Two ids do not collide: the source is the platform CSPRNG, not a counter.
  assert.notEqual(newId(), id);
});
