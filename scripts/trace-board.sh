#!/bin/sh
# Traces a circuit board's top copper and pads from a photograph of it, for
# the Hardware panel's drawings of boards.
#
#   scripts/trace-board.sh BOARD [--debug]       e.g. scripts/trace-board.sh nes-cpu-07
#
# Reads scripts/boards/BOARD.json, which names the photograph and says where
# the board is in it, and carries what was measured on it (the places of the
# parts the drawing draws, the marks, holes and small parts; see
# scripts/trace-board.py). Downloads, into
# target/trace-board/:
#   - the photograph, checked against the SHA-256 in the config;
#   - a Python environment with the libraries pinned in
#     scripts/trace-board.requirements.txt (OpenCV, scikit-image, NumPy).
# Then writes web/src/views/traced/BOARD.ts. With --debug it also writes
# target/trace-board/BOARD.png: the photograph with what was traced drawn
# over it, to check a new board's thresholds and regions by eye.
set -eu

if [ $# -lt 1 ]; then
    echo "usage: scripts/trace-board.sh BOARD [--debug]" >&2
    exit 2
fi
board=$1
root=$(cd "$(dirname "$0")/.." && pwd)
config="$root/scripts/boards/$board.json"
work="$root/target/trace-board"
out="$root/web/src/views/traced/$board.ts"
if [ ! -f "$config" ]; then
    echo "trace-board: no config at $config" >&2
    exit 1
fi

. "$root/scripts/board-env.sh"

mkdir -p "$(dirname "$out")"
if [ "${2:-}" = "--debug" ]; then
    "$venv_python" -I "$root/scripts/trace-board.py" "$config" "$photo" "$out" "$work/$board.png"
    echo "trace-board: what was traced is drawn over the photograph in $work/$board.png"
else
    "$venv_python" -I "$root/scripts/trace-board.py" "$config" "$photo" "$out"
fi
