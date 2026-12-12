#!/bin/sh
# Compares the web app's drawing of a board with its photograph, to review the
# drawing round by round until it matches: the NES-CPU-07 as the Hardware
# panel draws it, any other board as TracedArt draws it alone.
#
#   scripts/review-board.sh BOARD [--accept]      e.g. scripts/review-board.sh nes-cpu-07
#   scripts/review-board.sh all                   every board with a config, one after another
#
# Traces the board again (scripts/trace-board.sh), snapshots the drawing as
# the web app draws it (web/src/views/board-snapshot.test.ts), then scales the
# photograph into the drawing's frame by the drawing's own scale and writes,
# in target/trace-board/review/BOARD/: the two side by side and blended, the
# copper and the printing compared, the worst tiles, a report of the scores
# and a history of them (see scripts/review-board.py). Renders the drawing with a headless
# Chrome, or $BROWSER.
#
# Fails if the board scores lower than its accepted scores in
# scripts/boards/scores.json; --accept makes this review's scores the
# accepted ones (a new board's first, a better score, or a fall that was
# looked at and is right).
set -eu

if [ $# -lt 1 ] || [ $# -gt 2 ] || { [ $# -eq 2 ] && [ "$2" != "--accept" ]; }; then
    echo "usage: scripts/review-board.sh BOARD [--accept] | all" >&2
    exit 2
fi
board=$1
root=$(cd "$(dirname "$0")/.." && pwd)
if [ "$board" = all ]; then
    failed=0
    for each in "$root"/scripts/boards/*.json; do
        case $each in *.labels.json | */scores.json) continue ;; esac
        "$0" "$(basename "$each" .json)" || failed=1
    done
    exit $failed
fi
"$root/scripts/trace-board.sh" "$board"

config="$root/scripts/boards/$board.json"
work="$root/target/trace-board"
. "$root/scripts/board-env.sh"

out="$work/review/$board"
mkdir -p "$out"
(cd "$root/web" && BOARD_SNAPSHOT="$out/snapshot.json" BOARD_NAME="$board" pnpm exec vitest run src/views/board-snapshot.test.ts >/dev/null)
"$venv_python" -I "$root/scripts/review-board.py" "$config" "$photo" "$out/snapshot.json" \
    "$root/web/src/styles.css" "$out" "$root/scripts/boards/scores.json" ${2:+"$2"} || status=$?
echo "review-board: see $out/report.md, side.png, copper.png and tiles/"
exit "${status:-0}"
