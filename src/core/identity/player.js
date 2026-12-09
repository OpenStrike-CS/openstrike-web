/* Who the server thinks you are.
 *
 * The landing owns identity: it generates the nick and stores it before
 * sending anyone here. These functions shape what is already stored,
 * and deliberately invent nothing. A visitor with no nick is sent back
 * rather than handed a second, different one, because two identities
 * for one person is how a ban history gets lost.
 *
 * Pure: values in, values out. Storage is an adapter's problem.
 */

// GoldSrc caps the player name at 31 characters, tag included.
export const NAME_MAX = 31;

/* The sites are NOT defined here.
 *
 * They used to be: four codes from one company's marketplace, hard
 * coded into the identity layer of a project that is now public. A
 * stranger standing up their own OpenStrike server has no Brasil and
 * no Argentina, and nothing about "which room am I in" is a property
 * of this code.
 *
 * So a deployment declares its own in its theme, and these functions
 * take the list as an argument. The default theme ships one site; a
 * four-room theme keeps the four it declares, because the people
 * playing on it have those codes stored in their browsers and a
 * deployment is not free to forget where someone was.
 */

/**
 * A site list is valid when every code is a short token and every
 * label is a non-empty string. Codes are compared uppercased, so a
 * theme may write them however it likes.
 *
 * @param {unknown} sites
 * @returns {Readonly<Record<string, string>>}
 */
export function normaliseSites(sites) {
  if (!sites || typeof sites !== "object") return Object.freeze({});
  const out = {};
  for (const [rawCode, rawLabel] of Object.entries(sites)) {
    const code = String(rawCode);
    // Letters, digits and dashes, so the code needs no escaping as a
    // form value or as text. Case is the theme author's: the code is
    // shown to players, and "OPENSTRIKE-1" is not what anyone wrote.
    if (!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,23}$/.test(code)) continue;
    const label = typeof rawLabel === "string" ? rawLabel.trim() : "";
    if (label === "" || label.length > 48) continue;
    // First spelling wins, so a theme listing a code twice in
    // different cases cannot end up with two rooms that are one room.
    if (Object.keys(out).some((k) => k.toLowerCase() === code.toLowerCase())) continue;
    out[code] = label;
  }
  return Object.freeze(out);
}

/**
 * The code as the theme spells it, for a value that may be stored in
 * any case. Returns "" when the deployment has no such room.
 *
 * @param {Readonly<Record<string, string>>} sites
 * @param {string|null} value
 * @returns {string}
 */
function canonical(sites, value) {
  const want = String(value || "").toLowerCase();
  if (want === "") return "";
  for (const code of Object.keys(sites)) {
    if (code.toLowerCase() === want) return code;
  }
  return "";
}

/** @param {string|null} raw @returns {string} */
export function cleanNick(raw) {
  return String(raw || "").trim().slice(0, 24);
}

/** @param {string|null} raw @returns {string} */
export function cleanTag(raw) {
  return String(raw || "").replace(/[^#0-9A-Z]/g, "");
}

/**
 * @param {string|null} stored
 * @param {string|null} fromQuery
 * @param {Record<string, string>} sites the deployment's site list
 * @returns {string} a known site code, or "" when neither is one
 */
export function cleanSite(stored, fromQuery, sites) {
  const known = normaliseSites(sites);
  return canonical(known, stored) || canonical(known, fromQuery);
}

/**
 * The order sites are offered in: the theme's own order, which is the
 * order its JSON lists them. Object key order is insertion order for
 * string keys, so the theme author decides and nothing here sorts.
 *
 * @param {unknown} sites
 * @returns {ReadonlyArray<string>}
 */
export function siteOrder(sites) {
  return Object.freeze(Object.keys(normaliseSites(sites)));
}

/**
 * The name the server sees.
 *
 * The tag is what tells two players apart who chose the same nick, so
 * it travels with the name. It goes behind a space: run together,
 * `moderno-jaguar#6HKC7F` reads as one long word on the scoreboard and
 * the eye cannot find where the nick ends.
 *
 * The nick is truncated, never the tag, because a truncated tag no
 * longer identifies anyone.
 *
 * @param {string} nick
 * @param {string} tag
 * @returns {string}
 */
export function playerName(nick, tag) {
  const sep = tag ? " " : "";
  const room = NAME_MAX - tag.length - sep.length;
  return cleanNick(nick).slice(0, Math.max(0, room)) + sep + tag;
}
