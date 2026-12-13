#!/bin/sh
# A board's paint: its owner's corrections to how the tracer reads its
# photograph, made in an image editor (scripts/boards/BOARD.paint.png; see
# scripts/boards/README.md).
#
#   scripts/paint-board.sh BOARD export
#   scripts/paint-board.sh BOARD accept
#   scripts/paint-board.sh BOARD sheet
#
# export writes to target/trace-board/paint/BOARD/ the photograph
# (photo.png) and the tracer's reading of it (reading.png), the same size, in
# three flat colours: bare board, copper and metal. Paint on reading.png in
# those colours, with the photograph on a layer under it. accept keeps what
# was painted in BOARD.paint.png. sheet writes sheet-N.png there, a row for
# every painted place: the photograph, the tracing without the paint, and
# with it. Then review the board.
set -eu

if [ $# -ne 2 ]; then
    echo "usage: scripts/paint-board.sh BOARD export|accept|sheet" >&2
    exit 2
fi
board=$1
root=$(cd "$(dirname "$0")/.." && pwd)
config="$root/scripts/boards/$board.json"
work="$root/target/trace-board"
if [ ! -f "$config" ]; then
    echo "paint-board: no config at $config" >&2
    exit 1
fi
. "$root/scripts/board-env.sh"

"$venv_python" -I "$root/scripts/paint-board.py" "$2" "$config" "$photo" "$work/paint/$board"
