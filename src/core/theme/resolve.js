/* Resolving a string out of a validated theme.
 *
 * Separate from validation because they answer different questions.
 * Validation asks whether a theme can be trusted; this asks what to
 * show a person whose browser speaks Portuguese when the theme has
 * Spanish and English.
 *
 * Pure. No navigator, no document: the caller passes what it knows.
 */

/**
 * Pick the locale to render in.
 *
 * Order: an explicit request, then the browser's preferences in their
 * own order, then the theme's default. A language match without the
 * region counts, so `es-AR` takes `es`.
 *
 * @param {{strings: Record<string, object>, defaultLocale: string}} theme
 * @param {{requested?: string|null, accepted?: readonly string[]}} [prefs]
 * @returns {string}
 */
export function pickLocale(theme, prefs = {}) {
  const have = Object.keys(theme.strings);
  const tryTag = (tag) => {
    if (typeof tag !== "string" || tag === "") return null;
    if (have.includes(tag)) return tag;
    const base = tag.split("-")[0];
    return have.find((l) => l === base || l.split("-")[0] === base) || null;
  };

  const requested = tryTag(prefs.requested);
  if (requested) return requested;

  for (const tag of prefs.accepted || []) {
    const hit = tryTag(tag);
    if (hit) return hit;
  }

  return theme.defaultLocale;
}

/**
 * Read one string, falling back to the default locale when the active
 * one does not carry that key.
 *
 * Returns null rather than a placeholder when nothing has it: the
 * caller leaves the element's own markup in place, which is a real
 * sentence written by hand, instead of painting `[missing:tagline]`
 * over the page.
 *
 * @param {{strings: Record<string, Record<string,string>>, defaultLocale: string}} theme
 * @param {string} locale
 * @param {string} key
 * @returns {string|null}
 */
export function text(theme, locale, key) {
  const active = theme.strings[locale];
  if (active && typeof active[key] === "string") return active[key];
  const fallback = theme.strings[theme.defaultLocale];
  if (fallback && typeof fallback[key] === "string") return fallback[key];
  return null;
}

/**
 * Turn a theme-relative asset path into one the page can load.
 *
 * The base is decided by the application, never by the theme, so a
 * theme cannot point at another origin however it spells the path.
 * Validation already refused schemes and `..`; this makes that
 * structural.
 *
 * @param {string} base  e.g. "/themes/default"
 * @param {string} path  e.g. "assets/logo-wide.png"
 * @returns {string}
 */
export function assetUrl(base, path) {
  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}
