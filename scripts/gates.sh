#!/usr/bin/env bash
#
# The checks CI runs, runnable locally. One script, so "it passed on my
# machine" and "it passed in CI" mean the same thing.
set -uo pipefail
cd "$(dirname "$0")/.."

fail=0

# Grep code only. Comments are blanked first, so a comment that names
# the thing being banned is not a failure: otherwise the lesson people
# learn is to delete the comment rather than the problem. Line numbers
# stay true because the stripper blanks rather than deletes.
code_grep() {
  local pattern="$1"; shift
  local f
  for dir in "$@"; do
    while IFS= read -r f; do
      node scripts/strip-comments.mjs "$f" \
        | grep -nE "$pattern" \
        | sed "s|^|$f:|"
    done < <(find "$dir" -name '*.js' -type f | sort)
  done
}

say()  { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok()   { printf '  \033[32mok\033[0m    %s\n' "$*"; }
bad()  { printf '  \033[31mFAIL\033[0m  %s\n' "$*"; fail=1; }

# ---------------------------------------------------------------- 1
say "1. Unit tests"
if node --test tests/*.test.js >/tmp/osk-tests.$$ 2>&1; then
  ok "$(grep -c '^✔\|^ok' /tmp/osk-tests.$$ 2>/dev/null || echo '') passing"
else
  bad "see the output below"; cat /tmp/osk-tests.$$
fi
rm -f /tmp/osk-tests.$$

# ---------------------------------------------------------------- 2
say "2. Themes validate, strictly"
# Every theme in the tree must pass the validator the browser uses.
# A theme that only fails at runtime fails in front of a player.
#
# Stricter than runtime on purpose. At runtime a bad key is dropped and
# the site keeps working, because a stranger's broken sticker should
# not take the page down. Here a dropped key means one of OUR themes
# is written wrong, and that is a failure.
for dir in public/themes/*/; do
  id=$(basename "$dir")
  out=$(node --input-type=module -e "
    import { readFileSync } from 'node:fs';
    import { validateTheme } from './src/core/theme/validate.js';
    const r = validateTheme(JSON.parse(readFileSync('$dir/theme.json','utf8')));
    if (!r.ok) { console.log('REJECTED: ' + r.errors.join('; ')); process.exit(1); }
    if (r.dropped.length) { console.log('dropped: ' + r.dropped.join(', ')); process.exit(1); }
  " 2>&1) && ok "$id${out:+ ($out)}" || bad "$id $out"
done

# ---------------------------------------------------------------- 3
say "3. Every theme asset it names actually exists"
# A missing asset is a broken image in production and nothing here.
for dir in public/themes/*/; do
  id=$(basename "$dir")
  missing=$(node --input-type=module -e "
    import { readFileSync, existsSync } from 'node:fs';
    const t = JSON.parse(readFileSync('$dir/theme.json','utf8'));
    const gone = Object.values(t.assets || {}).filter(p => !existsSync('$dir' + p));
    if (gone.length) console.log(gone.join(', '));
  ")
  [ -z "$missing" ] && ok "$id" || bad "$id: missing $missing"
done

# ---------------------------------------------------------------- 4
say "4. No innerHTML on a path that can carry theme or server data"
# The validator keeps markup out of a theme; this keeps the page from
# letting it back in. textContent is the rule.
hits=$(code_grep "innerHTML" src public)
if [ -z "$hits" ]; then ok "none"; else bad "innerHTML found"; echo "$hits"; fi

# ---------------------------------------------------------------- 5
say "5. No build artifacts committed"
# This repo is source. Modules and packs come from releases.
art=$(git ls-files | grep -Ei '\.(wasm|so|zip|pk3|bsp|wad|mdl|spr|tar\.zst)$' || true)
if [ -z "$art" ]; then ok "none"; else bad "artifacts in git"; echo "$art"; fi

# ---------------------------------------------------------------- 6
say "6. The core layer stays pure"
# Anything in src/core that reaches for the DOM, the network or
# storage is in the wrong directory, and is unreachable from a unit
# test. This is the layer rule, enforced rather than documented.
leak=$(code_grep '\b(document|window|fetch|localStorage|caches|navigator)\b' src/core)
if [ -z "$leak" ]; then ok "no DOM or I/O in src/core"; else bad "core reaches outside"; echo "$leak"; fi

# ---------------------------------------------------------------- 7
say "7. Every data-i18n key resolves"
# The page assigns textContent = t(key). A key no table has resolves
# to nothing, so one typo empties a heading and the page still looks
# fine to whoever reads it in the language they added the key to.
if out=$(node scripts/check-i18n-keys.mjs 2>&1); then ok "$out"; else bad "bad i18n keys"; echo "$out"; fi

# ---------------------------------------------------------------- 8
say "8. Every local reference resolves"
# A src pointing at a file that is not there renders a broken-image
# icon and fails nothing. That is how the play page shipped with a
# dead logo.
if out=$(node scripts/check-local-refs.mjs 2>&1); then ok "$out"; else bad "dead local references"; echo "$out"; fi

# ---------------------------------------------------------------- 9
say "9. Shell scripts parse"
for s in scripts/*.sh; do
  bash -n "$s" && ok "$s" || bad "$s"
done

echo
if [ "$fail" -eq 0 ]; then
  printf '\033[32mall gates passed\033[0m\n'
else
  printf '\033[31mgates failed\033[0m\n'
fi
exit "$fail"
