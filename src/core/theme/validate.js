/* Theme validation.
 *
 * A theme is data from outside the program. It decides colours that go
 * into a stylesheet, paths that become image sources, and text that
 * reaches the page. Each of those is a way in, so none of them is
 * trusted here.
 *
 * Pure on purpose: no DOM, no fetch, no globals. It takes a parsed
 * object and returns a validated model plus the list of what it threw
 * away. The caller decides what to do with either.
 */

// Six hex digits, nothing else. Not `red`, not `rgb(...)`, not
// `var(--x)`. A CSS custom property is substituted into the stylesheet
// verbatim, so a value like `red;background:url(//evil/x)` would close
// the declaration and open another one.
const COLOUR = /^#[0-9a-fA-F]{6}$/;
// A site code is shown as-is and used as a form value. Letters,
// digits and dashes only, so it needs no escaping anywhere.
const SITE_CODE = /^[a-zA-Z0-9][a-zA-Z0-9-]{0,23}$/;

// A locale tag we are willing to put in a lang attribute.
const LOCALE = /^[a-z]{2}(-[A-Z]{2})?$/;

const COLOUR_KEYS = [
  "--accent", "--accent-hover", "--accent-ink",
  "--page", "--surface", "--surface-2",
  "--line", "--line-strong",
  "--ink", "--ink-2", "--ink-3",
  // The chrome band (navbar). Separate from --accent because a brand
  // can have a loud band and a quiet accent, or the reverse, and a
  // theme that wants a black navbar should not have to make its
  // buttons black too. --chrome-soft is derived in CSS from --chrome,
  // so a theme declares the solid colour and nothing else.
  "--chrome", "--chrome-strong", "--on-chrome"
];

const ASSET_KEYS = [
  "logoWide", "logoSquare", "favicon", "stickerCT", "stickerT", "heroSticker"
];

const STRING_KEYS = ["tagline", "description"];

/**
 * An asset path must stay inside the theme's own directory.
 *
 * Rejected: anything with a scheme (`https:`, and `javascript:` above
 * all), a protocol-relative `//host`, a leading `/` that escapes to the
 * site root, a `..` segment, or a backslash. What is left can only name
 * a file below the theme.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isSafeAssetPath(value) {
  if (typeof value !== "string" || value === "") return false;
  if (value.length > 256) return false;
  if (/[\\]/.test(value)) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return false;  // scheme
  if (value.startsWith("//")) return false;                   // //host
  if (value.startsWith("/")) return false;                    // site root
  if (value.split("/").includes("..")) return false;          // escape
  return true;
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isSafeColour(value) {
  return typeof value === "string" && COLOUR.test(value);
}

/**
 * A link is shown to the person and opened on click, so it may leave the
 * origin. It may not be a script.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isSafeLink(value) {
  if (typeof value !== "string" || value === "") return false;
  if (value.length > 512) return false;
  return /^https:\/\/[^\s<>"']+$/.test(value);
}

function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Validate a parsed theme.
 *
 * Nothing throws. An unusable theme comes back as `{ ok: false }` with
 * every reason listed, and the caller falls back to the built-in theme.
 * A theme with some bad keys comes back usable with those keys dropped,
 * because losing one sticker should not take the site down.
 *
 * @param {unknown} input
 * @returns {{ok: boolean, theme: object|null, dropped: string[], errors: string[]}}
 */
export function validateTheme(input) {
  const dropped = [];
  const errors = [];

  if (!isPlainObject(input)) {
    return { ok: false, theme: null, dropped, errors: ["theme is not an object"] };
  }

  const id = typeof input.id === "string" && /^[a-z0-9-]{1,32}$/.test(input.id)
    ? input.id : null;
  if (!id) errors.push("id missing or not [a-z0-9-]{1,32}");

  const name = typeof input.name === "string" && input.name.length <= 64
    ? input.name : null;
  if (!name) errors.push("name missing or over 64 characters");

  // ---- strings, per locale -------------------------------------------
  const strings = {};
  if (isPlainObject(input.strings)) {
    for (const [locale, table] of Object.entries(input.strings)) {
      if (!LOCALE.test(locale)) { dropped.push(`strings.${locale} (bad locale tag)`); continue; }
      if (!isPlainObject(table)) { dropped.push(`strings.${locale} (not an object)`); continue; }
      const clean = {};
      for (const key of STRING_KEYS) {
        const v = table[key];
        if (typeof v === "string" && v.length <= 512) clean[key] = v;
        else if (v !== undefined) dropped.push(`strings.${locale}.${key}`);
      }
      for (const key of Object.keys(table)) {
        if (!STRING_KEYS.includes(key)) dropped.push(`strings.${locale}.${key} (unknown)`);
      }
      strings[locale] = clean;
    }
  } else {
    errors.push("strings missing");
  }

  const locales = Object.keys(strings);
  if (locales.length === 0) errors.push("no usable locale in strings");

  const defaultLocale =
    typeof input.defaultLocale === "string" && strings[input.defaultLocale]
      ? input.defaultLocale
      : locales[0];
  if (input.defaultLocale !== undefined && defaultLocale !== input.defaultLocale) {
    dropped.push(`defaultLocale ${input.defaultLocale} (no strings for it)`);
  }

  // ---- colours --------------------------------------------------------
  const colors = {};
  if (isPlainObject(input.colors)) {
    for (const [key, value] of Object.entries(input.colors)) {
      if (!COLOUR_KEYS.includes(key)) { dropped.push(`colors.${key} (unknown)`); continue; }
      if (!isSafeColour(value)) { dropped.push(`colors.${key} (not #rrggbb)`); continue; }
      colors[key] = value;
    }
  }

  // ---- assets ---------------------------------------------------------
  const assets = {};
  if (isPlainObject(input.assets)) {
    for (const [key, value] of Object.entries(input.assets)) {
      if (!ASSET_KEYS.includes(key)) { dropped.push(`assets.${key} (unknown)`); continue; }
      if (!isSafeAssetPath(value)) { dropped.push(`assets.${key} (unsafe path)`); continue; }
      assets[key] = value;
    }
  }

  // ---- links ----------------------------------------------------------
  const links = {};
  if (isPlainObject(input.links)) {
    for (const [key, value] of Object.entries(input.links)) {
      if (!/^[a-z][a-zA-Z0-9]{0,31}$/.test(key)) { dropped.push(`links.${key} (bad key)`); continue; }
      if (!isSafeLink(value)) { dropped.push(`links.${key} (not an https URL)`); continue; }
      links[key] = value;
    }
  }

  // ---- sites ----------------------------------------------------------
  // The rooms a player can pick. A deployment names its own, so these
  // arrive as untrusted as every other field: the code goes into a
  // dropdown value and the label into textContent, and a code that is
  // not a short token is dropped rather than rendered.
  const sites = {};
  if (isPlainObject(input.sites)) {
    for (const [rawKey, value] of Object.entries(input.sites)) {
      // Case is the theme author's. Uppercasing turns the room they
      // named OpenStrike-1 into OPENSTRIKE-1 on every screen, and the
      // code is shown to players, not just matched against.
      const key = rawKey;
      if (!SITE_CODE.test(key)) { dropped.push(`sites.${rawKey} (bad code)`); continue; }
      if (Object.keys(sites).some((k) => k.toLowerCase() === key.toLowerCase())) {
        dropped.push(`sites.${rawKey} (duplicate code)`);
        continue;
      }
      if (typeof value !== "string" || value.trim() === "" || value.length > 48) {
        dropped.push(`sites.${rawKey} (bad label)`);
        continue;
      }
      sites[key] = value.trim();
    }
  }
  // A theme with no usable site is not fatal: the page then offers
  // nothing to pick and sends the player home, which beats inventing
  // a room that does not exist.
  if (input.sites !== undefined && Object.keys(sites).length === 0) {
    dropped.push("sites (none usable)");
  }

  for (const key of Object.keys(input)) {
    if (!["id", "name", "defaultLocale", "strings", "colors", "assets", "links", "sites"].includes(key)) {
      dropped.push(`${key} (unknown top-level key)`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, theme: null, dropped, errors };
  }

  return {
    ok: true,
    theme: Object.freeze({ id, name, defaultLocale, strings, colors, assets, links, sites }),
    dropped,
    errors
  };
}
