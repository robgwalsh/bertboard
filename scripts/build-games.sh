#!/usr/bin/env bash
# Builds every game in games/ into tests/roms/games/<name>/, with ld65's
# debug, map and label files and a copy of everything it is built from, so
# each folder can be dropped on the web app like the book's chapters.
#
# A game folder holds one ld65 configuration, named after its main source
# file (gorlorn.cfg, gorlorn.s). A game with art first converts it: its
# art/build.sh runs `nes chr` on its PNGs, so the committed tile files match
# them (CI checks that nothing changed).
#
# Usage: scripts/build-games.sh
#
# Needs ca65 and ld65 from cc65 (https://cc65.github.io/) on PATH, and cargo
# to build the nes command.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out_root="$repo_root/tests/roms/games"

for tool in ca65 ld65; do
  if ! command -v "$tool" >/dev/null; then
    echo "error: $tool not found on PATH; install cc65 from https://cc65.github.io/" >&2
    exit 1
  fi
done

cargo build --release --quiet --manifest-path "$repo_root/Cargo.toml" -p nes-cli
NES="$repo_root/target/release/nes"
export NES

for game in "$repo_root"/games/*/; do
  game="${game%/}"
  name="$(basename "$game")"

  if [[ -f "$game/art/build.sh" ]]; then
    bash "$game/art/build.sh"
  fi

  configs=("$game"/*.cfg)
  if [[ ${#configs[@]} -ne 1 || ! -f "${configs[0]}" ]]; then
    echo "error: expected exactly one .cfg in $game" >&2
    exit 1
  fi
  program="$(basename "${configs[0]}" .cfg)"

  out="$out_root/$name"
  mkdir -p "$out"
  (
    cd "$game"
    ca65 "$program.s" -g -o "$out/$program.o"
    ld65 -o "$out/$program.nes" -C "$program.cfg" "$out/$program.o" \
      -m "$out/$program.map.txt" -Ln "$out/$program.labels.txt" \
      --dbgfile "$out/$program.dbg"
  )
  rm "$out/$program.o"
  for source in "$game"/*.s "$game"/*.inc "$game"/*.cfg "$game"/*.chr "$game"/*.nam; do
    if [[ -f "$source" ]]; then
      cp "$source" "$out/"
    fi
  done
  echo "built $name/$program.nes"
done
