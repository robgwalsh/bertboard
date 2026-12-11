/**
 * The case study of Gorlorn's sprite engine. Its numbers are the ones in
 * `games/gorlorn/` (the caps, lines and delays in its sources) and the ones
 * measured from it: the dots from `crates/nes-trace/tests/gorlorn_raster.rs`,
 * the instruction counts from profiling the ROM in this emulator.
 */

import { NESDEV } from "../boards/sources";
import type { CaseStudy } from "./types";

export const GORLORN_STUDY: CaseStudy = {
  id: "gorlorn",
  title: "128 sprites: how Gorlorn fills the screen",
  summary:
    "A second set of sprites loaded halfway down the picture, an IRQ timed to one cycle, and where the frame's time went.",
  game: "gorlorn",
  frame: [
    {
      from: 0,
      to: 111,
      label: "The sky",
      note: "The first 64 sprites, sent to the PPU during vertical blank as usual.",
      tone: "sky",
    },
    {
      from: 111,
      to: 117,
      label: "The bar",
      note: "On a crowded frame the picture is off here. A second sprite DMA runs under these six lines: one black, then five in one palette colour.",
      tone: "bar",
    },
    {
      from: 117,
      to: 240,
      label: "The grid",
      note: "Another 64 sprites. The first line has none: the PPU picks a line's sprites during the line before.",
      tone: "grid",
    },
  ],
  sections: [
    {
      id: "problem",
      title: "The problem",
      paragraphs: [
        "Gorlorn is about chains. A bullet that kills an enemy bursts into three more, each of which can kill and burst again, and every link is worth twice the last. A burst only finds another enemy when the field is crowded, so the game gets better the more it can put on screen.",
        "The PPU's sprite memory (OAM) holds 64 sprites and it draws 8 on a line. The first version of this port used 8×8 sprites, four to an enemy, and so stopped at 8 enemies and 14 bullets. Once 8 enemies were out, no more could arrive however long a game went on.",
        "It now holds 32 enemies and 48 bullets, with the hero, two hearts and two score popups: well over 100 sprites wanted at once, on a machine with room for 64.",
      ],
    },
    {
      id: "tall",
      title: "Half the sprites: 8×16",
      paragraphs: [
        "One bit of the PPU's control register makes every sprite 8×16: two tiles, one above the other, from one OAM entry. A 16×16 enemy is then two entries, not four.",
        "In this mode the low bit of a sprite's tile number chooses its pattern table. The cartridge's MMC3 counts scanlines by watching the PPU's address line A12 rise once a line, which it does when the background's tiles are in one table and the sprites' in the other. So every sprite number in the game is odd, which keeps all the sprites in the table at $1000, and the counter keeps counting.",
        "A bullet is 8 pixels square and uses only the upper tile of its sprite; the lower is blank.",
      ],
    },
    {
      id: "swap",
      title: "A second set at the horizon",
      paragraphs: [
        "32 enemies are still 64 entries, the whole of OAM, before a single bullet. But the picture has a natural seam: the horizon, where the starry sky meets the grid. The game treats the two as separate pictures, each with its own 64 sprites.",
        "OAM cannot be written while the PPU is drawing, because the PPU is reading it on every line. So at the horizon the game switches the picture off, sends a whole new OAM with the same DMA it uses in vertical blank, and switches the picture back on. The DMA takes 513 or 514 CPU cycles, and a scanline lasts under 114, so that is four and a half lines of nothing; with the time to get in and out, six lines.",
        "Commercial games sent OAM in mid-frame too: the NESdev wiki lists Stunt Kids, for its split-screen play, and Daydreamin' Davey, for a status bar made of sprites below a split.",
        "Each frame the game builds two pages of sprites. A sprite above the bar goes in the first, one below it in the second, and one that crosses the bar in both, so an enemy bounces through the horizon without a gap. The pages are double-buffered, as the table of scroll splits is: the frame loop fills one pair while the other is on screen, and the two change over together in vertical blank only when a frame is complete.",
      ],
    },
    {
      id: "seam",
      title: "Hiding six missing lines",
      paragraphs: [
        "With the picture off the PPU shows its backdrop colour, with one exception: if its address register points into the palette, it shows that palette entry instead. The game points it at the grid's pink. The first of the six lines stays black, like the sky above it, and the other five become a solid neon line along the horizon.",
        "The line of the grid after the bar is drawn without sprites. The PPU works out which sprites are on a line while it draws the line before, and it drew nothing on the line before. Sprites return one line later.",
      ],
    },
    {
      id: "window",
      title: "A window seven cycles wide",
      paragraphs: [
        "On a real console, switching the picture off in the middle of a line can corrupt OAM, and switching it on again can corrupt the sprites of the lines that follow. Both are avoided if the picture goes off while the PPU's two OAM pointers are zero, which is about dots 320 to 340 of a scanline: 21 dots, or 7 CPU cycles.",
        "An interrupt cannot be aimed that finely. The CPU finishes the instruction it is on before answering, and an instruction lasts from 2 to 7 cycles, so the handler starts anywhere in a 7-cycle span: the whole width of the window.",
        "So the swap takes two interrupts. The first comes two lines early. It sets the cartridge's counter to interrupt again, re-enables interrupts, and then runs nothing but NOPs, which last 2 cycles each. The second interrupt therefore always lands on a NOP, and arrives within a cycle of the same dot on every frame. Its handler never returns to the NOPs; it drops that return address from the stack and does the whole swap itself, every instruction counted, with short loops to wait between writes.",
        "A counted loop has its own trap. A taken branch costs one cycle more when it lands in a different 256-byte page from the instruction after it, so code that is correct today can go wrong when something unrelated is added above it. These handlers have a segment of their own that starts on a page boundary, and the assembler refuses to build if a timed loop straddles one.",
      ],
      table: {
        caption:
          "Where each write lands, measured over 1,482 frames in this emulator. A scanline is dots 0 to 340; the picture is drawn in dots 1 to 256.",
        columns: ["Write", "Line", "Dots, measured", "Dots, allowed"],
        rows: [
          ["Picture off", "110", "328–333", "320–337"],
          ["Address to the bar's colour", "111", "278–283", "257–337"],
          ["Sprite DMA", "111–116", "", ""],
          ["Address back to the picture", "116", "265–273", "257–320"],
          ["Background on", "116", "277–285", "257–316"],
          ["Scanline counter reloaded", "116", "340–348", "322–591"],
          ["Sprites on", "117", "311–319", "257–340"],
        ],
      },
    },
    {
      id: "counter",
      title: "Keeping the scanline counter honest",
      paragraphs: [
        "Below the horizon the grid is 26 bands, each scrolled a different amount by an interrupt from the MMC3's scanline counter. The counter is clocked by the PPU's fetches, and with the picture off there are none; worse, it sees the address register's own changes, so pointing the PPU at the palette could clock it by accident.",
        "The handler therefore switches the counter's interrupt off for the bar, and reloads it once the picture is back and the line's last sprite fetch has passed. From there the bands count on as if nothing had happened.",
      ],
    },
    {
      id: "grid",
      title: "48 bullets against 32 enemies",
      paragraphs: [
        "Sprites were half the problem. Testing every bullet against every enemy is 1,536 tests a frame, and a 6502 at 1.79 MHz has about 29,780 cycles in a frame for everything.",
        "The field is divided into 16-pixel cells, 16 to a row, so a cell's number is a position's y with its low four bits replaced by the high four of its x: no multiplying. Each enemy writes its number into the 3 by 3 cells a bullet could touch it from. A bullet looks at the one cell it is in and tests the one enemy named there, so its cost no longer depends on how many enemies there are.",
        "The grid is never cleared all at once. An eighth of it is wiped each frame, and enemies write their cells on alternate frames, even ones on one frame and odd on the next, with cells wide enough to cover a frame of movement. A cell can name an enemy that has moved on or died, so the bullet's test is always against where that enemy is now.",
        "Free bullets are kept as a stack, so firing never searches for a slot. A burst's three bullets fly at angles around a random one; their velocities come from a table of 256 angles built once at power-on, so firing does no multiplying.",
      ],
    },
    {
      id: "time",
      title: "Where the frame went",
      paragraphs: [
        "With all that in, the game still ran slowly, with only six enemies out. Profiling it by routine in this emulator showed why: most of a frame went on work that produced the same result as the frame before.",
        "The grid's bands were planned from scratch every frame through general routines. Now the parts of a band that never change are written once, and each frame's part is a short straight run of instructions per band with that band's numbers assembled into it. The palette was faded every frame, 32 colours through a subtract and a clamp; now it is recomputed only when a fade level changes. Unused sprites were hidden by a loop; now by 128 stores in a row.",
        "When the field is full, twinkling halves the bullets' cost: over 24 bullets, the even ones are drawn on one frame and the odd on the next.",
      ],
      table: {
        caption:
          "Instructions run per frame, averaged over 600 frames of play with about six enemies out.",
        columns: ["Work", "Before", "After"],
        rows: [
          ["Planning the grid's scroll splits", "2,116", "473"],
          ["Fading the palette", "704", "46"],
          ["Hiding unused sprites", "767", "129"],
          ["Idling until the next frame (time to spare)", "1,491", "4,660"],
        ],
      },
    },
    {
      id: "cost",
      title: "What it costs, and what is not proven",
      paragraphs: [
        "The six lines of the bar are six lines no sprite can be drawn on, and the first line of the grid has none either, so the bar cuts through anything crossing the horizon. The game therefore swaps only while the field wants more than 64 sprites: two for each enemy, one for each bullet drawn, and 18 kept for the hero, the hearts and the score popups. Below that the horizon is the grid's own thin line under a single set of sprites. Once the bar is in, it stays until 8 entries would be spare, so a field near the limit does not flash it on and off.",
        "The 8-sprites-a-line limit is untouched: a crowded line flickers, because each frame starts filling its pages seven entries further on and a different sprite loses each time.",
        "With all 32 enemies and most of the bullets out at once a frame can still run over. Then the game slows for a moment, and the picture stays whole, because an unfinished frame is never shown.",
        "Emulators, this one included, do not model the OAM corruption that the timing is there to avoid, so what holds the swap to its windows is a test that reads every mid-frame write's dot from a trace. It has not been run on a console.",
      ],
    },
  ],
  references: [
    { label: "NESdev Wiki: PPU OAM", url: `${NESDEV}PPU_OAM` },
    { label: "NESdev Wiki: Tricky-to-emulate games", url: `${NESDEV}Tricky-to-emulate_games` },
    { label: "NESdev Wiki: Sprite size", url: `${NESDEV}Sprite_size` },
    { label: "NESdev Wiki: Errata (sprites)", url: `${NESDEV}Errata#Sprites` },
    {
      label: "NESdev Wiki: PPU palettes (backdrop override)",
      url: `${NESDEV}PPU_palettes#Backdrop_override`,
    },
    { label: "NESdev Wiki: PPU registers (OAMDMA)", url: `${NESDEV}PPU_registers#OAMDMA` },
    { label: "NESdev Wiki: PPU rendering", url: `${NESDEV}PPU_rendering` },
    { label: "NESdev Wiki: PPU sprite evaluation", url: `${NESDEV}PPU_sprite_evaluation` },
    { label: "NESdev Wiki: MMC3 (IRQ specifics)", url: `${NESDEV}MMC3#IRQ_Specifics` },
    { label: "NESdev Wiki: CPU interrupts", url: `${NESDEV}CPU_interrupts` },
    { label: "NESdev Wiki: Cycle reference chart", url: `${NESDEV}Cycle_reference_chart` },
  ],
};
