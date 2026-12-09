import { validateTheme } from "../core/theme/validate.js";
import { pickLocale, text, assetUrl } from "../core/theme/resolve.js";

/* Applying a theme to the page.
 *
 * Everything dangerous already happened in the validator. This file's
 * job is to not undo that: textContent and never innerHTML, a base URL
 * the theme cannot influence, and a fallback that is a real theme
 * rather than a blank page.
 */

const BUILT_IN = Object.freeze({
  id: "default",
  name: "OpenStrike",
  defaultLocale: "es",
  strings: {
    es: { tagline: "Counter-Strike 1.6 en tu navegador" },
    en: { tagline: "Counter-Strike 1.6 in your browser" }
  },
  colors: {},
  assets: {},
  links: {},
  /* One site, because the fallback runs when the theme could not be
     read and we do not know what rooms this deployment has. Offering
     one that works beats offering four that may not exist. */
  sites: { "OpenStrike-1": "Servidor principal" }
});

/**
 * @param {string} id
 * @returns {string} the directory a theme's files are served from
 */
export function themeBase(id) {
  return `/themes/${encodeURIComponent(id)}`;
}

/**
 * Fetch and validate a theme.
 *
 * Never throws and never leaves the caller without a theme. A missing
 * file, bad JSON or a theme that fails validation all end at the
 * built-in one, with the reason reported.
 *
 * @param {string} id
 * @param {(msg: string, detail?: unknown) => void} [report]
 * @returns {Promise<{theme: object, base: string, fellBack: boolean}>}
 */
export async function loadTheme(id, report = () => {}) {
  const base = themeBase(id);
  try {
    const res = await fetch(`${base}/theme.json`, { cache: "no-cache" });
    if (!res.ok) throw new Error(`theme.json -> ${res.status}`);
    const parsed = await res.json();
    const { ok, theme, dropped, errors } = validateTheme(parsed);

    // Dropped keys are reported but not fatal. Losing one sticker
    // should not take the site down.
    if (dropped.length) report(`theme "${id}": dropped ${dropped.length} key(s)`, dropped);

    if (!ok) {
      report(`theme "${id}" rejected, using the built-in one`, errors);
      return { theme: BUILT_IN, base: themeBase(BUILT_IN.id), fellBack: true };
    }
    return { theme, base, fellBack: false };
  } catch (e) {
    report(`theme "${id}" could not be loaded, using the built-in one`, e);
    return { theme: BUILT_IN, base: themeBase(BUILT_IN.id), fellBack: true };
  }
}

/**
 * Write a validated theme onto the document.
 *
 * @param {Document} doc
 * @param {{theme: object, base: string}} loaded
 * @param {{requested?: string|null, accepted?: readonly string[]}} [prefs]
 * @returns {string} the locale that was applied
 */
export function applyTheme(doc, { theme, base }, prefs = {}) {
  const locale = pickLocale(theme, prefs);

  // Colours. Each one passed the #rrggbb test, so none of them can
  // close the declaration and start another.
  const root = doc.documentElement;
  for (const [name, value] of Object.entries(theme.colors)) {
    root.style.setProperty(name, value);
  }

  root.setAttribute("lang", locale);
  root.setAttribute("data-theme", theme.id);

  // Text. textContent, never innerHTML: a theme is data, and markup in
  // a tagline is markup somebody else chose to put on your page.
  for (const el of doc.querySelectorAll("[data-theme-text]")) {
    const key = el.getAttribute("data-theme-text");
    // `name` is the brand itself and is not translated: a community
    // is called the same thing in every language. It lives at the top
    // of the theme rather than inside a locale table, so it is read
    // from there instead of through the string lookup.
    const value = key === "name" ? theme.name : text(theme, locale, key);
    // Leaving the hand-written markup in place beats painting a
    // placeholder over it.
    if (value !== null) el.textContent = value;
  }

  // Images. The base comes from the application; the theme only ever
  // supplied a relative tail.
  for (const el of doc.querySelectorAll("[data-theme-asset]")) {
    const key = el.getAttribute("data-theme-asset");
    const path = theme.assets[key];
    if (path) el.setAttribute("src", assetUrl(base, path));
  }

  for (const el of doc.querySelectorAll("[data-theme-link]")) {
    const key = el.getAttribute("data-theme-link");
    const href = theme.links[key];
    if (href) el.setAttribute("href", href);
  }

  if (theme.assets.favicon) {
    let icon = doc.querySelector('link[rel="apple-touch-icon"]');
    if (!icon) {
      icon = doc.createElement("link");
      icon.setAttribute("rel", "apple-touch-icon");
      doc.head.appendChild(icon);
    }
    icon.setAttribute("href", assetUrl(base, theme.assets.favicon));
  }

  return locale;
}

export { BUILT_IN };
