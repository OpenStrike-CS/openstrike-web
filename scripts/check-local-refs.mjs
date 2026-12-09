/* Every local src/href in the markup must resolve to a file.
 *
 * This exists because the play page shipped <img src="/stickers/
 * CT-Sticker.png"> pointing at a directory that does not exist in the
 * served tree. Nothing failed: the page rendered, the browser drew a
 * broken-image icon, and it stayed that way until somebody looked.
 *
 * Skipped: absolute URLs, data: and mailto:, anchors, and anything
 * under /play/ or /src/ that is served from a different root than
 * public/ (the client modules and the module graph).
 */
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const pub = join(root, "public");

function html(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...html(p));
    else if (e.name.endsWith(".html")) out.push(p);
  }
  return out;
}

// Served from elsewhere by the API, so public/ cannot answer for them.
const ELSEWHERE = ["/play/", "/src/", "/api/", "/ws/", "/ranking.json"];

/* JS string literals too.
 *
 * The overlay set img.src = "/stickers/CT-Sticker.png" from a script,
 * and an HTML-only check never saw it. Same bug, same broken image,
 * one directory away from the one that was already caught. */
function js(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...js(p));
    else if (e.name.endsWith(".js") || e.name.endsWith(".mjs")) out.push(p);
  }
  return out;
}

let bad = 0;
let checked = 0;

for (const file of [...js(pub), ...js(join(root, "src"))]) {
  const src = readFileSync(file, "utf8");
  // Only string literals that look like a served asset path. A bare
  // "/api/servers" and "/ranking.json" are backend routes, not files;
  // ELSEWHERE skips them (the edge worker proxies them to the API).
  for (const m of src.matchAll(/["'`](\/[A-Za-z0-9_\-./]+\.(?:png|jpg|jpeg|svg|webp|gif|css|json|txt|wasm))["'`]/g)) {
    const ref = m[1];
    if (ELSEWHERE.some((p) => ref.startsWith(p))) continue;
    const path = join(pub, ref.split("?")[0]);
    checked++;
    if (!existsSync(path)) {
      console.error(`${file.slice(root.length)}: ${ref} does not exist`);
      bad++;
    }
  }
}

for (const file of html(pub)) {
  const src = readFileSync(file, "utf8");
  for (const m of src.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const ref = m[1];
    if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) continue;  // scheme
    if (ref.startsWith("//") || ref.startsWith("#")) continue;
    if (ELSEWHERE.some((p) => ref.startsWith(p))) continue;
    if (!ref.startsWith("/")) continue;              // relative: resolved at runtime
    const path = join(pub, ref.split("?")[0].split("#")[0]);
    checked++;
    if (!existsSync(path)) {
      console.error(`${file.slice(root.length)}: ${ref} does not exist`);
      bad++;
    }
  }
}

if (bad) {
  console.error(`\n${bad} dead reference${bad === 1 ? "" : "s"}`);
  process.exit(1);
}
console.log(`local refs ok: ${checked} checked, all resolve`);
