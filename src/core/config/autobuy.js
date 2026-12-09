/* cstrike/autobuy.txt
 *
 * This drives the engine's own AutoBuy. It walks the list in order and
 * skips later primaries once one is bought, so the player gets the best
 * kit the money covers instead of a fixed list that fails when they are
 * short.
 *
 * The client reads this file and sends cl_setautobuy. Without it,
 * "autobuy" prints "Can't open autobuy.txt" and does nothing.
 */

/** @returns {string} */
export function autoBuyTxt() {
  return [
    "// Order is priority: the first affordable primary wins and the",
    "// rest are skipped.",
    "m4a1", "ak47", "famas", "galil", "mp5",
    "vesthelm", "vest",
    "defuser",
    "deagle",
    "hegren", "flash", "flash", "sgren",
    "primammo", "secammo"
  ].join("\n");
}
