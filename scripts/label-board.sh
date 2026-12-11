#!/bin/sh
# Proposes the printed labels of a board's photograph, and accepts them once
# reviewed, for scripts/trace-board.sh to fit to the printing.
#
#   scripts/label-board.sh BOARD propose     e.g. scripts/label-board.sh nes-cpu-07 propose
#   scripts/label-board.sh BOARD accept
#
# propose finds every printed word, reads it with OCR (RapidOCR, pinned in
# scripts/trace-board.requirements.txt) and writes
# target/trace-board/labels/BOARD/labels.draft.json with contact sheets
# (labels-N.png) of each word beside the text proposed. Edit the draft as the
# sheets show (see scripts/boards/README.md), then accept writes it to
# scripts/boards/BOARD.labels.json.
set -eu

if [ $# -ne 2 ]; then
    echo "usage: scripts/label-board.sh BOARD propose|accept" >&2
    exit 2
fi
board=$1
root=$(cd "$(dirname "$0")/.." && pwd)
config="$root/scripts/boards/$board.json"
work="$root/target/trace-board"
if [ ! -f "$config" ]; then
    echo "label-board: no config at $config" >&2
    exit 1
fi
. "$root/scripts/board-env.sh"

labels="$work/labels/$board"
case $2 in
    propose) "$venv_python" -I "$root/scripts/label-board.py" propose "$config" "$photo" "$labels" ;;
    accept) "$venv_python" -I "$root/scripts/label-board.py" accept "$config" "$labels" ;;
    *) echo "usage: scripts/label-board.sh BOARD propose|accept" >&2; exit 2 ;;
esac
