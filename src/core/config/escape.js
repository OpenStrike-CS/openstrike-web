/* Escaping for GoldSrc console files.
 *
 * Every value written into a .cfg passes through here. A quote ends the
 * token, a newline ends the line and a semicolon ends the command: any
 * of the three turns a nick into a command the engine runs.
 *
 * Dropping those characters rather than escaping them is deliberate.
 * The GoldSrc console has no escape syntax, so there is nothing to
 * escape *to*; the only safe transformation is removal.
 */

/**
 * @param {unknown} value
 * @returns {string}
 */
export function cfgEscape(value) {
  return String(value).replace(/["\r\n;]/g, "");
}
