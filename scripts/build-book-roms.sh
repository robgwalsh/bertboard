#!/usr/bin/env bash
# Builds every chapter of Tony Cruise's "Classic Game Programming on the NES"
# companion code into tests/roms/book/CHxx/, with the same ca65/ld65 commands
# as each chapter's compile.sh. Nothing is written into the book's repository.
#
# Each output folder holds the ROM, ld65's debug, map and label files, and a
# copy of everything the chapter is built from (assembly sources, linker
# config, tiles and samples), so it can be dropped on the web app as one
# folder to step through the book's code, or to edit and rebuild it there.
#
# Usage: scripts/build-book-roms.sh [path/to/ProgrammingGamesForTheNES]
#
# The default path is a clone next to this repository, named
# programminggamesforthenes. Needs ca65 and ld65 from cc65
# (https://cc65.github.io/) on PATH.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
book="${1:-$repo_root/../programminggamesforthenes}"
out_root="$repo_root/tests/roms/book"

for tool in ca65 ld65; do
  if ! command -v "$tool" >/dev/null; then
    echo "error: $tool not found on PATH; install cc65 from https://cc65.github.io/" >&2
    exit 1
  fi
done
if [[ ! -d "$book" ]]; then
  echo "error: no book source at $book" >&2
  exit 1
fi

for chapter in "$book"/CH*/; do
  chapter="${chapter%/}"
  name="$(basename "$chapter")"

  # Each chapter has one linker config, named after its main source file:
  # example.cfg in CH05, megablast.cfg from CH06 on.
  configs=("$chapter"/*.cfg)
  if [[ ${#configs[@]} -ne 1 || ! -f "${configs[0]}" ]]; then
    echo "error: expected exactly one .cfg in $chapter" >&2
    exit 1
  fi
  program="$(basename "${configs[0]}" .cfg)"

  out="$out_root/$name"
  mkdir -p "$out"
  # Assemble from inside the chapter so its .include and .incbin paths resolve.
  (
    cd "$chapter"
    ca65 "$program.s" -g -o "$out/$program.o"
    ld65 -o "$out/$program.nes" -C "$program.cfg" "$out/$program.o" \
      -m "$out/$program.map.txt" -Ln "$out/$program.labels.txt" \
      --dbgfile "$out/$program.dbg"
  )
  rm "$out/$program.o"
  for source in "$chapter"/*.s "$chapter"/*.cfg "$chapter"/*.chr "$chapter"/*.dmc; do
    if [[ -f "$source" ]]; then
      cp "$source" "$out/"
    fi
  done
  echo "built $name/$program.nes"
done
