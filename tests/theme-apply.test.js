import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTheme } from "../src/adapters/theme-dom.js";
import { validateTheme } from "../src/core/theme/validate.js";

/* Applying a theme to a document.
 *
 * No jsdom and no Playwright: this repo has no dependencies, and the
 * behaviour worth pinning here is small and exact. What matters is
 * that the adapter writes through textContent and setProperty and
 * never anywhere else, and that is observable with a double.
 *
 * The same cases were run against Chrome over the dev server and gave
 * the same answers. This file is what keeps them true.
 */

/** The smallest document that can answer the questions this adapter asks. */
function fakeDoc(elements) {
  const made = [];
  const byAttr = (attr) => elements.filter((e) => e.attrs[attr] !== undefined);
  return {
    documentElement: {
      style: {
        props: {},
        setProperty(name, value) { this.props[name] = value; }
      },
      attrs: {},
      setAttribute(k, v) { this.attrs[k] = v; }
    },
    head: { appendChild(el) { made.push(el); } },
    createElement: (tag) => {
      const el = { tag, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
      return el;
    },
    querySelector: () => null,
    querySelectorAll: (sel) => {
      const m = /^\[([a-z-]+)\]$/.exec(sel);
      return m ? byAttr(m[1]) : [];
    },
    _made: made
  };
}

function el(attrs) {
  return {
    attrs,
    textContent: "ORIGINAL",
    innerHTML: "ORIGINAL",
    getAttribute(k) { return this.attrs[k]; },
    setAttribute(k, v) { this.attrs[k] = v; },
    querySelectorAll: () => []
  };
}

const theme = (over = {}) => validateTheme({
  id: "t", name: "Brand", defaultLocale: "es",
  strings: { es: { tagline: "hola" } },
  colors: { "--accent": "#1a7fe8" },
  assets: { logoWide: "assets/l.png" },
  links: { github: "https://example.com/x" },
  ...over
}).theme;

test("colours reach the stylesheet, text reaches textContent", () => {
  const tagline = el({ "data-theme-text": "tagline" });
  const doc = fakeDoc([tagline]);
  applyTheme(doc, { theme: theme(), base: "/themes/t" });
  assert.equal(doc.documentElement.style.props["--accent"], "#1a7fe8");
  assert.equal(tagline.textContent, "hola");
  assert.equal(tagline.innerHTML, "ORIGINAL", "innerHTML must never be written");
});

test("markup in a string stays text", () => {
  const tagline = el({ "data-theme-text": "tagline" });
  const doc = fakeDoc([tagline]);
  const t = theme({ strings: { es: { tagline: "<img src=x onerror=alert(1)>" } } });
  applyTheme(doc, { theme: t, base: "/themes/t" });
  assert.equal(tagline.textContent, "<img src=x onerror=alert(1)>");
  assert.equal(tagline.innerHTML, "ORIGINAL");
});

test("a dropped colour is simply absent, not written as garbage", () => {
  const doc = fakeDoc([]);
  const t = theme({ colors: { "--accent": "red;background:url(//x/y)" } });
  applyTheme(doc, { theme: t, base: "/themes/t" });
  assert.equal(doc.documentElement.style.props["--accent"], undefined);
});

test("an asset URL is built from the application's base, not the theme", () => {
  const img = el({ "data-theme-asset": "logoWide" });
  const doc = fakeDoc([img]);
  applyTheme(doc, { theme: theme(), base: "/themes/t" });
  assert.equal(img.attrs.src, "/themes/t/assets/l.png");
});

test("a dropped asset leaves the markup's own src alone", () => {
  // The page ships a working image. Overwriting it with nothing, or
  // with a broken path, is worse than leaving it.
  const img = el({ "data-theme-asset": "logoWide", src: "/fallback.png" });
  const doc = fakeDoc([img]);
  const t = theme({ assets: { logoWide: "../../../etc/passwd" } });
  applyTheme(doc, { theme: t, base: "/themes/t" });
  assert.equal(img.attrs.src, "/fallback.png");
});

test("a missing string leaves the hand-written markup in place", () => {
  const e = el({ "data-theme-text": "description" });
  const doc = fakeDoc([e]);
  applyTheme(doc, { theme: theme(), base: "/themes/t" });
  assert.equal(e.textContent, "ORIGINAL");
});

test("the brand name comes from the theme root", () => {
  const e = el({ "data-theme-text": "name" });
  const doc = fakeDoc([e]);
  applyTheme(doc, { theme: theme(), base: "/themes/t" });
  assert.equal(e.textContent, "Brand");
});

test("a javascript: link never lands on the page", () => {
  const a = el({ "data-theme-link": "github", href: "/safe" });
  const doc = fakeDoc([a]);
  const t = theme({ links: { github: "javascript:alert(1)" } });
  applyTheme(doc, { theme: t, base: "/themes/t" });
  assert.equal(a.attrs.href, "/safe");
});

test("lang and data-theme are set from the resolved theme", () => {
  const doc = fakeDoc([]);
  const locale = applyTheme(doc, { theme: theme(), base: "/themes/t" });
  assert.equal(locale, "es");
  assert.equal(doc.documentElement.attrs.lang, "es");
  assert.equal(doc.documentElement.attrs["data-theme"], "t");
});

test("an explicit lang request wins when the theme has that locale", () => {
  const doc = fakeDoc([]);
  const t = theme({ strings: { es: { tagline: "hola" }, en: { tagline: "hi" } } });
  assert.equal(applyTheme(doc, { theme: t, base: "/x" }, { requested: "en" }), "en");
});
