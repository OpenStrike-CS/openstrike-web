/* User interface strings, by locale.
 *
 * Separate from themes on purpose, and the distinction is worth being
 * clear about because they look similar.
 *
 *   A theme is branding: the name, the colours, the logo, the one
 *   tagline that says what this particular community is.
 *
 *   i18n is the interface: buttons, labels, section headings, error
 *   text. The same words whichever brand is on top.
 *
 * Folded together, every new theme would have to translate the whole
 * site before it could set a colour. Adding a theme has to stay cheap
 * or nobody adds one.
 *
 * Pure: a table in, a lookup function out.
 */

/**
 * @param {Record<string, Record<string, string>>} tables  locale -> key -> text
 * @param {string} locale
 * @param {string} fallbackLocale
 * @returns {(key: string) => string}
 */
export function translator(tables, locale, fallbackLocale) {
  const active = tables[locale] || {};
  const fallback = tables[fallbackLocale] || {};
  return (key) => {
    const hit = active[key] ?? fallback[key];
    // The key itself, not an empty string: a visible `serverList` in
    // the page is a bug report. A blank space is a mystery.
    return typeof hit === "string" ? hit : key;
  };
}

/**
 * Which locale to use, given what the page can offer.
 *
 * @param {readonly string[]} available
 * @param {{requested?: string|null, accepted?: readonly string[], fallback: string}} prefs
 * @returns {string}
 */
export function negotiate(available, { requested = null, accepted = [], fallback }) {
  const match = (tag) => {
    if (typeof tag !== "string" || !tag) return null;
    if (available.includes(tag)) return tag;
    const base = tag.split("-")[0];
    return available.find((l) => l.split("-")[0] === base) || null;
  };
  return match(requested) || accepted.map(match).find(Boolean) || fallback;
}
