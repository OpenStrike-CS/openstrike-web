/* Deterministic identity generation, ported verbatim from the landing's
 * public/app.js so /play/ can stand on its own.
 *
 * The landing owns identity and stores nick + tag before sending anyone
 * to /play/. A visitor who comes straight to /play/ (a shared link, an
 * incognito window) used to hit a dead-end "Elegí un site" screen. Instead
 * we generate the same identity here: nick and tag are a pure function of a
 * 128-bit token and words.txt, so a nick made here matches the one the
 * landing would make from the same stored token, and matches the AMXX
 * plugin server-side. Do not change a constant here alone.
 *
 * Pure only: no fetch, no storage, nothing from the DOM. The I/O that
 * feeds these functions lives in adapters/identity.js.
 */

const FNV_OFFSET = 18652613; // 0x811C9DC5 & 0x7FFFFFFF
const FNV_PRIME = 16777619;
const WORDS_PER_SECTION = 50;
const TAG_PREFIX = "openstrike-tag:";
const TAG_CHARS = 6;
const BASE36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** 128 bits from the platform CSPRNG, hex encoded. */
export function newId() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/* FNV-1a 32-bit truncated to 31 bits after every multiply, over the
   lowercase token bytes. Math.imul gives the exact low 32 bits. */
function fnv1a(token) {
  const lower = String(token).toLowerCase();
  let h = FNV_OFFSET;
  for (let i = 0; i < lower.length; i++) {
    h = (Math.imul(h ^ lower.charCodeAt(i), FNV_PRIME) & 0x7FFFFFFF);
  }
  return h;
}

/* 31 bits rendered as six base36 characters, over a domain-separated
   string so the tag exposes no bit of the token (a ban signal). */
export function tagFromToken(token) {
  let h = fnv1a(TAG_PREFIX + String(token).toLowerCase());
  let out = "";
  for (let i = 0; i < TAG_CHARS; i++) {
    out = BASE36.charAt(h % 36) + out;
    h = Math.floor(h / 36);
  }
  return "#" + out;
}

/* words.txt: "# adjectives" then 50 words, "# animals" then 50 more.
   Comments and blank lines are skipped, order is the contract. */
export function parseWords(body) {
  const adjectives = [];
  const animals = [];
  let into = null;
  String(body).split("\n").forEach((raw) => {
    const line = raw.replace(/^[ \t\r]+|[ \t\r]+$/g, "");
    if (/^#[ \t]*adjectives/.test(line)) { into = adjectives; return; }
    if (/^#[ \t]*animals/.test(line)) { into = animals; return; }
    if (line === "" || line.charAt(0) === "#") { return; }
    if (into) { into.push(line); }
  });
  if (adjectives.length < WORDS_PER_SECTION || animals.length < WORDS_PER_SECTION) {
    return null;
  }
  return { adjectives, animals };
}

export function nickFromToken(token, words) {
  const h = fnv1a(token);
  return words.adjectives[h % words.adjectives.length] + "-" +
    words.animals[Math.floor(h / 8) % words.animals.length];
}
