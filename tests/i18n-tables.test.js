import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/* The locale tables are data, and data drifts. These tests are what
 * stops `en.json` from quietly falling behind `es.json` by six strings
 * nobody notices until an English speaker sees raw keys on the page. */

const here = dirname(fileURLToPath(import.meta.url));
const dir = join(here, "../public/i18n");
const locales = readdirSync(dir).filter((f) => f.endsWith(".json"));
const tables = Object.fromEntries(
  locales.map((f) => [f.replace(".json", ""), JSON.parse(readFileSync(join(dir, f), "utf8"))])
);

test("there is more than one locale", () => {
  assert.ok(Object.keys(tables).length >= 2, Object.keys(tables).join(","));
});

test("every locale has exactly the same keys", () => {
  const [first, ...rest] = Object.keys(tables);
  const expected = new Set(Object.keys(tables[first]));
  for (const locale of rest) {
    const got = new Set(Object.keys(tables[locale]));
    const missing = [...expected].filter((k) => !got.has(k));
    const extra = [...got].filter((k) => !expected.has(k));
    assert.deepEqual(missing, [], `${locale} is missing: ${missing.join(", ")}`);
    assert.deepEqual(extra, [], `${locale} has keys ${first} does not: ${extra.join(", ")}`);
  }
});

test("no value is empty", () => {
  for (const [locale, table] of Object.entries(tables)) {
    for (const [key, value] of Object.entries(table)) {
      assert.equal(typeof value, "string", `${locale}.${key}`);
      assert.ok(value.trim().length > 0, `${locale}.${key} is empty`);
    }
  }
});

test("no value carries markup", () => {
  // These go in with textContent, so a tag would render as literal
  // text. Catching it here beats finding `<b>` on the page.
  for (const [locale, table] of Object.entries(tables)) {
    for (const [key, value] of Object.entries(table)) {
      assert.ok(!/<[a-z/]/i.test(value), `${locale}.${key} contains markup: ${value}`);
    }
  }
});
