/* Every data-i18n key in the markup must exist in every locale table.
 *
 * Why this is a gate and not a warning: the page sets
 * `el.textContent = t(key)`. A key the table does not have resolves to
 * nothing, so a single typo silently empties a heading or a button and
 * the page still looks like it worked. That is the kind of bug that
 * ships, because the person who made the typo reads the page in the
 * one language where they happened to add the key.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const pub = join(root, "public");

const tables = {};
for (const f of readdirSync(join(pub, "i18n"))) {
  if (f.endsWith(".json")) {
    tables[f.replace(/\.json$/, "")] = JSON.parse(
      readFileSync(join(pub, "i18n", f), "utf8"));
  }
}
const locales = Object.keys(tables).sort();
if (locales.length === 0) {
  console.error("no locale tables in public/i18n");
  process.exit(1);
}

function html(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...html(p));
    else if (e.name.endsWith(".html")) out.push(p);
  }
  return out;
}

let bad = 0;
const used = new Set();
for (const file of html(pub)) {
  const src = readFileSync(file, "utf8");
  for (const m of src.matchAll(/data-i18n="([^"]*)"/g)) {
    const key = m[1];
    used.add(key);
    if (key === "") {
      console.error(`${file.slice(root.length)}: empty data-i18n`);
      bad++;
      continue;
    }
    const absent = locales.filter((l) => typeof tables[l][key] !== "string");
    if (absent.length) {
      console.error(`${file.slice(root.length)}: key ${key} missing from ${absent.join(", ")}`);
      bad++;
    }
  }
}

// The reverse is a note, not a failure: a table may legitimately hold
// keys the markup never carries, because boot.js asks for them by name
// at runtime.
const unused = [...Object.keys(tables[locales[0]])].filter((k) => !used.has(k));

if (bad) {
  console.error(`\n${bad} bad i18n key${bad === 1 ? "" : "s"}`);
  process.exit(1);
}
console.log(`i18n keys ok: ${used.size} in markup, ${Object.keys(tables[locales[0]]).length} per table, ${unused.length} used from code`);
