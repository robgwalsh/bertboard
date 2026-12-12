#!/bin/sh
# Runs the board toolkit's own tests (scripts/boardtrace/test_*.py) in the
# pinned Python environment that scripts/trace-board.sh uses. They need no
# photograph: they print what they read.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
work="$root/target/trace-board"
. "$root/scripts/board-venv.sh"
cd "$root/scripts"
"$venv_python" -B -m unittest discover --start-directory boardtrace --top-level-directory . "$@"
