#!/bin/sh
# Downloads OpenTendo's board file (the NES-CPU-11, reverse-engineered by
# Redherring32 and others, under the TAPR Open Hardware License) into
# target/netlist/, where web/src/views/netlist/opentendo.test.ts compares our
# netlist of the NES-CPU-07 with it. It is never committed.
#
#   scripts/fetch-netlist.sh && cd web && pnpm vitest run src/views/netlist
set -eu

commit=3bd0b0be5c9ed6fc6a36d9e458bc58d9976b2009
sha256=9cce8323c9c18f0c583f99d1e07d7650f85858ca2599cbf52b2c75f384e8224a

root=$(cd "$(dirname "$0")/.." && pwd)
out="$root/target/netlist/Motherboard.kicad_pcb"
if [ ! -f "$out" ]; then
    mkdir -p "$(dirname "$out")"
    curl --fail --silent --show-error --location --retry 3 --output "$out.part" \
        "https://raw.githubusercontent.com/Redherring32/OpenTendo/$commit/Board%20Files/Motherboard.kicad_pcb"
    echo "$sha256  $out.part" | sha256sum --check --status || {
        echo "fetch-netlist: the board file is not the one expected" >&2
        rm -f "$out.part"
        exit 1
    }
    mv "$out.part" "$out"
fi
echo "fetch-netlist: $out"
