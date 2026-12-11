import { NESDEV, REF_CIC } from "./sources";
import type { BoardEntry } from "./types";

const MAME_NES_LIST = {
  label: "MAME NES software list (hash/nes.xml): PCB, ROM sizes and years per cartridge",
  url: "https://github.com/mamedev/mame/blob/master/hash/nes.xml",
} as const;

/** Boards from publishers working without Nintendo's licence, and newer homebrew boards. */
export const UNLICENSED_BOARDS: readonly BoardEntry[] = [
  // ---------------------------------------------------------------------------
  {
    id: "color-dreams",
    name: "Color Dreams",
    wiki: `${NESDEV}Color_Dreams`,
    aka: ["COLORDREAMS", "COLORDREAMS-74*377"],
    mappers: [11],
    family: "unlicensed",
    maker: "Color Dreams",
    year: 1989,
    region: "NA",
    bankingChip: "74LS377",
    diagram: {
      connector: 72,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "32–128 KiB",
          note: "Switched as a whole: one 32 KiB bank fills $8000–$FFFF.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM",
          size: "16–128 KiB",
          note: "Switched in 8 KiB banks covering all of PPU $0000–$1FFF.",
        },
        {
          kind: "logic",
          label: "74LS377",
          size: "",
          note: "Octal D latch holding the bank byte: two bits drive PRG address lines, four drive CHR address lines, two control the lockout defeat.",
        },
        {
          kind: "cic",
          label: "Charge pump",
          size: "",
          note: "No CIC key chip. Instead a charge pump, switched by register bits 3–2, makes −5 V waveforms that freeze the console's CIC.",
        },
      ],
      taps: [
        { signal: "cpu-data", pins: "D0–D7 (into the 74LS377)" },
        { signal: "romsel", pins: "/ROMSEL (register answers anywhere in $8000–$FFFF)" },
        { signal: "cpu-rw", pins: "R/W (latch on writes)" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing" },
        { start: 0x8000, size: 0x8000, kind: "switchable-rom", label: "32 KiB bank" },
      ],
      ppu: [{ start: 0x0000, size: 0x2000, kind: "switchable-rom", label: "8 KiB CHR bank" }],
      nametables: "solder-pad",
    },
    references: [
      {
        label: "NESdev Wiki: Color Dreams (iNES mapper 11)",
        url: "https://www.nesdev.org/wiki/Color_Dreams",
      },
      REF_CIC,
      { label: "Wikipedia: Color Dreams", url: "https://en.wikipedia.org/wiki/Color_Dreams" },
      MAME_NES_LIST,
    ],
  },

  // ---------------------------------------------------------------------------
  {
    id: "camerica-bf909x",
    name: "Camerica BF909x",
    wiki: `${NESDEV}INES_Mapper_071`,
    aka: ["BF9093", "BF9096", "BF9097", "CAMERICA-BF9093"],
    mappers: [71, 232],
    family: "unlicensed",
    maker: "Camerica / Codemasters",
    year: undefined,
    region: "NA",
    bankingChip: "BF9093",
    diagram: {
      connector: 72,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "64–256 KiB",
          note: "16 KiB banks; the last one is always at $C000–$FFFF.",
        },
        {
          kind: "chr-ram",
          label: "CHR RAM",
          size: "8 KiB",
          note: "Not banked; the game writes its tiles here through the PPU.",
        },
        {
          kind: "mapper",
          label: "BF9093",
          size: "20-pin DIP",
          note: "Latches the PRG bank and drives PRG A14–A17 and the ROM's chip enable. The BF9096 (Quattro) and BF9097 (Fire Hawk) are variants.",
        },
        {
          kind: "cic",
          label: "CIC stun circuit",
          size: "",
          note: "No CIC key chip. A circuit driven by the BF909x's stun output sends pulses that freeze the console's lockout chip.",
        },
      ],
      taps: [
        { signal: "cpu-address", pins: "A0 (CIC stun latch), A13, A14 (fixed-bank OR)" },
        { signal: "cpu-data", pins: "D0–D4" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "m2", pins: "M2" },
        { signal: "romsel", pins: "/ROMSEL" },
        { signal: "ciram-a10", pins: "BF9097 only: register bit 4 drives CIRAM A10 (Fire Hawk)" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing" },
        { start: 0x8000, size: 0x4000, kind: "switchable-rom", label: "16 KiB bank" },
        { start: 0xc000, size: 0x4000, kind: "fixed-rom", label: "last 16 KiB bank" },
      ],
      ppu: [{ start: 0x0000, size: 0x2000, kind: "ram", label: "8 KiB CHR RAM" }],
      nametables: "solder-pad",
    },
    references: [
      { label: "NESdev Wiki: INES Mapper 071", url: "https://www.nesdev.org/wiki/INES_Mapper_071" },
      {
        label: "NESdev Wiki: Camerica BF909x pinout",
        url: "https://www.nesdev.org/wiki/Camerica_BF909x_pinout",
      },
      REF_CIC,
      { label: "Wikipedia: Camerica", url: "https://en.wikipedia.org/wiki/Camerica" },
      {
        label: "Wikipedia: Aladdin Deck Enhancer",
        url: "https://en.wikipedia.org/wiki/Aladdin_Deck_Enhancer",
      },
      MAME_NES_LIST,
    ],
  },

  // ---------------------------------------------------------------------------
  {
    id: "nina-001",
    name: "NINA-001",
    wiki: `${NESDEV}INES_Mapper_034`,
    aka: ["NINA-002", "AVE-NINA-01"],
    mappers: [34],
    family: "unlicensed",
    maker: "American Video Entertainment",
    year: undefined,
    region: "NA",
    bankingChip: "74HCT173 / 74LS74",
    diagram: {
      connector: 72,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "64 KiB",
          note: "Two 32 KiB banks, chosen by $7FFD.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM",
          size: "64 KiB",
          note: "Sixteen 4 KiB banks; one for each half of pattern memory.",
        },
        {
          kind: "prg-ram",
          label: "PRG RAM",
          size: "8 KiB",
          note: "Work RAM at $6000–$7FFF; the bank registers shadow its last three bytes.",
        },
        {
          kind: "logic",
          label: "74LS133",
          size: "",
          note: "13-input NAND that recognises writes to the top of the RAM (A12–A2 all high).",
        },
        {
          kind: "logic",
          label: "74HCT139",
          size: "",
          note: "Dual 1-of-4 decoder: one half helps make the RAM select, the other turns A1–A0 into register strobes.",
        },
        {
          kind: "logic",
          label: "74HCT173 ×2",
          size: "",
          note: "4-bit tri-state latches holding the two CHR banks; PPU A12 picks which one drives the CHR ROM.",
        },
        {
          kind: "logic",
          label: "74LS74",
          size: "",
          note: "Dual D flip-flop, part of the bank-register storage.",
        },
        {
          kind: "logic",
          label: "74LS00",
          size: "",
          note: "Quad NAND: address decoding and inverting R/W and PPU A12.",
        },
        {
          kind: "cic",
          label: "NINA",
          size: "",
          note: "No CIC key chip. A microcontroller labelled NINA defeats the console's lockout chip.",
        },
      ],
      taps: [
        { signal: "cpu-address", pins: "A12–A2 (74LS133), A1–A0 (74HCT139)" },
        { signal: "cpu-data", pins: "D0–D3" },
        { signal: "cpu-rw", pins: "R/W (inverted to make a write strobe)" },
        { signal: "ppu-address", pins: "A12 (output enables of the two CHR latches)" },
      ],
      cpu: [
        {
          start: 0x6000,
          size: 0x2000,
          kind: "ram",
          label: "8 KiB PRG RAM (registers at $7FFD–$7FFF)",
        },
        { start: 0x8000, size: 0x8000, kind: "switchable-rom", label: "32 KiB bank" },
      ],
      ppu: [
        { start: 0x0000, size: 0x1000, kind: "switchable-rom", label: "4 KiB bank ($7FFE)" },
        { start: 0x1000, size: 0x1000, kind: "switchable-rom", label: "4 KiB bank ($7FFF)" },
      ],
      nametables: "solder-pad",
    },
    references: [
      {
        label: "NESdev Wiki: INES Mapper 034 (NINA-001)",
        url: "https://www.nesdev.org/wiki/INES_Mapper_034",
      },
      REF_CIC,
      {
        label: "Wikipedia: American Video Entertainment",
        url: "https://en.wikipedia.org/wiki/American_Video_Entertainment",
      },
      MAME_NES_LIST,
    ],
  },

  // ---------------------------------------------------------------------------
  {
    id: "nina-03-06",
    name: "NINA-03 / NINA-06",
    wiki: `${NESDEV}NINA-003-006`,
    aka: ["NINA-003-006", "AVE-NINA-03", "AVE-NINA-06"],
    mappers: [79],
    family: "unlicensed",
    maker: "American Video Entertainment",
    year: 1990,
    region: "NA",
    bankingChip: undefined,
    diagram: {
      connector: 72,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "32–64 KiB",
          note: "One or two 32 KiB banks at $8000–$FFFF.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM",
          size: "8–64 KiB",
          note: "Up to eight 8 KiB banks covering all of pattern memory.",
        },
        {
          kind: "logic",
          label: "Bank latch",
          size: "",
          note: "Four-bit register decoded from $4100–$5FFF. The NESdev wiki does not name the parts.",
        },
        {
          kind: "cic",
          label: "Microcontroller or charge pump",
          size: "",
          note: "No CIC key chip. NINA-03 always defeats the console's CIC with a microcontroller; NINA-06 may use a charge pump instead.",
        },
      ],
      taps: [
        { signal: "cpu-address", pins: "A15–A13 and A8 (decode 010x xxx1 xxxx xxxx)" },
        { signal: "cpu-data", pins: "D0–D3" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing" },
        { start: 0x8000, size: 0x8000, kind: "switchable-rom", label: "32 KiB bank" },
      ],
      ppu: [{ start: 0x0000, size: 0x2000, kind: "switchable-rom", label: "8 KiB CHR bank" }],
      nametables: "solder-pad",
    },
    references: [
      {
        label: "NESdev Wiki: NINA-003-006 (iNES mapper 79)",
        url: "https://www.nesdev.org/wiki/NINA-003-006",
      },
      { label: "NESdev Wiki: INES Mapper 113", url: "https://www.nesdev.org/wiki/INES_Mapper_113" },
      { label: "NESdev Wiki: List of mappers", url: "https://www.nesdev.org/wiki/List_of_mappers" },
      REF_CIC,
      {
        label: "Wikipedia: American Video Entertainment",
        url: "https://en.wikipedia.org/wiki/American_Video_Entertainment",
      },
      MAME_NES_LIST,
    ],
  },

  // ---------------------------------------------------------------------------
  {
    id: "tengen-rambo-1",
    name: "Tengen RAMBO-1",
    wiki: `${NESDEV}RAMBO-1`,
    aka: ["800032", "337006", "TENGEN-800032"],
    mappers: [64, 158],
    family: "tengen",
    maker: "Tengen (Atari Games)",
    year: 1989,
    region: "NA",
    bankingChip: "RAMBO-1",
    diagram: {
      connector: 72,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "64–256 KiB",
          note: "Three switchable 8 KiB windows plus the last 8 KiB fixed at $E000.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM",
          size: "64–256 KiB",
          note: "1 KiB and 2 KiB banks, up to eight independent 1 KiB banks in K mode.",
        },
        {
          kind: "mapper",
          label: "RAMBO-1 (337006)",
          size: "40-pin DIP",
          note: "Bank registers, mirroring control and the IRQ counter in one Tengen ASIC.",
        },
        {
          kind: "logic",
          label: "74'32",
          size: "",
          note: "Optional OR gate on the 800032 board, fitted only when 28-pin JEDEC CHR ROMs are used.",
        },
        {
          kind: "cic",
          label: "CIC pins on RAMBO-1",
          size: "",
          note: "NESdev's pinout labels RAMBO-1 pins 15–19 as CIC signals (toPak, toMB, +RST, CLK, TEST). The sources do not say how this relates to Tengen's Rabbit chip.",
        },
      ],
      taps: [
        { signal: "cpu-address", pins: "A0 (even/odd), A13, A14" },
        { signal: "cpu-data", pins: "D0–D7" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "m2", pins: "M2 (also the CPU-cycle IRQ clock)" },
        { signal: "romsel", pins: "/ROMSEL" },
        { signal: "ppu-address", pins: "A10, A11, A12 (A12 clocks the scanline counter)" },
        { signal: "irq", pins: "/IRQ" },
        { signal: "ciram-a10", pins: "CIRAM A10 (mapper 64); from CHR A17 on mapper 158" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing (no PRG RAM)" },
        { start: 0x8000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank (R6 or RF)" },
        { start: 0xa000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank (R7)" },
        { start: 0xc000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank (RF or R6)" },
        { start: 0xe000, size: 0x2000, kind: "fixed-rom", label: "last 8 KiB bank" },
      ],
      ppu: [
        { start: 0x0000, size: 0x0800, kind: "switchable-rom", label: "2 KiB bank (R0)" },
        { start: 0x0800, size: 0x0800, kind: "switchable-rom", label: "2 KiB bank (R1)" },
        { start: 0x1000, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank (R2)" },
        { start: 0x1400, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank (R3)" },
        { start: 0x1800, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank (R4)" },
        { start: 0x1c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank (R5)" },
      ],
      nametables: "mapper",
    },
    references: [
      { label: "NESdev Wiki: RAMBO-1", url: "https://www.nesdev.org/wiki/RAMBO-1" },
      {
        label: "NESdev Wiki: Tengen RAMBO-1 pinout",
        url: "https://www.nesdev.org/wiki/Tengen_RAMBO-1_pinout",
      },
      {
        label: "Wikipedia: Tengen (company)",
        url: "https://en.wikipedia.org/wiki/Tengen_(company)",
      },
      {
        label: "Wikipedia: Atari Games Corp. v. Nintendo of America Inc.",
        url: "https://en.wikipedia.org/wiki/Atari_Games_Corp._v._Nintendo_of_America_Inc.",
      },
      MAME_NES_LIST,
    ],
  },

  // ---------------------------------------------------------------------------
  {
    id: "taito-tc0190",
    name: "Taito TC0190 / TC0690",
    wiki: `${NESDEV}INES_Mapper_033`,
    aka: ["TC0190FMC", "TC0350FMR", "TC0690FMI", "TC0190FMC+PAL16R4"],
    mappers: [33, 48],
    family: "japan-licensee",
    maker: "Taito",
    year: 1988,
    region: "JP",
    bankingChip: "TC0190",
    diagram: {
      connector: 60,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "128–256 KiB",
          note: "Two switchable 8 KiB windows; the last two banks are fixed at $C000–$FFFF.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM",
          size: "128–256 KiB",
          note: "Two 2 KiB and four 1 KiB banks.",
        },
        {
          kind: "mapper",
          label: "TC0190FMC",
          size: "40-pin DIP",
          note: "Taito's banking ASIC. The TC0350 (48-pin) adds an IRQ pin; the TC0690 (64-pin QFP) adds a working IRQ and the moved mirroring bit.",
        },
        {
          kind: "logic",
          label: "PAL16R4",
          size: "",
          note: "Later boards only: latches D6 on writes to $E000 to control mirroring, and keeps those writes from the TC0190.",
        },
        {
          kind: "cic",
          label: "No CIC",
          size: "",
          note: "Famicom cartridges need no lockout chip: the Famicom has none.",
        },
      ],
      taps: [
        { signal: "cpu-address", pins: "A0, A1, A13, A14" },
        { signal: "cpu-data", pins: "D0–D7" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "m2", pins: "M2" },
        { signal: "romsel", pins: "/ROMSEL" },
        { signal: "ppu-address", pins: "A10, A11, A12" },
        { signal: "ciram-a10", pins: "CIRAM A10 (from the PAL16R4 on mapper 48 boards)" },
        { signal: "irq", pins: "/IRQ (TC0350 and TC0690 only)" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing" },
        { start: 0x8000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank ($8000)" },
        { start: 0xa000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank ($8001)" },
        { start: 0xc000, size: 0x2000, kind: "fixed-rom", label: "second-last 8 KiB bank" },
        { start: 0xe000, size: 0x2000, kind: "fixed-rom", label: "last 8 KiB bank" },
      ],
      ppu: [
        { start: 0x0000, size: 0x0800, kind: "switchable-rom", label: "2 KiB bank ($8002)" },
        { start: 0x0800, size: 0x0800, kind: "switchable-rom", label: "2 KiB bank ($8003)" },
        { start: 0x1000, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank ($A000)" },
        { start: 0x1400, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank ($A001)" },
        { start: 0x1800, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank ($A002)" },
        { start: 0x1c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank ($A003)" },
      ],
      nametables: "mapper",
    },
    references: [
      { label: "NESdev Wiki: INES Mapper 033", url: "https://www.nesdev.org/wiki/INES_Mapper_033" },
      { label: "NESdev Wiki: INES Mapper 048", url: "https://www.nesdev.org/wiki/INES_Mapper_048" },
      {
        label: "NESdev Wiki: Taito TC0190 pinout",
        url: "https://www.nesdev.org/wiki/Taito_TC0190_pinout",
      },
      {
        label: "NESdev Wiki: Taito TC0350 pinout",
        url: "https://www.nesdev.org/wiki/Taito_TC0350_pinout",
      },
      {
        label: "NESdev Wiki: Taito TC0690 pinout",
        url: "https://www.nesdev.org/wiki/Taito_TC0690_pinout",
      },
      {
        label: "NESdev Wiki: Cartridge and mappers' history",
        url: "https://www.nesdev.org/wiki/Cartridge_and_mappers'_history",
      },
      {
        label: "Wikipedia: Akira (video game)",
        url: "https://en.wikipedia.org/wiki/Akira_(video_game)",
      },
      { label: "Wikipedia: Don Doko Don", url: "https://en.wikipedia.org/wiki/Don_Doko_Don" },
      MAME_NES_LIST,
    ],
  },

  // ---------------------------------------------------------------------------
  {
    id: "action-53",
    name: "Action 53",
    wiki: `${NESDEV}Action_53_mapper`,
    aka: ["Action 53 mapper"],
    mappers: [28],
    family: "homebrew",
    maker: "Damian Yerrick (design), Infinite NES Lives (boards)",
    year: 2013,
    region: "worldwide",
    bankingChip: "CPLD",
    diagram: {
      connector: 72,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "512 KiB–1 MiB",
          note: "512 KiB on Volumes 1 and 2, 1 MiB on Volume 3; the mapper can address 8 MiB.",
        },
        {
          kind: "chr-ram",
          label: "CHR RAM",
          size: "32 KiB",
          note: "Four 8 KiB banks, selected by register $00.",
        },
        {
          kind: "mapper",
          label: "CPLD",
          size: "",
          note: "Programmable logic holding the register select, the four registers and the bank arithmetic. A 2 MiB design fits a Xilinx XC9536XL.",
        },
      ],
      taps: [
        {
          signal: "cpu-address",
          pins: "A12–A15 (register select at $5000–$5FFF), A14 (16 KiB modes)",
        },
        { signal: "cpu-data", pins: "D0–D7" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "romsel", pins: "/ROMSEL (register values at $8000–$FFFF)" },
        { signal: "ppu-address", pins: "A10, A11 (vertical and horizontal mirroring)" },
        { signal: "ciram-a10", pins: "CIRAM A10 (all four mirroring modes)" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing" },
        {
          start: 0x8000,
          size: 0x4000,
          kind: "switchable-rom",
          label: "16 KiB, or lower half of a 32 KiB bank",
        },
        {
          start: 0xc000,
          size: 0x4000,
          kind: "switchable-rom",
          label: "16 KiB, or upper half (last bank at power-on)",
        },
      ],
      ppu: [
        { start: 0x0000, size: 0x2000, kind: "switchable-ram", label: "8 KiB of 32 KiB CHR RAM" },
      ],
      nametables: "mapper",
    },
    references: [
      {
        label: "NESdev Wiki: Action 53 mapper",
        url: "https://www.nesdev.org/wiki/Action_53_mapper",
      },
      { label: "NESdev Wiki: Action 53", url: "https://www.nesdev.org/wiki/Action_53" },
      {
        label: "GitHub: pinobatch/action53 (menu and ROM builder)",
        url: "https://github.com/pinobatch/action53",
      },
      MAME_NES_LIST,
    ],
  },
];
