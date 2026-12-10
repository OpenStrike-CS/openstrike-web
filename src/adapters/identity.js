/* Identity I/O: the wordlist over HTTP, the result into storage.
 *
 * The decisions live in core (identity/generate.js): what a token means,
 * which word becomes a nick, what a tag looks like. This file only moves
 * bytes, so core stays pure and the gate that enforces it stays green.
 */

import { get, set, KEYS } from "./storage.js";
import { newId, tagFromToken, parseWords, nickFromToken }
  from "../core/identity/generate.js";

/**
 * Fetch and parse the wordlist.
 *
 * Cached hard: it never changes within a build, so a repeat visit pays
 * nothing. Returns null on any failure, which leaves the gate on its
 * "Elegí un site" fallback rather than blocking the page.
 *
 * @param {string} [wordsUrl]
 * @returns {Promise<{adjectives: string[], animals: string[]}|null>}
 */
export async function fetchWords(wordsUrl = "/words.txt") {
  try {
    const r = await fetch(wordsUrl, { cache: "force-cache" });
    if (!r.ok) return null;
    return parseWords(await r.text());
  } catch {
    return null;
  }
}

/**
 * Make sure storage holds a nick and tag before the gate reads them.
 *
 * Synchronous: the caller fetches the wordlist in parallel with the theme
 * so the gate never waits on a second serial round-trip. A player who
 * typed their own nick, or arrived from the landing, keeps it; this only
 * fills an empty identity. If the wordlist could not be loaded no nick is
 * written and the gate shows its "Elegí un site" fallback, which is rare
 * and correct.
 *
 * @param {{adjectives: string[], animals: string[]}|null} words
 * @returns {void}
 */
export function ensureIdentity(words) {
  const existing = get(KEYS.nick);
  if (existing && existing.trim()) return;

  let id = get(KEYS.id);
  if (!id || !/^[0-9a-f]{32}$/.test(id)) {
    id = newId();
    set(KEYS.id, id);
  }
  set(KEYS.tag, tagFromToken(id));

  if (words) set(KEYS.nick, nickFromToken(id, words));
}
