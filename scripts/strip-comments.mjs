/* Print a JS file with its comments blanked out, keeping line numbers.
 *
 * The gates grep for things that must not appear in code. Grepping the
 * raw file makes every comment that *names* the thing a failure, which
 * trains people to delete the comment instead of the problem. Blanking
 * rather than deleting keeps the reported line number true.
 *
 * Not a parser. It tracks strings and template literals well enough
 * that a `//` inside a URL is not mistaken for a comment, which is the
 * case that actually comes up.
 */
import { readFileSync } from "node:fs";

const src = readFileSync(process.argv[2], "utf8");
let out = "";
let i = 0;
let state = "code"; // code | line | block | sq | dq | tpl

while (i < src.length) {
  const c = src[i];
  const d = src[i + 1];

  if (state === "code") {
    if (c === "/" && d === "/") { state = "line"; out += "  "; i += 2; continue; }
    if (c === "/" && d === "*") { state = "block"; out += "  "; i += 2; continue; }
    if (c === "'") state = "sq";
    else if (c === '"') state = "dq";
    else if (c === "`") state = "tpl";
    out += c; i++; continue;
  }

  if (state === "line") {
    if (c === "\n") { state = "code"; out += c; } else out += " ";
    i++; continue;
  }

  if (state === "block") {
    if (c === "*" && d === "/") { state = "code"; out += "  "; i += 2; continue; }
    out += c === "\n" ? "\n" : " ";
    i++; continue;
  }

  // inside a string: copy through, honour the escape
  if (c === "\\") { out += src.slice(i, i + 2); i += 2; continue; }
  if ((state === "sq" && c === "'") || (state === "dq" && c === '"') ||
      (state === "tpl" && c === "`")) state = "code";
  out += c; i++;
}

process.stdout.write(out);
