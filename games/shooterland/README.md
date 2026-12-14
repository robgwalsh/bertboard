# Shooterland

An NES port of *Shooterland* (2006, 9 Minute Productions), by way of its
TypeScript rebuild, the [`shooterland`](https://www.npmjs.com/package/shooterland)
package. Mary's bar under the board and Poindexter's beside it fire food into
a 13×13 field of enemies; three or more of the same food side by side clear,
taking the enemies beside them along. Rosco the raccoon walks out to the
piggy bank and back, taking money each time: the level is lost when the bank
goes below zero, and won when no enemy is left.

Open it from the web app's Play dialog, or build it:

```sh
ca65 shooterland.s -g -o shooterland.o
ld65 -o shooterland.nes -C shooterland.cfg shooterland.o
```

`scripts/build-games.sh` builds it into `tests/roms/games/shooterland/`,
with the debug and label files the tests and the web app's tracing use.

## Controls

| Button | |
|---|---|
| D-pad | Move the cursor; both bars follow it |
| A | Fire every lane |
| B | Open the store; in it, go back |
| Up, Down (store) | Choose an item; Left and Right set how many bombs |
| A (store) | Buy it, then pick the lane to load it into |
| Start | Pause: what kills each enemy, and Resume, Retry or Quit |
| Select (map) | Preview the level's board |
| Start (map) | The file's statistics |
| Select (files) | Delete a file, after a yes |

## What carries over

The rules are the package's simulation (`GameSession`), ported line by line
to 6502 assembly (`sim.s`, `shots.s`, `match.s`, `rosco.s`, `rng.s`): the
same state, the same decisions in the same order, and the same random
numbers (Mulberry32, with JavaScript's float rounding reproduced in integer
form). A tick is a frame, at 60 a second, as in the original.

That makes the package an exact oracle. `web/src/games/shooterland/oracle.test.ts`
builds the ROM, plays levels in the emulator with a button masher and with a
bot that aims for combos and spends its money in the store, and after every
tick runs the package's `GameSession` with the command the ROM's sim took,
checking that the board, the destroy animations, the ammunition, the shots,
the money, Rosco and the outcome are identical. The ROM keeps its sim state
in the cartridge's battery-backed RAM so the test can read it. The test also
checks that every tick fits its frame.

The levels (worlds 1 to 5 and the 13 finished levels of world 6), their
intro messages, times to beat and the map's level spots are converted from
the package's data by `levels.ts` and `map.ts` in
`web/src/games/shooterland/`; Vitest checks the committed `levels.s` and
`map.s` are what they generate.

## How it fits the NES

- **The screen.** The board is 208×208 pixels, each cell 16×16 and lined up
  with the PPU's attribute grid, so each cell picks its own palette. Each
  bar is a row (Mary's, under the board) or column (Poindexter's, beside
  it) of 16×16 slots, one per lane, holding the item that lane fires next,
  as the original drew them by its bars, framed by a ring of sprites. The
  HUD column at the right lists only what the level has: a row per lane
  (the item after), a row per kind of enemy with its count, then Rosco's
  walk from his stump down to the piggy bank, with the countdown to his
  next speed-up. Opening the store turns the column into the store's list.
- **Colour.** All of a world's pieces share four background palettes of
  three colours. The enemies anchor them (Crony and Fatty yellow, Crazy
  green, Fangie red and white, Skully and every block, ramp, mine, weight
  and the bomb in a grey ramp), and each world's six thingies take the
  remaining slots, told apart by colour and shape. The art in `art/` was
  converted from the original's sheets at 16×16 by a one-off script, with
  the bomb, the blocks, the font and the symbols drawn by hand.
- **Drawing.** The sim marks the cells it changes; the frame loop queues
  those cells' tiles and attribute bytes for the NMI, which writes as many
  as vertical blank has time for and leaves the rest for the next frame.
  Shots are background tiles, so a volley of six never meets the eight
  sprites a line.
- **Time.** The worst ticks (a shot landing, combos found, a group cleared)
  were too slow at first. Combos are found with one labelling pass over the
  board in place of a flood fill from every thingy; destroy animations are a
  list; enemies are recounted only when one leaves the board; random items
  are drawn ahead a frame at a time, as they depend only on the seed; and
  multiplying uses quarter-square tables. On a tick that looks for combos the
  picture waits a frame, so the sim never does.
- **Music.** `music.ts` arranges the original's MIDI files for the APU as
  `music.config.ts` says (which tracks each channel plays, in which octave,
  with which instrument), and `music_engine.s` plays them. Sound effects
  take a channel from the music while they play.
- **Saves.** Three files in battery-backed RAM, each behind a signature, a
  version and a checksum: the map's position, every level's best time (the
  star is a best time within the time to beat), and the totals the
  statistics page shows, including the original's SL Rating.
- **Title.** The painting recomposed for 256x240 (the pieces moved to stand
  on grass, Rosco moved in from the edge) and redrawn for the NES's colours:
  a backdrop and four palettes, the lettering drawn anew, every piece
  outlined. A full picture has more different tiles than a pattern table
  holds, so it is drawn in four bands of 8 rows (`art/title1-4.png`), each
  with its own 4 KB of tiles, and the MMC3's scanline IRQ switches the
  background's banks between bands in the horizontal blank
  (`nes-trace`'s `shooterland_bands` test holds those writes to their dots).
  64 sprites (`art/title-sprites.png`) add the colours the background's
  palettes cannot: eyes, Rosco's muzzle, his tail's rings.

Dropped from the original: the painted backdrops behind the board, the
map's painting (the map is drawn), the variable-width fonts, the longer
animations, the map's sliding sign, and the mouse.
