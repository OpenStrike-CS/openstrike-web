#!/usr/bin/env bash
#
# Point an agent harness at this repo's conventions.
#
#   harness/install.sh [claude|opencode|all]
#
# Writes a pointer to AGENTS.md rather than copying it, so the rules
# have one home and cannot drift between harnesses.
set -uo pipefail
cd "$(dirname "$0")/.."
target="${1:-all}"

link() {
  local dest="$1"
  mkdir -p "$(dirname "$dest")"
  cat > "$dest" <<EOF
# $(basename "$(pwd)")

See [AGENTS.md](../AGENTS.md) for how to work in this repo, and
[ARCHITECTURE.md](../ARCHITECTURE.md) for the layer rule.

Quick loop:

    ./scripts/dev.sh      # see it
    node --test tests/    # fast feedback
    ./scripts/gates.sh    # what CI will say

Do not rename the \`openstrike.*\` storage keys or the \`openstrike_id\` setinfo
key. AGENTS.md explains why.
EOF
  echo "  wrote $dest"
}

case "$target" in
  claude)   link ".claude/CLAUDE.md" ;;
  opencode) link ".opencode/AGENTS.md" ;;
  all)      link ".claude/CLAUDE.md"; link ".opencode/AGENTS.md" ;;
  *) echo "usage: $0 [claude|opencode|all]" >&2; exit 2 ;;
esac
