import { entryForBoard } from "../boards/catalogue";
import { describe, expect, it } from "vitest";
import type { Cartridge } from "../emulator";
import { loadTestModule } from "../test/wasm";
import { chrSizes, partInfo, passiveInfo, supportInfo, type SupportPart } from "./hardware-parts";
import { PASSIVES } from "./motherboard";
import type { Chip } from "./xray-model";

const NROM: Cartridge = {
  mapper: 0,
  board: "NROM",
  bankingChip: undefined,
  prgRomLength: 32 * 1024,
  chrLength: 8 * 1024,
  chrRamLength: 0,
  chrIsRam: false,
  prgRamLength: 0,
  battery: false,
};

const CHIPS: readonly Chip[] = [
  "cpu",
  "ppu",
  "prg",
  "chr",
  "mapper",
  "wram",
  "vram",
  "decoder",
  "latch",
  "pad1",
  "pad2",
];

describe("partInfo", () => {
  it("explains every part on the board", () => {
    for (const chip of CHIPS) {
      const info = partInfo(chip, NROM);
      expect(info.name).not.toBe("");
      expect(info.part).not.toBe("");
      expect(info.paragraphs.length).toBeGreaterThan(0);
      expect(info.facts.length).toBeGreaterThan(0);
    }
  });

  it("names the parts as the hardware's documentation does", () => {
    expect(partInfo("cpu", NROM).part).toBe("Ricoh RP2A03");
    expect(partInfo("ppu", NROM).part).toBe("Ricoh RP2C02");
    expect(partInfo("decoder", NROM).part).toBe("74LS139");
    expect(partInfo("latch", NROM).part).toBe("74LS373");
  });

  it("describes this cartridge's memory", () => {
    expect(partInfo("prg", NROM).facts).toContainEqual({
      label: "This cartridge",
      value: "32 KiB",
    });
    const chrRam = partInfo("chr", { ...NROM, chrRamLength: 8 * 1024, chrIsRam: true });
    expect(chrRam.name).toBe("Tile graphics (RAM)");
    expect(chrRam.paragraphs.join(" ")).toContain("copies its tiles in through $2007");
  });

  it("counts character ROM and RAM apart when a board has both", () => {
    const tqrom = { ...NROM, chrLength: 72 * 1024, chrRamLength: 8 * 1024 };
    expect(chrSizes(tqrom)).toBe("64 KiB of ROM + 8 KiB of RAM");
    expect(chrSizes(NROM)).toBe("8 KiB of ROM");
  });

  it("says what each supported board's banking chip does", async () => {
    const { boards } = await loadTestModule();
    for (const board of boards.filter((supported) => supported.bankingChip !== undefined)) {
      const info = partInfo("mapper", { ...NROM, ...board });
      const logic = (entryForBoard(board.board)?.diagram.chips ?? []).filter(
        (chip) => chip.kind === "logic",
      );
      if (logic.length > 1) {
        // A mapper of several logic chips is named for all of them, and says it is no one chip.
        expect(info.part).toBe(logic.map((chip) => chip.label).join(" + "));
        expect(info.paragraphs).toHaveLength(3);
      } else {
        expect(info.part).toBe(board.bankingChip);
        expect(info.paragraphs).toHaveLength(2);
      }
      expect(info.facts).toEqual([
        { label: "Board", value: `${board.board}, mapper ${String(board.mapper)}` },
      ]);
    }
  });
});

describe("supportInfo", () => {
  const PARTS: readonly SupportPart[] = [
    "crystal",
    "expansion",
    "buffers",
    "cic",
    "slot",
    "rf",
    "panel",
    "ceramic",
    "port1",
    "port2",
  ];

  it("explains every part that has no view of its own", () => {
    for (const part of PARTS) {
      const info = supportInfo(part);
      expect(info.name).not.toBe("");
      expect(info.part).not.toBe("");
      expect(info.paragraphs.length).toBeGreaterThan(0);
    }
  });
});

describe("passiveInfo", () => {
  const explained = (ref: string) => {
    const passive = PASSIVES.find((part) => part.ref === ref);
    return passive && passiveInfo(passive);
  };

  it("gives each resistor's value and the bands that spell it", () => {
    const bands = (value: string) => [{ label: "Bands", value }];
    expect(explained("R11")).toMatchObject({
      name: "Resistor R11",
      part: "510 Ω",
      facts: bands("green, brown, brown, gold"),
    });
    expect(explained("R10")).toMatchObject({
      part: "220 kΩ",
      facts: bands("red, red, yellow, gold"),
    });
    expect(explained("R1")).toMatchObject({
      part: "1 MΩ",
      facts: bands("brown, black, green, gold"),
    });
  });

  it("says what every resistor on the board is for", () => {
    for (const passive of PASSIVES.filter((part) => part.kind === "resistor")) {
      expect(passiveInfo(passive)?.paragraphs, passive.ref).toHaveLength(2);
    }
    expect(explained("R5")?.paragraphs[0]).toContain("red power light");
    expect(explained("R9")?.paragraphs[0]).toContain("expansion port");
  });

  it("explains every resistor and ceramic capacitor on the board, and nothing else", () => {
    const kinds = (isExplained: boolean) =>
      new Set(
        PASSIVES.filter((part) => (passiveInfo(part) !== undefined) === isExplained).map(
          (part) => part.kind,
        ),
      );
    expect(kinds(true)).toEqual(new Set(["ceramic", "disc", "resistor"]));
    expect(kinds(false).has("resistor")).toBe(false);
  });
});
