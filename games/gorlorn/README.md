# Gorlorn

An NES port of [Gorlorn](https://github.com/robgwalsh/gorlorn), a browser
arcade shooter: slide the hero along the floor of a synthwave grid, firing
upward, as enemies drop in and bounce around the screen. A kill
bursts into three combo bullets, which can kill again and burst again; each
link of the chain is worth twice the last, and a long chain drops a heart.

Open it from the web app's Game Browser, or build it:

```sh
ca65 gorlorn.s -g -o gorlorn.o
ld65 -o gorlorn.nes -C gorlorn.cfg gorlorn.o
```

`scripts/build-games.sh` builds it into `tests/roms/games/gorlorn/`, with
the debug and label files the tests and the web app's tracing use.

## Controls

| Button | |
|---|---|
| Left, Right | Move |
| A | Fire; hold it to keep firing |
| Up, Down, Select | Choose on the menu |
| A, Start | Pick a choice; play again after dying |
| B, A, Start | Leave the statistics and about pages |
| Start | Back to the menu during play (as Escape did) |

## How it fits the NES

The original ran on an 800×600 canvas. Here every size and speed is scaled
to 256×240 (x by 0.32, y by 0.40) and counted per frame at 60 frames a
second, so the game plays at the same pace. Where the NES needed something
else, the port does this:

- **The grid.** The floor's fan of lines slides sideways forever. The NES
  cannot draw lines, so the floor is cut into 26 bands of 3 to 8 scanlines,
  each showing a row of upright bars spaced for its depth. The cartridge's
  MMC3 raises an IRQ at each band, which sets that band's scroll, so the
  bars of each band move in proportion to their spacing and together make
  stair-stepped lines that slide like the original's (`raster.s`). The same
  splits slide the grid away for the statistics and about pages, and make
  the sky drift.
- **Sprites.** The NES shows 64 sprites, 8 to a line, and a long chain needs
  far more than that on the field: up to 32 enemies, 48 bullets, 2 hearts
  and 2 points popups. See [Past 64 sprites](#past-64-sprites).
- **Statistics.** The original kept them in the browser; here the
  cartridge's battery-backed RAM keeps them (`stats.s`), behind a signature
  and a checksum.
- **Firing.** The original's hero fired on its own; here it fires while A
  is held, at the original's rate (`hero.s`).
- **Sound.** The original is silent; this version adds a few effects
  (`sound.s`).
- **Left out.** The on-screen touch buttons, and Quit, which did nothing on
  the web either.

## Past 64 sprites

A kill bursts into three bullets, so a chain only keeps going when the field
is crowded. What the port does to make room, in the order it matters:

- **8×16 sprites** (`sprites.s`). An enemy or the hero is two OAM entries
  instead of four. Every sprite number is odd, which keeps all sprite
  fetches in the pattern table at `$1000`, so the MMC3 still counts one
  line per line.
- **A second set of sprites below the horizon** (`raster.s`, "The sprite
  swap"). Where the sky meets the grid the picture is switched off for six
  lines, a second sprite DMA sends another 64 sprites, and the picture comes
  back: 128 sprites a frame, 64 above the horizon and 64 below. With the
  picture off the PPU shows whatever palette entry its address register
  points at, so those lines are drawn as the grid's bright first line and
  nothing looks missing. A sprite that crosses the bar is in both sets,
  but the bar's lines cut through it, so the swap is only made while the
  field wants more than 64 sprites (`swap_decide`); the rest of the time
  the horizon is the grid's own thin line, under one set of sprites.
  The picture has to go off within 7 CPU cycles of the right moment, or
  real hardware can corrupt its sprites, and an IRQ alone is up to 7 cycles
  late; so one IRQ arms a second and then runs only 2-cycle NOPs, and the
  second arrives within a cycle of the same moment every frame.
- **Flicker rather than loss.** Each frame starts filling its sprite pages 7
  entries further on, so the sprites dropped on a crowded line are
  different ones every frame. Over 24 bullets, the even and odd bullets are
  drawn on alternate frames: a field of twinkling stars, for half the
  sprites.
- **A grid for collisions** (`enemies.s`). Testing 48 bullets against 32
  enemies is 1,536 tests a frame, most of a frame's time. Each enemy writes
  its number into the 16-pixel cells around it, and a bullet tests only the
  enemy named in its own cell. Enemies write their cells on alternate
  frames, and an eighth of the grid is cleared each frame.
- **Tables over arithmetic.** A bullet's velocity comes from a 256-angle
  table built at power-on (`bullets.s`); free bullets are a stack, so firing
  never searches; the grid's bands below the horizon are planned by
  straight-line code with each band's numbers assembled in, and only when
  something has changed are their fixed parts rewritten (`rest_plan`); the
  palette is faded only on frames when a level changed; hiding the unused
  sprites is 128 stores in a row, not a loop.
- **Work RAM on the cartridge.** The console's 2 KB cannot hold four sprite
  pages and the field's tables, so they live in the cartridge's 8 KB beside
  the saved statistics (`gorlorn.cfg`'s `WORK`).

What it costs: the IRQ handlers that count cycles (`TIMED` segment) must not
move across a page boundary, which the assembler checks, and their delays
are held to the PPU's windows by `crates/nes-trace/tests/gorlorn_raster.rs`,
which reads every mid-frame write's dot from a trace. Emulators, this one
included, do not model the sprite corruption the timing avoids, so the swap
has not been proven on a console. With all
32 enemies and most of the bullets on the field at once a frame can run
over, and the game slows for a moment as arcade shooters do; the picture
stays whole, because a late frame shows the last one again.

## Files

| File | |
|---|---|
| `gorlorn.s` | The header, start-up, the frame loop and the NMI; includes the rest |
| `nes.inc` | Hardware and MMC3 register names |
| `raster.s` | The grid's bands, the raster table, the IRQ handlers and the sprite swap |
| `video.s`, `text.s` | Nametable writes, palettes and fades, text and numbers |
| `screens.s` | The menu, the summoning, play, death and the pages |
| `hero.s`, `bullets.s`, `enemies.s`, `hearts.s`, `popups.s` | The things on the field |
| `hud.s`, `sprites.s` | The score and health bar; building each frame's sprites |
| `math.s`, `stats.s`, `sound.s` | Random numbers, sines and decimal counters; the saved statistics; sound effects |
| `gorlorn.cfg` | The memory map: 32 KB of program, 16 KB of tiles, 8 KB of cartridge RAM (saved statistics, then work RAM) |
| `art/` | The tiles as indexed PNGs, and `build.sh`, which converts them to the `.chr` (tiles) and `.nam` (nametable map) files with `nes chr` |
| `game.json`, `screenshot.png` | The web app's Game Library entry |

The logo and the death text were converted from the original's images; the
sprites, font and grid were drawn for this version.
