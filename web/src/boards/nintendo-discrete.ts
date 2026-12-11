import { CIC_CHIP, NESDEV } from "./sources";
import type { BoardEntry } from "./types";

const REF_BUS_CONFLICT = { label: "NESdev Wiki: Bus conflict", url: `${NESDEV}Bus_conflict` };
const REF_HISTORY = {
  label: "NESdev Wiki: Cartridge and mappers' history",
  url: `${NESDEV}Cartridge_and_mappers'_history`,
};
const REF_BOARD_TABLE = { label: "NESdev Wiki: Board table", url: `${NESDEV}Board_table` };
const REF_SUBMAPPERS = {
  label: "NESdev Wiki: NES 2.0 submappers",
  url: `${NESDEV}NES_2.0_submappers`,
};
const REF_MIRRORING = { label: "NESdev Wiki: Mirroring", url: `${NESDEV}Mirroring` };
const REF_WP_MMC = {
  label: "Wikipedia: Memory management controller (Nintendo)",
  url: "https://en.wikipedia.org/wiki/Memory_management_controller_(Nintendo)",
};

/** Nintendo's boards built from off-the-shelf logic, and their licensees' copies. */
export const DISCRETE_BOARDS: readonly BoardEntry[] = [
  // ---------------------------------------------------------------- NROM
  {
    id: "nrom",
    name: "NROM",
    wiki: `${NESDEV}NROM`,
    aka: ["NROM-128", "NROM-256", "HROM", "RROM", "RTROM", "SROM", "STROM"],
    mappers: [0],
    family: "nintendo-discrete",
    maker: "Nintendo",
    year: 1983,
    region: "worldwide",
    bankingChip: undefined,
    diagram: {
      connector: 72,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "16 or 32 KiB",
          note: "The whole program, always visible at $8000–$FFFF. RTROM and STROM use two 8 KiB chips instead.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM",
          size: "8 KiB",
          note: "All of the tile graphics, always visible as the PPU's pattern tables.",
        },
        CIC_CHIP,
      ],
      taps: [],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing (RAM on Family BASIC only)" },
        { start: 0x8000, size: 0x4000, kind: "fixed-rom", label: "first 16 KiB" },
        {
          start: 0xc000,
          size: 0x4000,
          kind: "fixed-rom",
          label: "last 16 KiB, or mirror (NROM-128)",
        },
      ],
      ppu: [{ start: 0x0000, size: 0x2000, kind: "fixed-rom", label: "8 KiB CHR ROM" }],
      nametables: "solder-pad",
    },
    references: [
      { label: "NESdev Wiki: NROM", url: `${NESDEV}NROM` },
      REF_HISTORY,
      REF_MIRRORING,
      REF_BOARD_TABLE,
    ],
  },

  // ---------------------------------------------------------------- UxROM
  {
    id: "uxrom",
    name: "UxROM",
    wiki: `${NESDEV}UxROM`,
    aka: ["UNROM", "UOROM", "HVC-UNROM", "NES-UNROM", "NES-UOROM"],
    mappers: [2],
    family: "nintendo-discrete",
    maker: "Nintendo",
    year: 1986,
    region: "worldwide",
    bankingChip: "74HC161 + 74HC32",
    diagram: {
      connector: 72,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "64–128 KiB (UNROM), 256 KiB (UOROM)",
          note: "Up to sixteen 16 KiB banks. The last one is always visible at $C000–$FFFF.",
        },
        {
          kind: "chr-ram",
          label: "CHR RAM",
          size: "8 KiB",
          note: "The pattern tables. The game fills it with tiles copied from program ROM.",
        },
        {
          kind: "logic",
          label: "74HC161",
          size: "",
          note: "A counter used as a 4-bit latch: it holds the bank number written to $8000–$FFFF.",
        },
        {
          kind: "logic",
          label: "74HC32",
          size: "",
          note: "Quad OR gate. ORs each latch bit with CPU A14 so that $C000–$FFFF always reads the last bank.",
        },
        CIC_CHIP,
      ],
      taps: [
        { signal: "cpu-data", pins: "D0–D2 (UNROM), D0–D3 (UOROM)" },
        { signal: "romsel", pins: "/ROMSEL (writes to $8000–$FFFF)" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "cpu-address", pins: "A14 (fixed-bank select through the OR gates)" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing" },
        { start: 0x8000, size: 0x4000, kind: "switchable-rom", label: "16 KiB bank" },
        { start: 0xc000, size: 0x4000, kind: "fixed-rom", label: "last bank" },
      ],
      ppu: [{ start: 0x0000, size: 0x2000, kind: "ram", label: "8 KiB CHR RAM" }],
      nametables: "solder-pad",
    },
    references: [
      { label: "NESdev Wiki: UxROM", url: `${NESDEV}UxROM` },
      { label: "NESdev Wiki: Programming UNROM", url: `${NESDEV}Programming_UNROM` },
      REF_HISTORY,
      REF_BUS_CONFLICT,
      REF_SUBMAPPERS,
      REF_BOARD_TABLE,
      { label: "Wikipedia: Family Computer", url: "https://en.wikipedia.org/wiki/Family_Computer" },
      REF_WP_MMC,
    ],
  },

  // ---------------------------------------------------------------- Mapper 180
  {
    id: "unrom-180",
    name: "UNROM with 74HC08 (Crazy Climber)",
    wiki: `${NESDEV}INES_Mapper_180`,
    aka: ["UNROM-180", "iNES mapper 180"],
    mappers: [180],
    family: "nintendo-discrete",
    maker: "Nichibutsu",
    year: 1986,
    region: "JP",
    bankingChip: "74HC161 + 74HC08",
    diagram: {
      connector: 60,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "128 KiB",
          note: "Eight 16 KiB banks. The first one is always visible at $8000–$BFFF.",
        },
        {
          kind: "chr-ram",
          label: "CHR RAM",
          size: "8 KiB",
          note: "The UNROM board's pattern-table RAM, filled by the program.",
        },
        {
          kind: "logic",
          label: "74HC161",
          size: "",
          note: "Holds the bank number written to $8000–$FFFF.",
        },
        {
          kind: "logic",
          label: "74HC08",
          size: "",
          note: "Quad AND gate. ANDs each latch bit with CPU A14 so that $8000–$BFFF always reads the first bank.",
        },
      ],
      taps: [
        { signal: "cpu-data", pins: "D0–D2" },
        { signal: "romsel", pins: "/ROMSEL (writes to $8000–$FFFF)" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "cpu-address", pins: "A14 (fixed-bank select through the AND gates)" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing" },
        { start: 0x8000, size: 0x4000, kind: "fixed-rom", label: "first bank" },
        { start: 0xc000, size: 0x4000, kind: "switchable-rom", label: "16 KiB bank" },
      ],
      ppu: [{ start: 0x0000, size: 0x2000, kind: "ram", label: "8 KiB CHR RAM" }],
      nametables: "solder-pad",
    },
    references: [
      { label: "NESdev Wiki: INES Mapper 180", url: `${NESDEV}INES_Mapper_180` },
      { label: "NESdev Wiki: UxROM", url: `${NESDEV}UxROM` },
      { label: "NESdev Wiki: Programming UNROM", url: `${NESDEV}Programming_UNROM` },
      { label: "NESdev Wiki: List of mappers", url: `${NESDEV}INES_mappers` },
      { label: "Wikipedia: Crazy Climber", url: "https://en.wikipedia.org/wiki/Crazy_Climber" },
    ],
  },

  // ---------------------------------------------------------------- CNROM
  {
    id: "cnrom",
    name: "CNROM",
    wiki: `${NESDEV}CNROM`,
    aka: ["NES-CNROM", "HVC-CNROM"],
    mappers: [3],
    family: "nintendo-discrete",
    maker: "Nintendo, Bandai, Konami and others",
    year: 1985,
    region: "worldwide",
    bankingChip: "74HC161",
    diagram: {
      connector: 72,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "16 or 32 KiB",
          note: "Not banked. The SL/CL pads select the size.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM",
          size: "up to 32 KiB",
          note: "Four 8 KiB banks; one at a time fills the PPU's pattern tables.",
        },
        {
          kind: "logic",
          label: "74HC161",
          size: "",
          note: "A counter used as a latch: its outputs drive CHR A13–A14 (and, on Japanese boards, the security diodes).",
        },
        CIC_CHIP,
      ],
      taps: [
        { signal: "cpu-data", pins: "D0–D1 (D4–D5 for the security diodes)" },
        { signal: "romsel", pins: "/ROMSEL (writes to $8000–$FFFF)" },
        { signal: "cpu-rw", pins: "R/W" },
      ],
      cpu: [
        {
          start: 0x6000,
          size: 0x2000,
          kind: "open",
          label: "nothing (2 KiB RAM on one Namco game)",
        },
        { start: 0x8000, size: 0x8000, kind: "fixed-rom", label: "16 or 32 KiB PRG ROM" },
      ],
      ppu: [{ start: 0x0000, size: 0x2000, kind: "switchable-rom", label: "8 KiB CHR bank" }],
      nametables: "solder-pad",
    },
    references: [
      { label: "NESdev Wiki: CNROM", url: `${NESDEV}CNROM` },
      REF_HISTORY,
      REF_WP_MMC,
      REF_BUS_CONFLICT,
      REF_SUBMAPPERS,
      REF_BOARD_TABLE,
    ],
  },

  // ---------------------------------------------------------------- AxROM
  {
    id: "axrom",
    name: "AxROM",
    wiki: `${NESDEV}AxROM`,
    aka: ["ANROM", "AN1ROM", "AMROM", "AOROM", "NES-ANROM", "NES-AOROM"],
    mappers: [7],
    family: "nintendo-discrete",
    maker: "Nintendo",
    year: 1987,
    region: "worldwide",
    bankingChip: "74HC161",
    diagram: {
      connector: 72,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "64–256 KiB",
          note: "Switched 32 KiB at a time. Some AOROM mask ROMs have an extra chip enable tied to R/W to avoid bus conflicts.",
        },
        {
          kind: "chr-ram",
          label: "CHR RAM",
          size: "8 KiB",
          note: "The pattern tables, filled by the program; not banked.",
        },
        {
          kind: "logic",
          label: "74HC161",
          size: "",
          note: "A counter used as a 4-bit latch: three bits pick the program bank, one drives CIRAM A10.",
        },
        {
          kind: "logic",
          label: "74HC02",
          size: "",
          note: "ANROM and AN1ROM only: quad NOR gate that disables the program ROM during writes, so there are no bus conflicts.",
        },
        CIC_CHIP,
      ],
      taps: [
        { signal: "cpu-data", pins: "D0–D2 and D4" },
        { signal: "romsel", pins: "/ROMSEL (writes to $8000–$FFFF)" },
        { signal: "cpu-rw", pins: "R/W (also disables the ROM on ANROM)" },
        { signal: "ciram-a10", pins: "driven by latch bit 4" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing" },
        { start: 0x8000, size: 0x8000, kind: "switchable-rom", label: "32 KiB bank" },
      ],
      ppu: [{ start: 0x0000, size: 0x2000, kind: "ram", label: "8 KiB CHR RAM" }],
      nametables: "single-screen",
    },
    references: [
      { label: "NESdev Wiki: AxROM", url: `${NESDEV}AxROM` },
      REF_HISTORY,
      REF_MIRRORING,
      REF_BUS_CONFLICT,
      REF_SUBMAPPERS,
      REF_BOARD_TABLE,
    ],
  },

  // ---------------------------------------------------------------- GxROM
  {
    id: "gxrom",
    name: "GxROM",
    wiki: `${NESDEV}GxROM`,
    aka: ["GNROM", "MHROM", "NES-GNROM", "NES-MHROM"],
    mappers: [66],
    family: "nintendo-discrete",
    maker: "Nintendo",
    year: 1986,
    region: "worldwide",
    bankingChip: "74HC161",
    diagram: {
      connector: 72,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "64–128 KiB",
          note: "Switched 32 KiB at a time.",
        },
        { kind: "chr-rom", label: "CHR ROM", size: "16–32 KiB", note: "Switched 8 KiB at a time." },
        {
          kind: "logic",
          label: "74HC161",
          size: "",
          note: "A counter used as a 4-bit latch: two bits pick the program bank and two the CHR bank. MHROM was often a glop-top instead.",
        },
        CIC_CHIP,
      ],
      taps: [
        { signal: "cpu-data", pins: "D0–D1 (CHR) and D4–D5 (PRG)" },
        { signal: "romsel", pins: "/ROMSEL (writes to $8000–$FFFF)" },
        { signal: "cpu-rw", pins: "R/W" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing" },
        { start: 0x8000, size: 0x8000, kind: "switchable-rom", label: "32 KiB bank" },
      ],
      ppu: [{ start: 0x0000, size: 0x2000, kind: "switchable-rom", label: "8 KiB CHR bank" }],
      nametables: "solder-pad",
    },
    references: [
      { label: "NESdev Wiki: GxROM", url: `${NESDEV}GxROM` },
      REF_HISTORY,
      REF_BOARD_TABLE,
    ],
  },

  // ---------------------------------------------------------------- BNROM
  {
    id: "bnrom",
    name: "BNROM",
    wiki: `${NESDEV}BNROM`,
    aka: ["NES-BNROM", "Irem I-IM", "BxROM"],
    mappers: [34],
    family: "nintendo-discrete",
    maker: "Irem and Nintendo",
    year: 1986,
    region: "worldwide",
    bankingChip: "74HC161",
    diagram: {
      connector: 72,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "128 KiB",
          note: "Four 32 KiB banks, one visible at a time.",
        },
        {
          kind: "chr-ram",
          label: "CHR RAM",
          size: "8 KiB",
          note: "The pattern tables, filled by the program; not banked.",
        },
        {
          kind: "logic",
          label: "74HC161",
          size: "",
          note: "A counter used as a latch; only its two low bits are connected, picking the program bank.",
        },
        CIC_CHIP,
      ],
      taps: [
        { signal: "cpu-data", pins: "D0–D1" },
        { signal: "romsel", pins: "/ROMSEL (writes to $8000–$FFFF)" },
        { signal: "cpu-rw", pins: "R/W" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing" },
        { start: 0x8000, size: 0x8000, kind: "switchable-rom", label: "32 KiB bank" },
      ],
      ppu: [{ start: 0x0000, size: 0x2000, kind: "ram", label: "8 KiB CHR RAM" }],
      nametables: "solder-pad",
    },
    references: [
      { label: "NESdev Wiki: INES Mapper 034", url: `${NESDEV}INES_Mapper_034` },
      {
        label: "NESdev Wiki (archived copy): BNROM",
        url: "https://nesdev-wiki.nes.science/wikipages/BNROM.xhtml",
      },
      REF_HISTORY,
      REF_SUBMAPPERS,
      { label: "NESdev Wiki: AxROM", url: `${NESDEV}AxROM` },
      REF_BOARD_TABLE,
    ],
  },

  // ---------------------------------------------------------------- CPROM
  {
    id: "cprom",
    name: "CPROM",
    wiki: `${NESDEV}CPROM`,
    aka: ["NES-CPROM"],
    mappers: [13],
    family: "nintendo-discrete",
    maker: "Nintendo",
    year: 1991,
    region: "NA",
    bankingChip: "74HC161",
    diagram: {
      connector: 72,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "32 KiB",
          note: "Not banked; a standard 28-pin ROM.",
        },
        {
          kind: "chr-ram",
          label: "6264",
          size: "8 KiB",
          note: "First of two static RAMs that make up the 16 KiB of CHR RAM.",
        },
        { kind: "chr-ram", label: "6264", size: "8 KiB", note: "Second CHR RAM chip." },
        {
          kind: "logic",
          label: "74HC161",
          size: "",
          note: "Used as a 4-bit latch; holds the page number for $1000–$1FFF.",
        },
        {
          kind: "logic",
          label: "74HC08",
          size: "",
          note: "Quad 2-input AND gate, part of the page-select logic.",
        },
        {
          kind: "logic",
          label: "74HC04",
          size: "",
          note: "Hex inverter that makes the two RAMs act as one 16 KiB block.",
        },
        CIC_CHIP,
      ],
      taps: [
        { signal: "cpu-data", pins: "D0–D1" },
        { signal: "romsel", pins: "/ROMSEL (writes to $8000–$FFFF)" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "ppu-address", pins: "A12 (fixed page 0 or the latched page)" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing" },
        { start: 0x8000, size: 0x8000, kind: "fixed-rom", label: "32 KiB PRG ROM" },
      ],
      ppu: [
        { start: 0x0000, size: 0x1000, kind: "ram", label: "CHR RAM page 0" },
        { start: 0x1000, size: 0x1000, kind: "switchable-ram", label: "CHR RAM page 0–3" },
      ],
      nametables: "solder-pad",
    },
    references: [
      { label: "NESdev Wiki: CPROM", url: `${NESDEV}CPROM` },
      { label: "NESdev Wiki: Videomation", url: `${NESDEV}Videomation` },
      { label: "Wikipedia: Videomation", url: "https://en.wikipedia.org/wiki/Videomation" },
      REF_BOARD_TABLE,
    ],
  },

  // ---------------------------------------------------------------- Mapper 78
  {
    id: "mapper-78",
    name: "Mapper 78 (Holy Diver and Cosmo Carrier)",
    wiki: `${NESDEV}INES_Mapper_078`,
    aka: ["iNES mapper 78", "submapper 1 (Cosmo Carrier)", "submapper 3 (Holy Diver)"],
    mappers: [78],
    family: "japan-licensee",
    maker: "Jaleco (Cosmo Carrier) and Irem (Holy Diver)",
    year: 1987,
    region: "JP",
    bankingChip: "2 × 74HC161 + 74HC32",
    diagram: {
      connector: 60,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "128 KiB",
          note: "Eight 16 KiB banks; the last is fixed at $C000–$FFFF.",
        },
        { kind: "chr-rom", label: "CHR ROM", size: "128 KiB", note: "Sixteen 8 KiB banks." },
        { kind: "logic", label: "74HC161", size: "", note: "First half of the 8-bit bank latch." },
        { kind: "logic", label: "74HC161", size: "", note: "Second half of the 8-bit bank latch." },
        {
          kind: "logic",
          label: "74HC32",
          size: "",
          note: "Quad OR gate that fixes the last program bank at $C000–$FFFF, as on UNROM.",
        },
        {
          kind: "logic",
          label: "74HC00",
          size: "",
          note: "Holy Diver only: used as a 2:1 multiplexer feeding PPU A10 or A11 to CIRAM A10.",
        },
        {
          kind: "logic",
          label: "74HC245",
          size: "",
          note: "Holy Diver only: a bus transceiver added to compensate for a slow CHR ROM.",
        },
      ],
      taps: [
        { signal: "cpu-data", pins: "D0–D7" },
        { signal: "romsel", pins: "/ROMSEL (writes to $8000–$FFFF)" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "cpu-address", pins: "A14 (fixed-bank select through the OR gates)" },
        { signal: "ppu-address", pins: "A10 and A11 (Holy Diver's mirroring multiplexer)" },
        {
          signal: "ciram-a10",
          pins: "latch bit 3, directly (Cosmo Carrier) or through the multiplexer (Holy Diver)",
        },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing" },
        { start: 0x8000, size: 0x4000, kind: "switchable-rom", label: "16 KiB bank" },
        { start: 0xc000, size: 0x4000, kind: "fixed-rom", label: "last bank" },
      ],
      ppu: [{ start: 0x0000, size: 0x2000, kind: "switchable-rom", label: "8 KiB CHR bank" }],
      nametables: "mapper",
    },
    references: [
      { label: "NESdev Wiki: INES Mapper 078", url: `${NESDEV}INES_Mapper_078` },
      { label: "NESdev Wiki: INES Mapper 152", url: `${NESDEV}INES_Mapper_152` },
      REF_SUBMAPPERS,
      {
        label: "Wikipedia: Holy Diver (video game)",
        url: "https://en.wikipedia.org/wiki/Holy_Diver_(video_game)",
      },
      {
        label: "Japanese Wikipedia: 宇宙船コスモキャリア (Uchuusen: Cosmo Carrier)",
        url: "https://ja.wikipedia.org/wiki/宇宙船コスモキャリア",
      },
    ],
  },

  // ---------------------------------------------------------------- Irem G-101
  {
    id: "irem-g101",
    name: "Irem G-101",
    wiki: `${NESDEV}INES_Mapper_032`,
    aka: ["G-101", "iNES mapper 32"],
    mappers: [32],
    family: "japan-licensee",
    maker: "Irem",
    year: undefined,
    region: "JP",
    bankingChip: "Irem G-101",
    diagram: {
      connector: 60,
      chips: [
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "",
          note: "Seen through four 8 KiB windows, two switchable and two fixed to the last banks.",
        },
        { kind: "chr-rom", label: "CHR ROM", size: "", note: "Seen through eight 1 KiB banks." },
        {
          kind: "mapper",
          label: "Irem G-101",
          size: "52-pin DIP",
          note: "Holds the program and CHR bank registers and drives the nametable mirroring.",
        },
      ],
      taps: [
        { signal: "cpu-address", pins: "A12–A14 (register select), A0–A2 (CHR registers)" },
        { signal: "cpu-data", pins: "D0–D7" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "romsel", pins: "/ROMSEL" },
        { signal: "ppu-address", pins: "A10–A12 (1 KiB CHR bank select)" },
        { signal: "ciram-a10", pins: "mirroring (tied high on Major League)" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing documented" },
        { start: 0x8000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank (mode 0)" },
        { start: 0xa000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xc000, size: 0x2000, kind: "fixed-rom", label: "second-last bank (mode 0)" },
        { start: 0xe000, size: 0x2000, kind: "fixed-rom", label: "last bank" },
      ],
      ppu: [
        { start: 0x0000, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank" },
        { start: 0x0400, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank" },
        { start: 0x0800, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank" },
        { start: 0x0c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank" },
        { start: 0x1000, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank" },
        { start: 0x1400, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank" },
        { start: 0x1800, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank" },
        { start: 0x1c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB bank" },
      ],
      nametables: "mapper",
    },
    references: [
      { label: "NESdev Wiki: INES Mapper 032", url: `${NESDEV}INES_Mapper_032` },
      REF_SUBMAPPERS,
      REF_BOARD_TABLE,
      {
        label: "NESdev Wiki: Cartridge board reference",
        url: `${NESDEV}Cartridge_board_reference`,
      },
      { label: "Wikipedia: Image Fight", url: "https://en.wikipedia.org/wiki/Image_Fight" },
      {
        label: "Japanese Wikipedia: メジャーリーグ (ゲーム)",
        url: "https://ja.wikipedia.org/wiki/メジャーリーグ_(ゲーム)",
      },
    ],
  },
];
