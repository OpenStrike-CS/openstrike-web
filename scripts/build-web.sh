#!/usr/bin/env bash
# Assembles the deployable web root: the static site (public/) plus the
# ES modules the landing and play pages import at runtime (src/). The
# API serves these from two mounts; a static host needs them under one
# root, with src/ at /src so the import paths resolve.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/dist}"
rm -rf "$OUT"; mkdir -p "$OUT"
cp -R "$ROOT/public/." "$OUT/"
mkdir -p "$OUT/src"; cp -R "$ROOT/src/." "$OUT/src/"
find "$OUT" -name ".DS_Store" -delete
# The 296 MB game bundle and any engine binary belong to the client
# release, never the web deploy. Fail loudly if one leaked in.
if find "$OUT" \( -iname "gamedata*" -o -name "*.wasm" -o -name "*.pk3" \) | grep -q .; then
  echo "build-web: refusing to ship engine/game assets in the web bundle" >&2
  find "$OUT" \( -iname "gamedata*" -o -name "*.wasm" -o -name "*.pk3" \) >&2
  exit 1
fi
echo "build-web: $OUT ($(du -sh "$OUT" | cut -f1))"
