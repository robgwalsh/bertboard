import { NESDEV } from "./sources";
import type { BoardEntry } from "./types";

/** Famicom licensees' own banking chips. */
export const LICENSEE_BOARDS: readonly BoardEntry[] = [
  // ---------------------------------------------------------------------------
  // Sunsoft FME-7 / 5A / 5B
  // ---------------------------------------------------------------------------
  {
    id: "sunsoft-fme7",
    name: "Sunsoft FME-7 / 5A / 5B",
    wiki: `${NESDEV}Sunsoft_FME-7`,
    aka: ["FME-7", "Sunsoft 5A", "Sunsoft 5B", "JLROM", "JSROM", "NES-BTR"],
    mappers: [69],
    family: "japan-licensee",
    maker: "Sunsoft",
    year: undefined,
    region: "worldwide",
    bankingChip: "FME-7 / 5A / 5B",
    diagram: {
      connector: 60,
      chips: [
        {
          kind: "mapper",
          label: "FME-7 / 5A / 5B",
          size: "44-pin QFP",
          note: "Does all the banking and the cycle-counting IRQ. On the 5B it also holds the YM2149F-style sound generator and an amplifier stage.",
        },
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "up to 512 KiB (FME-7), 256 KiB (5A/5B)",
          note: "Seen through four 8 KiB windows; Sunsoft's boards carried 128 or 256 KiB.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM",
          size: "up to 256 KiB",
          note: "Banked in eight 1 KiB slices.",
        },
        {
          kind: "prg-ram",
          label: "PRG RAM",
          size: "8 KiB (some boards)",
          note: "Mapped at $6000–$7FFF by command 8; the chip drives its +CE enable line.",
        },
        {
          kind: "battery",
          label: "Battery",
          size: "",
          note: "Only on save-game boards such as Barcode World and Dodge Danpei 2.",
        },
      ],
      taps: [
        { signal: "cpu-address", pins: "A13–A14 (register select)" },
        { signal: "romsel", pins: "/ROMSEL" },
        { signal: "cpu-data", pins: "D0–D7" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "m2", pins: "M2 (IRQ counter clock)" },
        { signal: "irq", pins: "/IRQ" },
        { signal: "ppu-address", pins: "A10–A13" },
        { signal: "ppu-rd", pins: "PPU /RD" },
        { signal: "ciram-a10", pins: "CHR/CIRAM A10 (mirroring)" },
        { signal: "audio", pins: "Pin 45 audio in, pin 46 mixed audio out (5B only)" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "switchable-ram", label: "8 KiB PRG RAM or ROM bank" },
        { start: 0x8000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xa000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xc000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xe000, size: 0x2000, kind: "fixed-rom", label: "last bank" },
      ],
      ppu: [
        { start: 0x0000, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0400, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0800, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1000, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1400, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1800, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
      ],
      nametables: "mapper",
    },
    references: [
      { label: "NESdev Wiki: Sunsoft FME-7", url: `${NESDEV}Sunsoft_FME-7` },
      { label: "NESdev Wiki: Sunsoft 5B audio", url: `${NESDEV}Sunsoft_5B_audio` },
      { label: "NESdev Wiki: Sunsoft 5 pinout", url: `${NESDEV}Sunsoft_5_pinout` },
      { label: "NESdev Wiki: JxROM", url: `${NESDEV}JxROM` },
      {
        label: "NESdev Wiki: List of games with expansion audio",
        url: `${NESDEV}List_of_games_with_expansion_audio`,
      },
      { label: "NESdev Wiki: Cartridge connector", url: `${NESDEV}Cartridge_connector` },
      { label: "Wikipedia: Sun Corporation", url: "https://en.wikipedia.org/wiki/Sun_Corporation" },
      { label: "Wikipedia: Gimmick!", url: "https://en.wikipedia.org/wiki/Gimmick!" },
      {
        label: "Wikipedia: Batman: Return of the Joker",
        url: "https://en.wikipedia.org/wiki/Batman:_Return_of_the_Joker",
      },
    ],
  },

  // ---------------------------------------------------------------------------
  // Sunsoft-4
  // ---------------------------------------------------------------------------
  {
    id: "sunsoft-4",
    name: "Sunsoft-4",
    wiki: `${NESDEV}INES_Mapper_068`,
    aka: ["Sunsoft 4"],
    mappers: [68],
    family: "japan-licensee",
    maker: "Sunsoft",
    year: undefined,
    region: "JP",
    bankingChip: "Sunsoft-4",
    diagram: {
      connector: 60,
      chips: [
        {
          kind: "mapper",
          label: "Sunsoft-4",
          size: "40-pin DIP",
          note: "Banks PRG and CHR and can switch the console's nametable RAM off so CHR ROM takes its place. Built on an NEC µPD65006 gate array.",
        },
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "up to 256 KiB",
          note: "A 16 KiB switchable bank at $8000 and the last 16 KiB fixed at $C000.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM",
          size: "up to 256 KiB",
          note: "Pattern tables in 2 KiB banks, plus 1 KiB nametable pages. The US After Burner splits it over two 28-pin chips; Japanese boards use two 128 KiB or one 256 KiB ROM.",
        },
        {
          kind: "prg-ram",
          label: "PRG RAM",
          size: "up to 8 KiB",
          note: "At $6000–$7FFF, enabled by $F000 bit 4.",
        },
      ],
      taps: [
        { signal: "cpu-address", pins: "A12–A14 (register select)" },
        { signal: "romsel", pins: "/ROMSEL" },
        { signal: "cpu-data", pins: "D0–D6" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "m2", pins: "M2" },
        { signal: "ppu-address", pins: "A10–A13" },
        { signal: "ppu-rd", pins: "PPU /RD (into an OR gate for CHR ROM select)" },
        { signal: "ciram-ce", pins: "CIRAM /CS (ROM nametables)" },
        { signal: "ciram-a10", pins: "CIRAM A10 (shared with CHR A10)" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "ram", label: "8 KiB PRG RAM" },
        { start: 0x8000, size: 0x4000, kind: "switchable-rom", label: "16 KiB bank" },
        { start: 0xc000, size: 0x4000, kind: "fixed-rom", label: "last 16 KiB" },
      ],
      ppu: [
        { start: 0x0000, size: 0x0800, kind: "switchable-rom", label: "2 KiB" },
        { start: 0x0800, size: 0x0800, kind: "switchable-rom", label: "2 KiB" },
        { start: 0x1000, size: 0x0800, kind: "switchable-rom", label: "2 KiB" },
        { start: 0x1800, size: 0x0800, kind: "switchable-rom", label: "2 KiB" },
      ],
      nametables: "mapper",
    },
    references: [
      { label: "NESdev Wiki: iNES Mapper 068", url: `${NESDEV}INES_Mapper_068` },
      { label: "NESdev Wiki: Sunsoft 4 pinout", url: `${NESDEV}Sunsoft_4_pinout` },
      { label: "Wikipedia: Sun Corporation", url: "https://en.wikipedia.org/wiki/Sun_Corporation" },
      { label: "Wikipedia: After Burner", url: "https://en.wikipedia.org/wiki/After_Burner" },
    ],
  },

  // ---------------------------------------------------------------------------
  // Konami VRC1
  // ---------------------------------------------------------------------------
  {
    id: "konami-vrc1",
    name: "Konami VRC1",
    wiki: `${NESDEV}VRC1`,
    aka: ["VRC-1", "JF-20", "JF-22", "302114A", "350459", "4036"],
    mappers: [75],
    family: "japan-licensee",
    maker: "Konami",
    year: undefined,
    region: "JP",
    bankingChip: "VRC1",
    diagram: {
      connector: 60,
      chips: [
        {
          kind: "mapper",
          label: "VRC1",
          size: "28-pin DIP",
          note: "Latches the bank numbers and drives the high PRG and CHR address lines and CIRAM A10.",
        },
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "up to 128 KiB",
          note: "Three switchable 8 KiB windows plus a fixed last bank.",
        },
        { kind: "chr-rom", label: "CHR ROM", size: "up to 128 KiB", note: "Two 4 KiB banks." },
      ],
      taps: [
        { signal: "cpu-address", pins: "A12–A14 (register select)" },
        { signal: "romsel", pins: "/ROMSEL" },
        { signal: "cpu-data", pins: "D0–D3" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "ppu-address", pins: "A10–A13" },
        { signal: "ppu-rd", pins: "PPU /RD" },
        { signal: "ciram-a10", pins: "CIRAM A10 (mirroring)" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "open", label: "nothing" },
        { start: 0x8000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xa000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xc000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xe000, size: 0x2000, kind: "fixed-rom", label: "last bank" },
      ],
      ppu: [
        { start: 0x0000, size: 0x1000, kind: "switchable-rom", label: "4 KiB" },
        { start: 0x1000, size: 0x1000, kind: "switchable-rom", label: "4 KiB" },
      ],
      nametables: "mapper",
    },
    references: [
      { label: "NESdev Wiki: VRC1", url: `${NESDEV}VRC1` },
      { label: "NESdev Wiki: VRC1 pinout", url: `${NESDEV}VRC1_pinout` },
      { label: 'NESdev Wiki: VRC2 and VRC4 (meaning of "VRC")', url: `${NESDEV}VRC2_and_VRC4` },
      { label: "Wikipedia: Konami", url: "https://en.wikipedia.org/wiki/Konami" },
    ],
  },

  // ---------------------------------------------------------------------------
  // Konami VRC2 and VRC4
  // ---------------------------------------------------------------------------
  {
    id: "konami-vrc2-vrc4",
    name: "Konami VRC2 and VRC4",
    wiki: `${NESDEV}VRC2_and_VRC4`,
    aka: ["VRC2", "VRC4", "VRC2a", "VRC2b", "VRC2c", "VRC4a", "VRC4b", "VRC4c", "VRC4d", "VRC4e"],
    mappers: [21, 22, 23, 25],
    family: "japan-licensee",
    maker: "Konami",
    year: undefined,
    region: "JP",
    bankingChip: "VRC2 / VRC4",
    diagram: {
      connector: 60,
      chips: [
        {
          kind: "mapper",
          label: "VRC2 / VRC4",
          size: "40-pin DIP",
          note: "Two of its pins pick registers; which CPU address lines feed them depends on the board. The VRC4 adds the IRQ and RAM decoding.",
        },
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "up to 256 KiB",
          note: "Two switchable 8 KiB banks; the rest fixed to the end of the ROM.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM",
          size: "up to 256 KiB (VRC2), 512 KiB (VRC4)",
          note: "Eight 1 KiB banks.",
        },
        {
          kind: "prg-ram",
          label: "PRG RAM",
          size: "2 KiB or 8 KiB (optional)",
          note: "VRC4 boards with RAM map 2 KiB at $6000–$6FFF, or 8 KiB through an extra circuit. Of the VRC2 boards, only 351948 has RAM.",
        },
      ],
      taps: [
        {
          signal: "cpu-address",
          pins: "A12–A14, plus two of A0–A7 for register select (varies by board)",
        },
        { signal: "romsel", pins: "/ROMSEL" },
        { signal: "cpu-data", pins: "D0–D4" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "m2", pins: "M2" },
        { signal: "irq", pins: "/IRQ (VRC4 only)" },
        { signal: "ppu-address", pins: "A10–A12, A13 into an OR gate" },
        { signal: "ppu-rd", pins: "PPU /RD (OR gate for CHR /CE)" },
        { signal: "ciram-a10", pins: "CIRAM A10 (mirroring)" },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "ram", label: "optional RAM (VRC2: 1-bit latch)" },
        {
          start: 0x8000,
          size: 0x2000,
          kind: "switchable-rom",
          label: "8 KiB bank (VRC4 swap: 2nd-last)",
        },
        { start: 0xa000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        {
          start: 0xc000,
          size: 0x2000,
          kind: "fixed-rom",
          label: "2nd-last bank (VRC4 swap: switchable)",
        },
        { start: 0xe000, size: 0x2000, kind: "fixed-rom", label: "last bank" },
      ],
      ppu: [
        { start: 0x0000, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0400, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0800, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1000, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1400, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1800, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
      ],
      nametables: "mapper",
    },
    references: [
      { label: "NESdev Wiki: VRC2 and VRC4", url: `${NESDEV}VRC2_and_VRC4` },
      { label: "NESdev Wiki: VRC2 pinout", url: `${NESDEV}VRC2_pinout` },
      { label: "NESdev Wiki: VRC IRQ", url: `${NESDEV}VRC_IRQ` },
    ],
  },

  // ---------------------------------------------------------------------------
  // Konami VRC6
  // ---------------------------------------------------------------------------
  {
    id: "konami-vrc6",
    name: "Konami VRC6",
    wiki: `${NESDEV}VRC6`,
    aka: ["VRC VI", "VRC6a", "VRC6b", "053328", "053329", "053330", "351951", "351949A"],
    mappers: [24, 26],
    family: "japan-licensee",
    maker: "Konami",
    year: 1989,
    region: "JP",
    bankingChip: "VRC6",
    diagram: {
      connector: 60,
      chips: [
        {
          kind: "mapper",
          label: "VRC VI",
          size: "48-pin DIP",
          note: "Banks PRG and CHR, runs the IRQ and generates two pulse channels and a sawtooth. A resistor-ladder DAC on the board turns its 6-bit output into sound.",
        },
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "up to 256 KiB",
          note: "A 16 KiB and an 8 KiB switchable window, plus the fixed last 8 KiB.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM",
          size: "up to 256 KiB",
          note: "Eight 1 KiB banks in the mode the games used.",
        },
        {
          kind: "prg-ram",
          label: "PRG RAM",
          size: "8 KiB",
          note: "At $6000–$7FFF, enabled by $B003 bit 7.",
        },
      ],
      taps: [
        { signal: "cpu-address", pins: "A0, A1 (swapped on VRC6b), A12–A14" },
        { signal: "romsel", pins: "/ROMSEL" },
        { signal: "cpu-data", pins: "D0–D7" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "m2", pins: "M2" },
        { signal: "irq", pins: "/IRQ" },
        { signal: "ppu-address", pins: "A10–A13" },
        { signal: "ppu-rd", pins: "PPU /RD" },
        { signal: "ciram-ce", pins: "CIRAM /CE (for ROM nametables, unused by the games)" },
        { signal: "ciram-a10", pins: "CHR/CIRAM A10" },
        {
          signal: "audio",
          pins: "Pin 45 from 2A03 and pin 46 to RF, through the 6-bit resistor DAC",
        },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "ram", label: "8 KiB PRG RAM" },
        { start: 0x8000, size: 0x4000, kind: "switchable-rom", label: "16 KiB bank" },
        { start: 0xc000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xe000, size: 0x2000, kind: "fixed-rom", label: "last bank" },
      ],
      ppu: [
        { start: 0x0000, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0400, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0800, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1000, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1400, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1800, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
      ],
      nametables: "mapper",
    },
    references: [
      { label: "NESdev Wiki: VRC6", url: `${NESDEV}VRC6` },
      { label: "NESdev Wiki: VRC6 audio", url: `${NESDEV}VRC6_audio` },
      { label: "NESdev Wiki: VRC6 pinout", url: `${NESDEV}VRC6_pinout` },
      { label: "NESdev Wiki: VRC IRQ", url: `${NESDEV}VRC_IRQ` },
      { label: "NESdev Wiki: Cartridge connector", url: `${NESDEV}Cartridge_connector` },
      {
        label: "Wikipedia: Castlevania III: Dracula's Curse",
        url: "https://en.wikipedia.org/wiki/Castlevania_III:_Dracula%27s_Curse",
      },
      {
        label: "Wikipedia: Madara (manga) (Famicom game release date)",
        url: "https://en.wikipedia.org/wiki/Madara_(manga)",
      },
      {
        label: "Wikipedia: Esper Dream (sequel's release date)",
        url: "https://en.wikipedia.org/wiki/Esper_Dream",
      },
    ],
  },

  // ---------------------------------------------------------------------------
  // Konami VRC7
  // ---------------------------------------------------------------------------
  {
    id: "konami-vrc7",
    name: "Konami VRC7",
    wiki: `${NESDEV}VRC7`,
    aka: ["VRC VII", "053982", "VRC7a", "VRC7b", "352402", "353429"],
    mappers: [85],
    family: "japan-licensee",
    maker: "Konami",
    year: undefined,
    region: "JP",
    bankingChip: "VRC7",
    diagram: {
      connector: 60,
      chips: [
        {
          kind: "mapper",
          label: "VRC VII 053982",
          size: "48-pin DIP",
          note: "Banks PRG and CHR, runs the IRQ, and contains the six-channel FM synthesiser. On Lagrange Point an external 3.58 MHz resonator clocks the sound, and a ceramic daughterboard mixes it with the console's.",
        },
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "up to 512 KiB",
          note: "Three switchable 8 KiB windows plus the fixed last bank.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM or RAM",
          size: "up to 256 KiB",
          note: "Eight 1 KiB banks; banking works with CHR RAM too.",
        },
        {
          kind: "prg-ram",
          label: "PRG RAM",
          size: "8 KiB",
          note: "At $6000–$7FFF, write-protected unless $E000 bit 7 is set.",
        },
      ],
      taps: [
        {
          signal: "cpu-address",
          pins: "A12–A14, A5 (sound), and A4 (VRC7a) or A3 (VRC7b) for register pairs",
        },
        { signal: "romsel", pins: "/ROMSEL" },
        { signal: "cpu-data", pins: "D0–D7" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "m2", pins: "M2" },
        { signal: "irq", pins: "/IRQ" },
        { signal: "ppu-address", pins: "A10–A12" },
        { signal: "ciram-a10", pins: "CIRAM A10 (mirroring)" },
        {
          signal: "audio",
          pins: "Pin 45 from 2A03 and pin 46 to RF, through the mixing daughterboard (Lagrange Point only)",
        },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "ram", label: "8 KiB PRG RAM" },
        { start: 0x8000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xa000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xc000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xe000, size: 0x2000, kind: "fixed-rom", label: "last bank" },
      ],
      ppu: [
        { start: 0x0000, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0400, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0800, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1000, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1400, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1800, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
      ],
      nametables: "mapper",
    },
    references: [
      { label: "NESdev Wiki: VRC7", url: `${NESDEV}VRC7` },
      { label: "NESdev Wiki: VRC7 audio", url: `${NESDEV}VRC7_audio` },
      { label: "NESdev Wiki: VRC7 pinout", url: `${NESDEV}VRC7_pinout` },
      { label: "NESdev Wiki: VRC IRQ", url: `${NESDEV}VRC_IRQ` },
      {
        label: "NESdev Wiki: List of games with expansion audio",
        url: `${NESDEV}List_of_games_with_expansion_audio`,
      },
      {
        label: "Wikipedia: Lagrange Point (video game)",
        url: "https://en.wikipedia.org/wiki/Lagrange_Point_(video_game)",
      },
      {
        label: "Wikipedia: Tiny Toon Adventures 2: Trouble in Wackyland",
        url: "https://en.wikipedia.org/wiki/Tiny_Toon_Adventures_2:_Trouble_in_Wackyland",
      },
    ],
  },

  // ---------------------------------------------------------------------------
  // Bandai FCG
  // ---------------------------------------------------------------------------
  {
    id: "bandai-fcg",
    name: "Bandai FCG",
    wiki: `${NESDEV}Bandai_FCG_board`,
    aka: ["FCG-1", "FCG-2", "LZ93D50", "BA-JUMP2", "Datach Joint ROM System"],
    mappers: [16, 153, 157, 159],
    family: "japan-licensee",
    maker: "Bandai",
    year: undefined,
    region: "JP",
    bankingChip: "FCG-1 / FCG-2 / LZ93D50",
    diagram: {
      connector: 60,
      chips: [
        {
          kind: "mapper",
          label: "FCG-1/2 or LZ93D50",
          size: "42-pin or 52-pin DIP",
          note: "Banks PRG and CHR and runs the 16-bit cycle IRQ. The LZ93D50 also drives the EEPROM's I²C lines.",
        },
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "up to 256 KiB (512 KiB on BA-JUMP2)",
          note: "A 16 KiB switchable bank and the fixed last 16 KiB.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM",
          size: "up to 256 KiB",
          note: "Eight 1 KiB banks. The Datach and Famicom Jump II use 8 KiB of unbanked CHR RAM instead.",
        },
        {
          kind: "prg-ram",
          label: "Serial EEPROM",
          size: "128 or 256 bytes",
          note: "A 24C02 or X24C01 that holds saved games without a battery; read and written a bit at a time. Not mapped into memory.",
        },
      ],
      taps: [
        { signal: "cpu-address", pins: "A0–A3 (register select), A13–A14" },
        { signal: "romsel", pins: "/ROMSEL" },
        { signal: "cpu-data", pins: "D0–D7" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "m2", pins: "M2 (IRQ counter clock)" },
        { signal: "irq", pins: "/IRQ" },
        { signal: "ppu-address", pins: "A10–A13" },
        { signal: "ppu-rd", pins: "PPU /RD" },
        { signal: "ciram-a10", pins: "CIRAM A10 (mirroring)" },
      ],
      cpu: [
        {
          start: 0x6000,
          size: 0x2000,
          kind: "open",
          label: "registers (FCG-1/2) or EEPROM read; RAM on Famicom Jump II",
        },
        { start: 0x8000, size: 0x4000, kind: "switchable-rom", label: "16 KiB bank" },
        { start: 0xc000, size: 0x4000, kind: "fixed-rom", label: "last 16 KiB" },
      ],
      ppu: [
        { start: 0x0000, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0400, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0800, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1000, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1400, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1800, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
      ],
      nametables: "mapper",
    },
    references: [
      { label: "NESdev Wiki: Bandai FCG board", url: `${NESDEV}Bandai_FCG_board` },
      { label: "NESdev Wiki: iNES Mapper 016", url: `${NESDEV}INES_Mapper_016` },
      { label: "NESdev Wiki: iNES Mapper 153", url: `${NESDEV}INES_Mapper_153` },
      { label: "NESdev Wiki: iNES Mapper 157", url: `${NESDEV}INES_Mapper_157` },
      { label: "NESdev Wiki: iNES Mapper 159", url: `${NESDEV}INES_Mapper_159` },
      { label: "NESdev Wiki: Bandai FCG pinout", url: `${NESDEV}Bandai_FCG_pinout` },
      { label: "NESdev Wiki: Bandai LZ93D50 pinout", url: `${NESDEV}Bandai_LZ93D50_pinout` },
      { label: "Wikipedia: Bandai", url: "https://en.wikipedia.org/wiki/Bandai" },
      { label: "Wikipedia: Datach", url: "https://en.wikipedia.org/wiki/Datach" },
    ],
  },

  // ---------------------------------------------------------------------------
  // Jaleco SS88006
  // ---------------------------------------------------------------------------
  {
    id: "jaleco-ss88006",
    name: "Jaleco SS88006",
    wiki: `${NESDEV}INES_Mapper_018`,
    aka: ["SS 88006", "JF-23", "JF-24", "JF-25", "JF-27", "JF-29", "JF-37", "JF-40"],
    mappers: [18],
    family: "japan-licensee",
    maker: "Jaleco",
    year: undefined,
    region: "JP",
    bankingChip: "SS 88006",
    diagram: {
      connector: 60,
      chips: [
        {
          kind: "mapper",
          label: "SS 88006",
          size: "42-pin DIP",
          note: "Banks PRG and CHR from nibble-wide writes, runs the variable-width cycle IRQ, and drives the speech chip's control lines.",
        },
        {
          kind: "prg-rom",
          label: "PRG ROM",
          size: "up to 512 KiB",
          note: "Three switchable 8 KiB windows plus the fixed last bank.",
        },
        {
          kind: "chr-rom",
          label: "CHR ROM",
          size: "up to 256 KiB",
          note: "Eight 1 KiB banks. Jaleco's 32-pin CHR ROMs use their own non-standard pinout.",
        },
        {
          kind: "prg-ram",
          label: "PRG RAM",
          size: "8 KiB (some boards)",
          note: "At $6000–$7FFF, with separate enable and write-protect bits in $9002.",
        },
        {
          kind: "audio",
          label: "µPD7755C / µPD7756C",
          size: "",
          note: "NEC ADPCM speech player on some games, mixed into the console's audio.",
        },
        {
          kind: "logic",
          label: "7432",
          size: "",
          note: "Some boards: an OR gate that lets them use a 28-pin 128 KiB CHR ROM, because the one inside the mapper is too slow.",
        },
      ],
      taps: [
        { signal: "cpu-address", pins: "A0, A1, A12–A14" },
        { signal: "romsel", pins: "/ROMSEL" },
        { signal: "cpu-data", pins: "D0–D3" },
        { signal: "cpu-rw", pins: "R/W" },
        { signal: "m2", pins: "M2 (IRQ counter clock)" },
        { signal: "irq", pins: "/IRQ" },
        { signal: "ppu-address", pins: "A10–A12, A13 into an OR gate" },
        { signal: "ppu-rd", pins: "PPU /RD (OR gate for CHR select)" },
        { signal: "ciram-a10", pins: "CIRAM A10 (mirroring)" },
        {
          signal: "audio",
          pins: "Pin 45 from 2A03 and pin 46 to RF, mixed with the speech chip (speech games only)",
        },
      ],
      cpu: [
        { start: 0x6000, size: 0x2000, kind: "ram", label: "8 KiB PRG RAM (optional)" },
        { start: 0x8000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xa000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xc000, size: 0x2000, kind: "switchable-rom", label: "8 KiB bank" },
        { start: 0xe000, size: 0x2000, kind: "fixed-rom", label: "last bank" },
      ],
      ppu: [
        { start: 0x0000, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0400, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0800, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x0c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1000, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1400, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1800, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
        { start: 0x1c00, size: 0x0400, kind: "switchable-rom", label: "1 KiB" },
      ],
      nametables: "mapper",
    },
    references: [
      { label: "NESdev Wiki: iNES Mapper 018", url: `${NESDEV}INES_Mapper_018` },
      { label: "NESdev Wiki: Jaleco SS 88006 pinout", url: `${NESDEV}Jaleco_SS_88006_pinout` },
      {
        label: "NESdev Wiki: iNES Mapper 086 (µPD7756C speech chip)",
        url: `${NESDEV}INES_Mapper_086`,
      },
      {
        label: "NESdev Wiki: List of games with expansion audio",
        url: `${NESDEV}List_of_games_with_expansion_audio`,
      },
      { label: "Wikipedia: Jaleco", url: "https://en.wikipedia.org/wiki/Jaleco" },
      { label: "Wikipedia: Totally Rad", url: "https://en.wikipedia.org/wiki/Totally_Rad" },
    ],
  },
];
