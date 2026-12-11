#!/usr/bin/env bash
# Converts Gorlorn's art (the indexed PNGs beside this script, palette
# entries 0-3) into the tile and map files the game includes. The outputs are
# committed, so the game builds without this step (in the browser, too); run
# it after editing a PNG.
#
# Usage: games/gorlorn/art/build.sh
#
# Runs `nes chr` from $NES if set, else `nes` from PATH; scripts/build-games.sh
# sets NES to the one it has just built.
set -euo pipefail

art="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
game="$(dirname "$art")"
nes="${NES:-nes}"

# Background tiles. world: grid and stars, $00-$7F. font: $80-$AF in both text
# banks. hud: $B0 on in the game's text bank. logo: $B0 on in the menu's.
# death: $00 on, in place of world while the screen is dark.
"$nes" chr "$art/world.png" -o "$game/world.chr"
"$nes" chr "$art/font.png" -o "$game/font.chr"
"$nes" chr "$art/hud.png" -o "$game/hud.chr"
"$nes" chr "$art/logo.png" -o "$game/logo.chr" --map "$game/logo.nam" --base 176
"$nes" chr "$art/death.png" -o "$game/death.chr" --map "$game/death.nam" --base 0

# Sprite tiles.
"$nes" chr "$art/sprites.png" -o "$game/sprites.chr"
