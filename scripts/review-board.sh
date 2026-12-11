#!/bin/sh
# Compares the web app's drawing of a board with its photograph, to review the
# drawing round by round until it matches: the NES-CPU-07 as the Hardware
# panel draws it, any other board as TracedArt draws it alone.
#
#   scripts/review-board.sh BOARD       e.g. scripts/review-board.sh nes-cpu-07
#
# Traces the board again (scripts/trace-board.sh), snapshots the drawing as
# the web app draws it (web/src/views/board-snapshot.test.ts), then scales the
# photograph into the drawing's frame by the drawing's own scale and writes,
# in target/trace-board/review/BOARD/: the two side by side and blended, the
# copper and the printing compared, the worst tiles, a report of the scores
# and a history of them (see scripts/review-board.py). Renders the drawing with a headless
# Chromium-based browser: Edge or Chrome where installed, or $BROWSER.
set -eu

if [ $# -ne 1 ]; then
    echo "usage: scripts/review-board.sh BOARD" >&2
    exit 2
fi
board=$1
root=$(cd "$(dirname "$0")/.." && pwd)
"$root/scripts/trace-board.sh" "$board"

config="$root/scripts/boards/$board.json"
work="$root/target/trace-board"
. "$root/scripts/board-env.sh"

out="$work/review/$board"
mkdir -p "$out"
(cd "$root/web" && BOARD_SNAPSHOT="$out/snapshot.json" BOARD_NAME="$board" pnpm exec vitest run src/views/board-snapshot.test.ts >/dev/null)
"$venv_python" -I "$root/scripts/review-board.py" "$config" "$photo" "$out/snapshot.json" \
    "$root/web/src/styles.css" "$out"
echo "review-board: see $out/report.md, side.png, copper.png and tiles/"
