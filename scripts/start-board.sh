#!/bin/sh
# Starts a new board: fetches its photograph, measures it, and writes
# scripts/boards/BOARD.json for scripts/trace-board.sh to trace.
#
#   scripts/start-board.sh BOARD PAGE [--url URL --author NAME --licence TEXT]
#   scripts/start-board.sh BOARD
#
#   e.g. scripts/start-board.sh nes-joint-01 \
#            https://commons.wikimedia.org/wiki/File:Nintendo-NES-Famicom-Pin-Adapter.jpg
#
# PAGE is the photograph's page. A Wikimedia Commons file's address, author
# and licence are read from Commons; for any other page give all three. The
# config starts with what the photograph shows by itself (see
# scripts/boardtrace/start.py): the turn that sets the board square, its
# box, the photograph's scale and the colours of its copper, solder and
# printing. It never overwrites a config. What to do next is in
# scripts/boards/README.md.
#
# With BOARD alone, for a board that has a config: prints the same
# measurements of its photograph, set square as the config now says, and
# writes nothing. Copy what is wanted into the config.
set -eu

if [ $# -lt 1 ]; then
    echo "usage: scripts/start-board.sh BOARD [PAGE [--url URL --author NAME --licence TEXT]]" >&2
    exit 2
fi
board=$1
root=$(cd "$(dirname "$0")/.." && pwd)
work="$root/target/trace-board"
config="$root/scripts/boards/$board.json"
if [ $# -eq 1 ]; then
    if [ ! -f "$config" ]; then
        echo "start-board: no config at $config; give the photograph's page to start one" >&2
        exit 1
    fi
    . "$root/scripts/board-env.sh"
    exec "$venv_python" -I "$root/scripts/start-board.py" measure "$config" "$photo"
fi
page=$2
shift 2
. "$root/scripts/board-venv.sh"
"$venv_python" -I "$root/scripts/start-board.py" "$board" "$page" "$config" "$work" "$@"
