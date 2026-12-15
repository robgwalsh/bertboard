import { entryForBoard } from "../boards/catalogue";
import { describe, expect, it } from "vitest";
import type { Cartridge } from "../emulator";
import { loadTestModule } from "../test/wasm";
import {
  chrSizes,
  diodeArrayInfo,
  partInfo,
  passiveInfo,
  supportInfo,
  type SupportPart,
} from "./hardware-parts";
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
    expect(
      chrRam.paragraphs.filter((paragraph) => typeof paragraph === "string").join(" "),
    ).toContain("copies its tiles in through $2007");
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
    "inverter",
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
    if (passive === undefined) {
      throw new Error(`the board has no ${ref}`);
    }
    return passiveInfo(passive);
  };
  const fact = (ref: string, label: string) =>
    explained(ref).facts.find((each) => each.label === label)?.value;

  it("gives each resistor's value and the bands that spell it", () => {
    expect(explained("R11")).toMatchObject({ name: "Resistor R11", part: "510 Ω" });
    expect(fact("R11", "Bands")).toBe("green, brown, brown, gold");
    expect(explained("R10").part).toBe("220 kΩ");
    expect(fact("R10", "Bands")).toBe("red, red, yellow, gold");
    expect(explained("R1").part).toBe("1 MΩ");
    expect(fact("R1", "Bands")).toBe("brown, black, green, gold");
  });

  it("says what each part with a designator is for, then what such a part does", () => {
    for (const passive of PASSIVES.filter((part) => part.ref !== undefined)) {
      const { paragraphs, facts } = passiveInfo(passive);
      expect(paragraphs, passive.ref).toHaveLength(2);
      expect(facts[0]?.label, passive.ref).toBe("Circuit");
    }
    expect(explained("R5").paragraphs[0]).toContain("red power light");
    expect(explained("C23")).toMatchObject({ name: "Capacitor C23", part: "1 µF" });
    expect(explained("C2").name).toBe("Diode in place of C2");
    expect(explained("R14").name).toBe("Empty place R14");
  });

  it("explains the ceramic discs without a designator the same way", () => {
    const hidden = PASSIVES.filter((part) => part.ref === undefined).map(passiveInfo);
    expect(hidden.length).toBeGreaterThan(1);
    expect(new Set(hidden.map((info) => JSON.stringify(info))).size).toBe(1);
    expect(hidden[0]?.paragraphs.at(-1)).toContain("dipped in liquid resin");
  });
});

describe("diodeArrayInfo", () => {
  it("says which controller port each guards", () => {
    expect(diodeArrayInfo("DA1").paragraphs[0]).toContain("controller port 1");
    expect(diodeArrayInfo("DA4").paragraphs[0]).toContain("controller port 2");
  });
});
