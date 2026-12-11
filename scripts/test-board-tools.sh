#!/bin/sh
# Runs the board toolkit's own tests (scripts/boardtrace/test_*.py) in the
# pinned Python environment that scripts/trace-board.sh uses. They need no
# photograph: they print what they read.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
work="$root/target/trace-board"
pins="$root/scripts/trace-board.requirements.txt"
# The environment alone, without a board's photograph.
if command -v python3 >/dev/null && python3 -c '' 2>/dev/null; then python=python3; else python=python; fi
venv="$work/venv"
if [ -x "$venv/bin/python" ]; then venv_python="$venv/bin/python"; else venv_python="$venv/Scripts/python"; fi
if [ ! -x "$venv_python" ] || ! cmp -s "$pins" "$venv/requirements.txt"; then
    "$python" -m venv "$venv"
    if [ -x "$venv/bin/python" ]; then venv_python="$venv/bin/python"; else venv_python="$venv/Scripts/python"; fi
    "$venv_python" -m pip install --quiet --disable-pip-version-check --no-deps --requirement "$pins"
    cp "$pins" "$venv/requirements.txt"
fi
cd "$root/scripts"
"$venv_python" -B -m unittest discover --start-directory boardtrace --top-level-directory . "$@"
