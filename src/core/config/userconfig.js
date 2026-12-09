import { cfgEscape } from "./escape.js";

/* cstrike/userconfig.cfg
 *
 * This is the last file in the config chain: the engine writes
 * `exec userconfig.cfg` at the end of config.cfg and never rewrites
 * userconfig itself. Anything bound earlier, from autoexec.cfg or from
 * Cbuf_AddText before the engine finished booting, is overwritten by
 * the saved config. This is the only place a bind survives, which is
 * why the keymap lives here and not in the overlay.
 *
 * The copy inside the content pack is Xash's mobile and gamepad table
 * with a stale identity baked in. It is overwritten on every boot.
 */

// Buy aliases come from ReGameDLL (dlls/weapontype.cpp): the command
// names the server accepts, not the buy-menu numbers.
const BUY_CT = "m4a1; vesthelm; hegren; flash; flash; sgren; deagle; "
             + "primammo; secammo; defuser";
const BUY_T  = "ak47; vesthelm; hegren; flash; flash; sgren; deagle; "
             + "primammo; secammo";

/* The default prefix names the setinfo key the server reads.

   `<prefix>_id` is the setinfo key the server reads as the player's ban
   signal, so `openstrike_id` is what both the client writes and the
   identity and ban plugins read. The client and the server must use the
   identical key string, or the server stops reading identity. Change it
   in one place only and every ban stops matching. */
const ID_PREFIX = "openstrike";

/**
 * @param {{name: string, identityToken?: string|null, prefix?: string}} opts
 *   `identityToken` is the player's ban signal. The pack ships one
 *   hardcoded token, which would make every browser player the same
 *   person to the server, so it is replaced per boot. It must never
 *   reach a log, a transcript or an admin surface.
 *   `prefix` namespaces the generated aliases and the setinfo key.
 *   Read the note above before changing it.
 * @returns {string}
 */
export function userConfigCfg({ name, identityToken = null, prefix = ID_PREFIX }) {
  const alias = (suffix) => `${prefix}_${suffix}`;
  const lines = [
    "// cstrike/userconfig.cfg - written on every boot.",
    "// Edit the generator in src/core/config, not this file.",
    "",
    "// ---- movement ----",
    'bind "w" "+forward"', 'bind "s" "+back"',
    'bind "a" "+moveleft"', 'bind "d" "+moveright"',
    'bind "SPACE" "+jump"', 'bind "CTRL" "+duck"',
    'bind "SHIFT" "+speed"',
    'bind "MOUSE1" "+attack"', 'bind "MOUSE2" "+attack2"',
    'bind "MWHEELUP" "invprev"', 'bind "MWHEELDOWN" "invnext"',
    'bind "LEFTARROW" "+left"', 'bind "RIGHTARROW" "+right"',
    "",
    "// ---- actions ----",
    'bind "e" "+use"', 'bind "r" "+reload"', 'bind "g" "drop"',
    'bind "q" "lastinv"', 'bind "TAB" "+showscores"',
    'bind "f" "impulse 100"',   // flashlight
    'bind "t" "impulse 201"',   // spray
    'bind "~" "toggleconsole"',
    "",
    "// ---- buying ----",
    'bind "b" "buy"',
    'bind "o" "buyequip"',
    'bind "," "buyammo1"',
    'bind "." "buyammo2"',
    `alias ${alias("buy_ct")} "${BUY_CT}"`,
    `alias ${alias("buy_t")} "${BUY_T}"`,
    // One key, either side: the wrong-team commands are refused by the
    // server, so firing both is safe and saves the player a choice.
    `alias ${alias("buy")} "${alias("buy_ct")}; ${alias("buy_t")}"`,
    `bind "v" "${alias("buy")}"`,
    // Option on a Mac arrives as ALT. +strafe loses the key: almost
    // nobody uses it, and the best-affordable buy is worth a thumb.
    'bind "ALT" "autobuy"',
    'bind "F3" "rebuy"',
    'bind "F4" "autobuy"',
    "",
    "// ---- team, radio and chat ----",
    'bind "m" "chooseteam"', 'bind "n" "nightvision"',
    // C is the microphone. It used to be radio3, with the mic on K,
    // which is why holding C said nothing: the key was taken. Radio
    // keeps Z and X and the third moves to H, where the command menu
    // was. The command menu is the radio menu, so nothing is lost.
    'bind "c" "+voicerecord"',
    'bind "z" "radio1"', 'bind "x" "radio2"', 'bind "h" "radio3"',
    'bind "y" "messagemode"', 'bind "u" "messagemode2"',
    "",
    "// ---- weapon slots ----"
  ];
  for (let n = 1; n <= 9; n++) {
    lines.push(`bind "${n}" "slot${n}; menuselect ${n}"`);
  }
  // 0 is slot 10 and menu entry 10. Without it a buy menu with ten
  // entries has one the player cannot reach.
  lines.push('bind "0" "slot10; menuselect 10"');
  lines.push("", "// ---- display ----", "net_graph 0", "cl_showfps 0", "r_speeds 0", "");
  if (identityToken) {
    lines.push(`setinfo "${prefix}_id" "${cfgEscape(identityToken)}"`);
  }
  lines.push(`name "${cfgEscape(name)}"`);
  lines.push("");
  return lines.join("\n");
}
