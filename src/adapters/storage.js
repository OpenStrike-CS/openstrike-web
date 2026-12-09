/* localStorage, which is not always there.
 *
 * Private mode and a blocked third-party context both make these throw
 * rather than return null. Swallowing that is right here: a visitor in
 * private mode should still be able to play this session, they just do
 * not get remembered.
 */

/** @param {string} key @returns {string|null} */
export function get(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** @param {string} key @param {string} value @returns {void} */
export function set(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // private mode: this visit still works, it is just not remembered
  }
}

/* The keys the landing writes and the client reads.

   They share one `openstrike.` namespace so a visitor's nick, tag and
   id travel together. These names are the contract with every browser
   that already holds a visitor's identity: change a key and every
   returning player becomes a new person, with a new nick and no
   history. */
export const KEYS = Object.freeze({
  nick: "openstrike.nick",
  nickCustom: "openstrike.nick.custom",
  id: "openstrike.id",
  site: "openstrike.site",
  tag: "openstrike.tag",
  hudSize: "openstrike.hudsize",
  voice: "openstrike.voice"
});
