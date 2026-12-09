/* The landing page's entry point.
 *
 * Loads the theme and the locale tables, applies both, and leaves the
 * rest of the page to app.js. Kept apart from boot.js because the
 * landing and the in-browser client share a look but not a lifecycle:
 * the landing is a document, the client is an application.
 */

import { loadTheme, applyTheme, BUILT_IN } from "../adapters/theme-dom.js";
import { normaliseSites } from "../core/identity/player.js";
import { translator, negotiate } from "../core/i18n.js";
import { pickLocale } from "../core/theme/resolve.js";
import { startBeacon } from "../adapters/beacon.js";

const LOCALES = ["es", "en"];

/**
 * Which theme to render.
 *
 * `?theme=` is for development and for review; the deployment sets
 * `<html data-theme-default>`. Neither can name anything but a
 * directory, because the validator refuses an id that is not
 * `[a-z0-9-]`.
 *
 * @returns {string}
 */
function wantedTheme() {
  const q = new URLSearchParams(location.search).get("theme");
  if (q) return q;
  return document.documentElement.getAttribute("data-theme-default") || "default";
}

/** @returns {Promise<Record<string, Record<string,string>>>} */
async function loadTables() {
  const entries = await Promise.all(LOCALES.map(async (code) => {
    try {
      const res = await fetch(`/i18n/${code}.json`, { cache: "no-cache" });
      return [code, res.ok ? await res.json() : {}];
    } catch {
      // A missing table is survivable: the translator falls through to
      // the fallback locale, and a missing key renders as the key.
      return [code, {}];
    }
  }));
  return Object.fromEntries(entries);
}

/** @param {Document} doc @param {(key: string) => string} t */
function applyStrings(doc, t) {
  for (const el of doc.querySelectorAll("[data-i18n]")) {
    el.textContent = t(el.getAttribute("data-i18n"));
  }
  // Attributes that are read aloud or shown on hover rather than
  // rendered as a child node.
  for (const el of doc.querySelectorAll("[data-i18n-label]")) {
    el.setAttribute("aria-label", t(el.getAttribute("data-i18n-label")));
  }
  for (const el of doc.querySelectorAll("[data-i18n-title]")) {
    el.setAttribute("title", t(el.getAttribute("data-i18n-title")));
  }
}

export async function start() {
  const [loaded, tables] = await Promise.all([
    loadTheme(wantedTheme(), (msg, detail) => console.warn(`[theme] ${msg}`, detail ?? "")),
    loadTables()
  ]);

  /* The browser's language list is deliberately NOT consulted.
     
     This is a Spanish-speaking community. Its players are in Buenos
     Aires and Bogota with their browsers in whatever language the
     laptop shipped with, and half of them would land on an English
     page that nobody there asked for. The theme's defaultLocale is the
     answer, and `?lang=` is how anyone overrides it.
     
     English exists so that someone who wants to contribute can read
     the interface, not because the site guesses at who is visiting. */
  const prefs = { requested: new URLSearchParams(location.search).get("lang") };

  // The theme owns the brand strings and the default locale; the i18n
  // tables own the interface. Both resolve against the same request so
  // the page cannot end up half translated.
  const locale = applyTheme(document, loaded, prefs);
  const uiLocale = negotiate(LOCALES, {
    requested: prefs.requested,
    fallback: pickLocale(loaded.theme, prefs)
  });

  applyStrings(document, translator(tables, uiLocale, loaded.theme.defaultLocale));
  document.documentElement.setAttribute("data-locale", locale);
  document.documentElement.classList.add("themed");

  /* The rooms, for the classic script that still draws the grid.
   *
   * Published rather than imported because app.js is not a module. It
   * gets the validated list, never the raw theme file: a code that
   * would need escaping was already dropped, so nothing downstream has
   * to re-check it. Set the global BEFORE firing, so a listener that
   * arrives late still finds it. */
  const sites = normaliseSites(loaded.theme.sites);
  window.__openstrikeSites = sites;
  document.dispatchEvent(new CustomEvent("openstrike:sites", { detail: sites }));
}

startBeacon();

start().catch((e) => {
  // The page still renders: every string it needs is in the markup
  // already, and the theme only overwrites what it can prove is safe.
  console.error("[landing] theme or locale setup failed", e);
  document.documentElement.classList.add("themed");
  /* The grid waits on this event, so it has to fire even when the
     theme did not load. One room beats an empty page. */
  const fallback = normaliseSites(BUILT_IN.sites);
  window.__openstrikeSites = fallback;
  document.dispatchEvent(new CustomEvent("openstrike:sites", { detail: fallback }));
});
