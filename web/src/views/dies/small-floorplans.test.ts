import { describe, expect, it } from "vitest";
import type { Cartridge } from "../../emulator";
import { busyChips, frameOf } from "../../test/chips";
import { expectTidyFloorPlan, inside, middle } from "../../test/floorplan";
import { AccessKind } from "../../trace/events";
import { frameTraffic } from "../../trace/traffic";
import { cartridgeDie } from "./cartridge";
import { cartridgePlan } from "./cartridge-floorplan";
import type { Pad, Side } from "./floorplan";
import { glueDie } from "./glue";
import { GLUE_BOXES, GLUE_PLAN } from "./glue-floorplan";
import { memoryDie, ramUse } from "./memory";
import { padDie } from "./pad";
import { PAD_PLAN } from "./pad-floorplan";
import { ARRAY, SRAM_PLAN } from "./sram-floorplan";
import { vramDie } from "./vram";

/** The pads' names round the die from pin 1: down the left, along the bottom, up the right, back along the top. */
function pinOrder(pads: readonly Pad[]): string[] {
  const along = (side: Side, key: (pad: Pad) => number) =>
    pads
      .filter((pad) => pad.side === side)
      .sort((a, b) => key(a) - key(b))
      .map((pad) => pad.name);
  return [
    ...along("left", (pad) => pad.y),
    ...along("bottom", (pad) => pad.x),
    ...along("right", (pad) => -pad.y),
    ...along("top", (pad) => -pad.x),
  ];
}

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

const chips = busyChips();
const busy = frameOf(
  Array.from({ length: 2000 }, (_, index) => ({ kind: AccessKind.Read, addr: index % 0x800 })),
  chips,
);

describe("the 6116 SRAMs", () => {
  it("bands work RAM's eight pages down the array, page 0 at the top", () => {
    const die = memoryDie(busy, undefined, ramUse(busy), 0xfd);
    expectTidyFloorPlan(SRAM_PLAN, die);
    expect(die.blocks.map((block) => block.title)).toEqual([
      "Zero page",
      "Stack",
      "Page 2",
      "Page 3",
      "Page 4",
      "Page 5",
      "Page 6",
      "Page 7",
    ]);
    const ys = die.blocks.map((block) => block.y);
    expect(ys).toEqual([...ys].sort((a, b) => a - b));
    for (const block of die.blocks) {
      expect(inside(block, ARRAY)).toBe(true);
    }
  });

  it("splits video RAM's array into its two screens", () => {
    const die = vramDie({ snapshot: busy, cycle: undefined, v: 0, pages: chips.mapper.pages });
    expectTidyFloorPlan(SRAM_PLAN, die);
    const [a, b] = die.blocks;
    expect(a?.title).toBe("Screen A");
    expect((a?.y ?? 0) + (a?.height ?? 0)).toBe(b?.y);
  });

  it("bonds the 6116's pins in their order round the die", () => {
    expect(pinOrder(SRAM_PLAN.pads)).toEqual([
      "A7",
      "A6",
      "A5",
      "A4",
      "A3",
      "A2",
      "A1",
      "A0",
      "D0",
      "D1",
      "D2",
      "GND",
      "D3",
      "D4",
      "D5",
      "D6",
      "D7",
      "/CE",
      "A10",
      "/OE",
      "/WE",
      "A9",
      "A8",
      "VCC",
    ]);
  });
});

describe("the glue chips", () => {
  it("draws the decoder and the latch on their own dies", () => {
    expectTidyFloorPlan(GLUE_PLAN, glueDie(busy, undefined, NROM));
    const [decoder, latch] = GLUE_PLAN.dies;
    expect(decoder !== undefined && inside(GLUE_BOXES.decoder, decoder)).toBe(true);
    expect(latch !== undefined && inside(GLUE_BOXES.latch, latch)).toBe(true);
    const bits = GLUE_PLAN.parts.filter((part) => part.label.startsWith("bit "));
    expect(bits).toHaveLength(8);
    for (const bit of bits) {
      expect(inside(bit, GLUE_BOXES.latch)).toBe(true);
    }
  });
});

describe("the controller's 4021", () => {
  it("lays its stages out in shift order, stage 8 by Q8 and stage 1 by the serial input", () => {
    const die = padDie({
      shift: 0xff,
      held: 0,
      shifts: 0,
      frame: {
        strobes: [],
        ports: [
          { reads: [], lost: [] },
          { reads: [], lost: [] },
        ],
      },
      port: 0,
      cycle: undefined,
    });
    expectTidyFloorPlan(PAD_PLAN, die);
    expect(die.blocks.map((block) => block.title)).toEqual([
      "A",
      "B",
      "Select",
      "Start",
      "Up",
      "Down",
      "Left",
      "Right",
    ]);
    const pad = (name: string) => PAD_PLAN.pads.find((one) => one.name === name);
    const [first] = die.blocks;
    const last = die.blocks.at(-1);
    const q8 = pad("Q8");
    const serial = pad("SER");
    expect(first !== undefined && q8 !== undefined && middle(first).x > q8.x).toBe(true);
    expect(last !== undefined && serial !== undefined && middle(last).x < serial.x).toBe(true);
    expect(pinOrder(PAD_PLAN.pads)).toEqual([
      "PI-8",
      "Q6",
      "Q8",
      "PI-4",
      "PI-3",
      "PI-2",
      "PI-1",
      "VSS",
      "P/S",
      "CLK",
      "SER",
      "Q7",
      "PI-5",
      "PI-6",
      "PI-7",
      "VDD",
    ]);
  });
});

describe("the cartridge's board", () => {
  const traffic = frameTraffic(busy.events, busy.video);
  const dieOf = (cartridge: Cartridge) =>
    cartridgeDie({ cartridge, mapper: chips.mapper, snapshot: busy, traffic, cycle: undefined });
  const MMC3: Cartridge = {
    ...NROM,
    mapper: 4,
    board: "TxROM",
    bankingChip: "discrete latch",
    prgRomLength: 512 * 1024,
    prgRamLength: 8 * 1024,
    battery: true,
  };

  it("places the chips under the connector, with or without a mapper", () => {
    expectTidyFloorPlan(cartridgePlan(NROM), dieOf(NROM));
    expectTidyFloorPlan(cartridgePlan(MMC3), dieOf(MMC3));
    expect(dieOf(NROM).blocks.map((block) => block.id)).toEqual(["prg", "chr"]);
    expect(dieOf(MMC3).blocks.map((block) => block.id)).toEqual(["prg", "mapper", "chr"]);
    expect(cartridgePlan(MMC3).regions.map((region) => region.label)).toEqual([
      "CIC lockout",
      "PRG RAM · 8 KiB",
      "battery",
    ]);
  });

  it("runs the label side's pins 1 to 36 along the top, program ROM over the CPU's", () => {
    const fingers = cartridgePlan(NROM).pads;
    expect(fingers).toHaveLength(36);
    const names = [...fingers].sort((a, b) => a.x - b.x).map((pad) => pad.name);
    expect(names.slice(0, 3)).toEqual(["GND", "CPU A11", "CPU A10"]);
    expect(names.slice(12, 15)).toEqual(["CPU A0", "CPU R/W", "/IRQ"]);
    expect(names.slice(20, 23)).toEqual(["PPU /RD", "CIRAM A10", "PPU A6"]);
    expect(names.slice(-3)).toEqual(["CIC toPak", "CIC toMB", "+5V"]);
    const [prg, chr] = dieOf(NROM).blocks;
    const pin = (name: string) => fingers.find((pad) => pad.name === name)?.x ?? 0;
    expect(prg !== undefined && prg.x <= pin("CPU A5") && pin("CPU A5") <= prg.x + prg.width).toBe(
      true,
    );
    expect(chr !== undefined && chr.x <= pin("PPU A3") && pin("PPU A3") <= chr.x + chr.width).toBe(
      true,
    );
  });
});
