#!/bin/sh
# Traces a chip's metal from its reconstructed masks, for the Hardware
# panel's drawings of the chips' dies.
#
#   scripts/trace-die.sh DIE [--debug]       e.g. scripts/trace-die.sh rp2a03g
#
# Reads scripts/dies/DIE.json, which names the masks and where the bond pads
# are, downloads the masks into target/trace-die/ (each checked against its
# SHA-256) and writes web/src/views/traced/dies/DIE.ts, every point in the
# mask's pixels. It fails if the outlines are not as the mask has them. With
# --debug it also draws the metal it read to target/trace-die/DIE.png. Uses
# the Python environment of scripts/trace-board.sh.
set -eu

if [ $# -lt 1 ]; then
    echo "usage: scripts/trace-die.sh DIE [--debug]" >&2
    exit 2
fi
die=$1
root=$(cd "$(dirname "$0")/.." && pwd)
config="$root/scripts/dies/$die.json"
sources="$root/target/trace-die"
out="$root/web/src/views/traced/dies/$die.ts"
if [ ! -f "$config" ]; then
    echo "trace-die: no config at $config" >&2
    exit 1
fi

work="$root/target/trace-board"
. "$root/scripts/board-venv.sh"

mkdir -p "$sources" "$(dirname "$out")"
# Each mask's sum and address, a line each.
"$python" -c 'import json, sys
config = json.load(open(sys.argv[1], encoding="utf-8"))
for mask in [config["mask"], *(corner["mask"] for corner in config.get("corners", []))]:
    print(mask["sha256"], mask["url"])' "$config" | tr -d '\r' | while read -r sum url; do
    file="$sources/$sum.png"
    if [ ! -f "$file" ]; then
        curl --fail --silent --show-error --location --retry 3 --output "$file.part" "$url"
        echo "$sum  $file.part" | sha256sum --check --status || {
            echo "trace-die: $url is not the mask expected" >&2
            rm -f "$file.part"
            exit 1
        }
        mv "$file.part" "$file"
    fi
done

if [ "${2:-}" = "--debug" ]; then
    "$venv_python" -I "$root/scripts/trace-die.py" "$config" "$sources" "$out" "$sources/$die.png"
    echo "trace-die: the metal it read is drawn in $sources/$die.png"
else
    "$venv_python" -I "$root/scripts/trace-die.py" "$config" "$sources" "$out"
fi
