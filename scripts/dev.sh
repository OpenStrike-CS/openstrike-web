#!/usr/bin/env bash
#
# The development server.
#
#   scripts/dev.sh [--port 8080] [--theme default]
#
# One command, no dependencies to install, and nothing heavy. It serves
# public/ and answers the API with canned JSON from scripts/mock/.
#
# What it deliberately does NOT need:
#
#   - a game server. The site renders without one; the servers it shows
#     come from the mock.
#   - the content pack. Hundreds of MB that only the in-browser client
#     needs. The landing, the themes and the whole UI work without it,
#     which is the point: someone fixing a button should not download
#     a game first.
#
# So the parts of the site that need the engine will not start here.
# That is the trade, and it is the right one for a first contribution.
set -uo pipefail

PORT=8080
THEME=default
while [ $# -gt 0 ]; do
  case "$1" in
    --port)  PORT="$2"; shift 2 ;;
    --theme) THEME="$2"; shift 2 ;;
    -h|--help) sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

here=$(cd "$(dirname "$0")/.." && pwd)
[ -d "$here/public/themes/$THEME" ] || {
  echo "no such theme: $THEME" >&2
  echo "have: $(ls "$here/public/themes" | tr '\n' ' ')" >&2
  exit 2
}

command -v python3 >/dev/null || { echo "python3 is required" >&2; exit 1; }

echo "OpenStrike web, development"
echo "  http://localhost:$PORT"
echo "  theme: $THEME"
echo "  api:   mocked from scripts/mock/"
echo
echo "No game server and no content pack are involved. Ctrl-C to stop."
echo

OSK_ROOT="$here" OSK_THEME="$THEME" python3 -I "$here/scripts/dev_server.py" "$PORT"
