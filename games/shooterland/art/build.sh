#!/usr/bin/env bash
# Converts Shooterland's art (the indexed PNGs beside this script, palette
# entries 0-3) into the tile and map files the game includes. The outputs are
# committed, so the game builds without this step (in the browser, too); run
# it after editing a PNG.
#
# Usage: games/shooterland/art/build.sh
#
# Runs `nes chr` from $NES if set, else `nes` from PATH; scripts/build-games.sh
# sets NES to the one it has just built.
set -euo pipefail

art="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
game="$(dirname "$art")"
nes="${NES:-nes}"

# Background tiles. common: the font, symbols, frames and the shared 16x16
# pieces, $80-$FF in every screen. pieces1-6: each world's board pieces in two
# frames, $00-$7F in play. map: the map's spots, path and the preview's
# little pieces, $00-$7F on the map. title1-4: the title picture in four
# bands of 8 rows, each $00-$FF in its own 4 KB (the title switches the
# background's banks between bands, so every tile can be its own).
"$nes" chr "$art/common.png" -o "$game/common.chr"
for world in 1 2 3 4 5 6; do
  "$nes" chr "$art/pieces$world.png" -o "$game/pieces$world.chr"
done
"$nes" chr "$art/map.png" -o "$game/map.chr"
for band in 1 2 3 4; do
  "$nes" chr "$art/title$band.png" -o "$game/title$band.chr" --map "$game/title$band.nam" --base 0
done

# Sprite tiles.
"$nes" chr "$art/sprites.png" -o "$game/sprites.chr"
"$nes" chr "$art/title-sprites.png" -o "$game/title-sprites.chr"
