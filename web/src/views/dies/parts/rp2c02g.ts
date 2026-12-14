/**
 * Every named part of the RP2C02G's die: where it is, in the pixels of
 * Breaking NES's mask of it, and what it is for.
 *
 * Places are read off Breaking NES's labelled picture of the whole die.
 * What each does is from the same project's wiki and the NESdev wiki; what
 * feeds what is stated only where they say so.
 *
 * - https://github.com/emu-russia/breaks (Docs/PPU/2C02_Topo_Fused_2x.jpg, BreakingNESWiki/PPU)
 * - https://www.nesdev.org/wiki/PPU_registers
 * - https://www.nesdev.org/wiki/PPU_rendering
 * - https://www.nesdev.org/wiki/PPU_sprite_evaluation
 * - https://www.nesdev.org/wiki/PPU_scrolling
 */

import type { PartNote } from "../chip-plan";
import type { PpuBlock } from "../ppu";
import { span } from "../silicon";

type Note = PartNote<PpuBlock>;

const TIMING: readonly Note[] = [
  {
    id: "pixel-clock",
    label: "÷4",
    boxes: [span(960, 1592, 1330, 1720)],
    info: {
      name: "Pixel clock divider",
      part: "21.477 MHz ÷ 4",
      paragraphs: [
        "Makes the pixel clock from the console's crystal: one tick for each dot the beam moves, about 5.4 million a second. Everything in the PPU runs on it but the colour generator, which needs the faster clock as it is.",
      ],
    },
    feeds: ["clock-drivers"],
  },
  {
    id: "clock-drivers",
    label: "clock drivers",
    boxes: [span(1870, 1405, 2230, 1570)],
    info: {
      name: "Pixel clock drivers",
      part: "big inverters",
      paragraphs: [
        "The pixel clock goes to practically the whole chip, so these extra strong stages push it round.",
      ],
    },
    feeds: ["h-counter"],
  },
  {
    id: "h-counter",
    label: "H counter",
    boxes: [span(1255, 830, 1530, 1580)],
    info: {
      name: "Horizontal counter",
      part: "9 bits, 0 to 340",
      paragraphs: [
        "Which dot of the line the beam is on. It counts every pixel clock and starts again after 340; only 256 of those dots are picture.",
      ],
    },
    feeds: ["hv-decoder", "v-counter"],
  },
  {
    id: "v-counter",
    label: "V counter",
    boxes: [span(1570, 780, 1840, 1590)],
    info: {
      name: "Vertical counter",
      part: "9 bits, 0 to 261",
      paragraphs: [
        "Which line the beam is on. It goes up by one at the end of each line: 240 lines of picture, and then the vertical blank.",
      ],
    },
    feeds: ["hv-decoder", "comparator"],
  },
  {
    id: "hv-decoder",
    label: "H/V decoder",
    boxes: [span(1270, 1745, 2200, 2115)],
    info: {
      name: "Beam position decoder",
      part: "a grid of transistors",
      paragraphs: [
        "Watches the two counters and picks out the dots and lines where something has to happen. Each of its lines goes high for one position of the beam, as the CPU's decoder does for one opcode and cycle.",
      ],
    },
    feeds: ["hv-logic"],
  },
  {
    id: "hv-logic",
    label: "timing logic",
    boxes: [span(1130, 2120, 2200, 2680)],
    info: {
      name: "Timing logic",
      part: "a row of latches",
      paragraphs: [
        "The PPU's conductor. Its latches remember things such as “between dots 64 and 128”, and the lines from them tell every other part when to work: when to draw, fetch, look for sprites, or send a sync pulse.",
        "It also raises the vertical blank interrupt, and leaves one dot out of every other frame while rendering.",
      ],
    },
    feeds: ["comparison-control", "sprite-priority", "bg-shift"],
  },
];

const VIDEO: readonly Note[] = [
  {
    id: "phase",
    label: "phase shifter",
    unit: "video",
    boxes: [span(790, 900, 1230, 1400)],
    info: {
      name: "Phase shifter and selector",
      part: "12 phases",
      paragraphs: [
        "Where the colours come from. On a composite signal a colour is a wave, and its hue is how far that wave lags. This makes the wave at twelve lags at once, and each pixel picks one: which is why the NES has twelve hues.",
      ],
    },
    feeds: ["dac"],
  },
  {
    id: "level",
    label: "level",
    unit: "video",
    boxes: [span(800, 2450, 1120, 2685)],
    info: {
      name: "Brightness and emphasis",
      part: "4 levels",
      paragraphs: [
        "Picks one of four brightnesses for the pixel. The emphasis bits of $2001 darken parts of the colour wave here, which tints the whole picture.",
      ],
    },
    feeds: ["dac"],
  },
  {
    id: "dac",
    label: "video DAC",
    unit: "video",
    boxes: [span(720, 1592, 900, 2440)],
    info: {
      name: "Video DAC",
      part: "to pin 21",
      paragraphs: [
        "Turns the chosen hue and brightness into voltages on the VOUT pin: a finished composite signal that needs only amplifying before it goes to the television.",
      ],
    },
  },
];

const PORT: readonly Note[] = [
  {
    id: "register-select",
    label: "register select",
    unit: "port",
    boxes: [span(1870, 880, 2230, 1395)],
    info: {
      name: "Register select",
      part: "8 registers, read or written",
      paragraphs: [
        "Looks at three address pins and R/W, and wakes one register. Three pins can only count to eight, which is why $2000 to $2007 repeat all the way to $3FFF.",
      ],
    },
    feeds: ["mask", "ctrl", "read-buffer", "oam-index"],
  },
  {
    id: "rw-decoder",
    label: "R/W",
    unit: "port",
    boxes: [span(2880, 700, 3180, 850)],
    info: {
      name: "Read and write decoder",
      part: "R/W and /CS",
      paragraphs: [
        "Turns the data pins to face in or out: in when the CPU writes, out when it reads, and neither while the PPU is not selected.",
      ],
    },
  },
  {
    id: "mask",
    label: "$2001",
    shows: ["PPUMASK"],
    unit: "port",
    boxes: [span(2620, 2445, 3173, 2735)],
    info: {
      name: "Mask register",
      part: "PPUMASK, 8 flip-flops",
      paragraphs: [
        "Eight switches side by side, a bit each: show the background, show the sprites, cut off their first eight dots, grey, and tint.",
      ],
    },
    feeds: ["level", "mux"],
  },
  {
    id: "ctrl",
    label: "$2000",
    shows: ["PPUCTRL"],
    unit: "port",
    boxes: [span(3173, 2445, 3560, 2735)],
    info: {
      name: "Control register",
      part: "PPUCTRL, 6 flip-flops",
      paragraphs: [
        "Which tiles the background and the sprites use, how tall sprites are, how far $2007 steps, and whether vertical blank interrupts the CPU.",
        "There are only six bits here. The register's other two choose a nametable, and they are kept with the scroll, in t.",
      ],
    },
    feeds: ["hv-logic", "par", "comparator"],
  },
  {
    id: "read-buffer",
    label: "$2007 buffer",
    shows: ["PPUDATA"],
    unit: "port",
    boxes: [span(3030, 4480, 3400, 5250)],
    info: {
      name: "Read buffer",
      part: "PPUDATA, one byte",
      paragraphs: [
        "Holds a byte between video memory and the CPU. A read of $2007 gives the byte fetched last time, and the buffer is then filled with the one asked for: so the first read of a run is always stale.",
      ],
    },
  },
];

const EVALUATION: readonly Note[] = [
  {
    id: "oam-index",
    label: "sprite counter",
    unit: "evaluation",
    boxes: [span(2620, 880, 3560, 1480)],
    info: {
      name: "OAM address counter",
      part: "8 bits, set by $2003",
      paragraphs: [
        "Steps through the 64 sprites while a line is drawn, four bytes at a time, to find the ones the next line needs. $2003 sets it, and each write to $2004 moves it on.",
      ],
    },
    feeds: ["row-decoder", "column-decoder"],
  },
  {
    id: "oam2-index",
    label: "sprites found",
    unit: "evaluation",
    boxes: [span(3040, 1490, 3560, 1760)],
    info: {
      name: "Second OAM counter",
      part: "5 bits",
      paragraphs: [
        "Counts the bytes copied so far, and so where the next sprite found goes in the 32 bytes kept for the next line.",
      ],
    },
    feeds: ["row-decoder", "column-decoder"],
  },
  {
    id: "comparator",
    label: "comparator",
    unit: "evaluation",
    boxes: [span(2620, 1790, 3560, 2235)],
    info: {
      name: "Sprite comparator",
      part: "8-bit subtractor",
      paragraphs: [
        "Takes a sprite's Y away from the line being drawn. If what is left is less than the sprite's height, the next line needs it.",
      ],
    },
    feeds: ["comparison-control", "par"],
  },
  {
    id: "comparison-control",
    label: "control",
    unit: "evaluation",
    boxes: [span(2620, 2245, 3490, 2436)],
    info: {
      name: "Sprite search control",
      part: "stops at 8",
      paragraphs: [
        "Runs the search: copies the sprites that fit, stops after eight, and reports a ninth in $2002. It steps the counter wrongly while looking for that ninth, so the report cannot be trusted.",
      ],
    },
    feeds: ["oam-index", "oam2-index"],
  },
];

const OAM: readonly Note[] = [
  {
    id: "oam-cells",
    label: "memory cells",
    shows: ["sprites"],
    unit: "oam",
    boxes: [span(4345, 1010, 5660, 2165), span(4345, 2405, 5660, 3490)],
    info: {
      name: "Sprite memory cells",
      part: "2,112 bits",
      paragraphs: [
        "Nearly a quarter of the chip: 64 sprites of 29 bits, and 256 bits more for the eight sprites of the next line. The attribute byte has no cells for its three unused bits.",
        "Each bit is a little charge that leaks away, and is topped up only when its row is used. Left alone too long the sprites rot, so games send the whole list again every frame.",
      ],
    },
    feeds: ["oam-buffer"],
  },
  {
    id: "row-decoder",
    label: "row decoder",
    unit: "oam",
    boxes: [span(4185, 1010, 4340, 3490)],
    info: {
      name: "Row decoder",
      part: "1 of 32",
      paragraphs: ["Opens one row of the cells, from the upper five bits of the address."],
    },
    feeds: ["oam-cells"],
  },
  {
    id: "column-decoder",
    label: "column decoder",
    unit: "oam",
    boxes: [span(4345, 2170, 5780, 2400)],
    info: {
      name: "Column decoder",
      part: "lower three address bits",
      paragraphs: [
        "Picks which of the open row's bits go to the buffer. It runs through the middle of the cells, half of them on each side.",
      ],
    },
    feeds: ["oam-cells"],
  },
  {
    id: "oam-buffer",
    label: "buffer",
    unit: "oam",
    boxes: [span(3890, 1150, 4175, 3360)],
    info: {
      name: "OAM buffer",
      part: "one byte, $2004",
      paragraphs: [
        "Every byte into or out of sprite memory waits here: from the CPU through $2004, or on its way to the comparator and the sprite units.",
      ],
    },
    feeds: ["comparator", "sprite-counters", "oam-cells"],
  },
  {
    id: "oam-buffer-control",
    label: "buffer control",
    unit: "oam",
    boxes: [span(3880, 790, 4175, 1140)],
    info: {
      name: "OAM buffer control",
      part: "which way the byte goes",
      paragraphs: [
        "Says whether the buffer is reading the cells, writing them, or facing the CPU.",
      ],
    },
    feeds: ["oam-buffer"],
  },
];

const PALETTE: readonly Note[] = [
  {
    id: "palette-cells",
    label: "colour RAM",
    shows: ["palettes"],
    unit: "palette",
    boxes: [span(800, 3090, 2025, 3450)],
    info: {
      name: "Colour RAM",
      part: "$3F00–$3F1F, 6 bits each",
      paragraphs: [
        "The palettes: 16 entries for the background and 16 for the sprites, each the number of one of the PPU's 64 colours. Unlike sprite memory, these cells keep what they hold.",
      ],
    },
    feeds: ["colour-buffer"],
  },
  {
    id: "palette-decoder",
    label: "decoder",
    unit: "palette",
    boxes: [span(2030, 2930, 2200, 3490)],
    info: {
      name: "Palette decoder",
      part: "5 bits in",
      paragraphs: [
        "Finds the entry the multiplexer asked for. Entry 0 of a sprite palette is the same cells as the background's, so writing $3F10 changes $3F00.",
      ],
    },
    feeds: ["palette-cells"],
  },
  {
    id: "colour-buffer",
    label: "colour buffer",
    unit: "palette",
    boxes: [span(800, 2695, 2020, 2990)],
    info: {
      name: "Colour buffer",
      part: "6 bits",
      paragraphs: [
        "Holds the colour of the pixel going out, and lets the CPU read and write the palette. The greyscale bit of $2001 switches off its four hue bits.",
      ],
    },
    feeds: ["phase", "level"],
  },
  {
    id: "colour-buffer-control",
    label: "control",
    unit: "palette",
    boxes: [span(2030, 2695, 2220, 2850)],
    info: {
      name: "Colour buffer control",
      part: "read, write or draw",
      paragraphs: [
        "Says whether the buffer is drawing, or passing a byte between the palette and the CPU.",
      ],
    },
    feeds: ["colour-buffer"],
  },
];

const MUX: readonly Note[] = [
  {
    id: "mux",
    label: "multiplexer",
    unit: "mux",
    boxes: [span(2620, 2745, 3230, 3400)],
    info: {
      name: "Pixel multiplexer",
      part: "background, sprite or EXT",
      paragraphs: [
        "Chooses each pixel: the background's or the front sprite's, then that or the one on the EXT pins, then that or the palette entry the CPU is asking for. What comes out is an entry of the palette.",
        "It also notices the first time sprite 0 and the background are both solid in the same place: the sprite 0 hit that games split the screen with.",
      ],
    },
    feeds: ["palette-decoder"],
  },
];

/** The eight sprite units' places across the mask, sprite 0's first: it is the furthest right there. */
const LANES: readonly (readonly [from: number, to: number])[] = [
  [2760, 3020],
  [2470, 2735],
  [2190, 2465],
  [1900, 2170],
  [1620, 1895],
  [1335, 1600],
  [1055, 1330],
  [770, 1040],
];

const SPRITES: readonly Note[] = [
  {
    id: "sprite-priority",
    label: "priority",
    unit: "sprites",
    boxes: [span(770, 3510, 3010, 3755)],
    info: {
      name: "Sprite priority",
      part: "lowest number first",
      paragraphs: [
        "When several sprites have a pixel on the same dot, lets the lowest-numbered one through and tells the multiplexer whether it was sprite 0.",
      ],
    },
    feeds: ["mux"],
  },
  {
    id: "sprite-pixels",
    label: "pixels",
    unit: "sprites",
    boxes: LANES.map(([from, to]) => span(from, 3760, to, 4195)),
    info: {
      name: "Sprite shift registers",
      part: "8 pairs of 8 bits",
      paragraphs: [
        "Each sprite unit's row of eight pixels, two bits a pixel, so two registers. Once the unit's turn comes they shift out a pixel a dot.",
      ],
    },
    feeds: ["sprite-priority"],
  },
  {
    id: "sprite-attributes",
    label: "palette",
    unit: "sprites",
    boxes: LANES.map(([from, to]) => span(from, 4200, to, 4440)),
    info: {
      name: "Sprite attributes",
      part: "3 bits a sprite",
      paragraphs: [
        "Each sprite's palette, and whether it goes in front of the background or behind, kept for the whole line.",
      ],
    },
    feeds: ["sprite-priority"],
  },
  {
    id: "sprite-counters",
    label: "X counter",
    unit: "sprites",
    boxes: LANES.map(([from, to]) => span(from, 4530, to, 5240)),
    info: {
      name: "Sprite X counters",
      part: "8 bits a sprite",
      paragraphs: [
        "Each is loaded with its sprite's X and counts down a dot at a time. When it reaches zero the beam is at the sprite, and its pixels start to come out.",
      ],
    },
    feeds: ["sprite-pixels"],
  },
  {
    id: "h-flip",
    label: "flip",
    unit: "sprites",
    boxes: [span(3035, 3790, 3290, 4310)],
    info: {
      name: "Horizontal flip",
      part: "for sprites",
      paragraphs: [
        "Turns a sprite's row of pixels round on its way into the shift registers, if its attributes ask for it.",
      ],
    },
    feeds: ["sprite-pixels"],
  },
];

const FETCHING: readonly Note[] = [
  {
    id: "par",
    label: "tile address",
    unit: "background",
    boxes: [span(4300, 3570, 5190, 3935)],
    info: {
      name: "Picture address register",
      part: "PAR, 14 bits",
      paragraphs: [
        "Puts together where a tile's pixels are: which half of the tiles, which tile, which row. The background and the sprites take turns with it.",
      ],
    },
    feeds: ["address-mux"],
  },
  {
    id: "v-flip",
    label: "flip",
    unit: "background",
    boxes: [span(5200, 3570, 5510, 3935)],
    info: {
      name: "Vertical flip",
      part: "for sprites",
      paragraphs: [
        "Counts a sprite's rows from the bottom instead of the top, if its attributes ask for it.",
      ],
    },
    feeds: ["par"],
  },
  {
    id: "bg-shift",
    label: "shift registers",
    unit: "background",
    boxes: [span(3890, 4830, 5570, 5290)],
    info: {
      name: "Background shift registers",
      part: "pattern and palette bits",
      paragraphs: [
        "Hold the tile being drawn and the next one, and move along a pixel a dot. Fine X picks which of the first eight pixels to take, which is how the picture can scroll by less than a tile.",
      ],
    },
    feeds: ["mux"],
  },
  {
    id: "tile-counters",
    label: "v",
    shows: ["v"],
    unit: "scroll",
    boxes: [span(4190, 4240, 5510, 4520)],
    info: {
      name: "Tile counters",
      part: "v, 15 bits",
      paragraphs: [
        "Where in the nametables the PPU is reading. They are counters, so they step from tile to tile and row to row by themselves as the picture is drawn, and $2007 steps them too.",
      ],
    },
    feeds: ["address-mux"],
  },
  {
    id: "scroll-registers",
    label: "t · fine x",
    shows: ["t", "x"],
    unit: "scroll",
    boxes: [span(3940, 4600, 5500, 4800)],
    info: {
      name: "Scroll registers",
      part: "t and x, $2005 and $2006",
      paragraphs: [
        "Keep the scroll the CPU wrote until v is loaded from it. $2005, $2006 and two bits of $2000 all write these same flip-flops, which is why mixing them up spoils the scroll.",
      ],
    },
    feeds: ["tile-counters", "bg-shift"],
  },
  {
    id: "address-mux",
    label: "address switch",
    boxes: [span(4190, 3945, 5510, 4230)],
    info: {
      name: "Video address switch",
      part: "14 bits",
      paragraphs: [
        "Chooses whose address goes out to video memory: a nametable or attribute address from v, or a tile's from the picture address register.",
      ],
    },
  },
  {
    id: "vram-control",
    label: "VRAM control",
    boxes: [span(2800, 5400, 3583, 5683)],
    info: {
      name: "Video memory control",
      part: "ALE, /RD and /WR",
      paragraphs: [
        "Works the PPU's own bus. It raises ALE while the shared pins carry an address, so the latch on the mainboard can catch it, then reads or writes. It runs $2007's accesses too.",
      ],
    },
    feeds: ["read-buffer"],
  },
  {
    id: "test-structures",
    label: "test structures",
    boxes: [span(4360, 850, 5630, 980)],
    info: {
      name: "Test structures",
      part: "no part of the PPU",
      paragraphs: [
        "A row of pads with lone pieces between them, for measuring how the wafer came out. They do no work in the finished chip.",
      ],
    },
  },
];

/** Every named part of the die. */
export const RP2C02G_PARTS: readonly Note[] = [
  ...TIMING,
  ...VIDEO,
  ...PORT,
  ...EVALUATION,
  ...OAM,
  ...PALETTE,
  ...MUX,
  ...SPRITES,
  ...FETCHING,
];
