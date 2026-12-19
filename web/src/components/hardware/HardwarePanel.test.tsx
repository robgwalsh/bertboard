// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Cartridge } from "../../emulator";
import { Button } from "../../input/buttons";
import { frameOf, idleChips } from "../../test/chips";
import { FakeResizeObserver } from "../../test/resize-observer";
import { AccessKind } from "../../trace/events";
import { NO_VIDEO_TRAFFIC, type FrameTraffic } from "../../trace/traffic";
import type { PortRead } from "../../views/controller-model";
import { BOARD_MATERIALS } from "../../views/hardware-parts";
import { SIGNALS } from "../../views/netlist/signals";
import { LAYOUT_KEYS } from "../use-layout";
import type { Tour } from "./BoardLights";
import { HardwarePanel, type HardwareInspector, type PadsState } from "./HardwarePanel";

const IDLE: FrameTraffic = {
  prgReads: 0,
  wramReads: 0,
  wramWrites: 0,
  ppuReads: 0,
  ppuWrites: 0,
  oamDmaBytes: 0,
  dmcBytes: 0,
  apuAccesses: 0,
  controllerAccesses: 0,
  nmis: 0,
  rendering: false,
  video: NO_VIDEO_TRAFFIC,
};

const MMC3: Cartridge = {
  mapper: 4,
  board: "TxROM",
  bankingChip: "MMC3",
  prgRomLength: 128 * 1024,
  chrLength: 128 * 1024,
  chrRamLength: 0,
  chrIsRam: false,
  prgRamLength: 8 * 1024,
  battery: false,
};

/** Nothing read the controllers, and nothing was held. */
const UNREAD: PadsState = {
  frame: {
    strobes: [],
    ports: [
      { reads: [], lost: [] },
      { reads: [], lost: [] },
    ],
  },
  held: [0, 0],
};

/** Eight reads of port 1 after the strobe at event 1, the first `shifted` ones by sample DMA. */
function polled(held: number, shifted = 0): PadsState {
  const reads: PortRead[] = Array.from({ length: 8 }, (_, n) => {
    const reported = n < shifted ? n + 1 : n;
    return { index: 10 + n * 4, strobe: 1, bit: (held >> reported) & 1, intended: n, reported };
  });
  return {
    frame: {
      strobes: [0, 1],
      ports: [
        { reads, lost: [] },
        { reads: [], lost: [] },
      ],
    },
    held: [held, 0],
  };
}

// The controllers are drawn in these tests unless one puts them away.
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  localStorage.setItem(LAYOUT_KEYS.controllers, "on");
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  localStorage.clear();
});

/** The dock that explains the parts. */
const dock = () => screen.getByRole("complementary", { name: "About this part" });

/** Whether the dock is resting on the board, explaining no part. */
const resting = () => within(dock()).queryByText("The NES's mainboard") !== null;

/** A frame of one opcode fetch, and a console that knows nothing else. */
const FRAME = frameOf([{ addr: 0x8000, data: 0xea, kind: AccessKind.OpcodeFetch }]);

const INSPECTOR: HardwareInspector = {
  chipsAt: () => ({ kind: "read", chips: idleChips() }),
  placeName: () => undefined,
  vramWriter: () => undefined,
  palette: Array.from({ length: 64 }, () => [0, 0, 0] as const),
  opcodes: Array.from({ length: 256 }, () => ({ mnemonic: "NOP", mode: "", official: true })),
};

/** The panel, holding its tour as the page does, from `start`. */
function Toured({
  start,
  ...props
}: Omit<ComponentProps<typeof HardwarePanel>, "tour" | "onTour"> & {
  readonly start?: Tour | undefined;
}) {
  const [tour, setTour] = useState(start);
  return <HardwarePanel {...props} tour={tour} onTour={setTour} />;
}

/** The first signal's tour at its first stop, as the Learn dialog starts it. */
function firstTour(): Tour {
  const [signal] = SIGNALS;
  if (signal === undefined) {
    throw new Error("no signals to follow");
  }
  return { signal, stop: 0 };
}

/** The home page's panel, which has the page to itself. */
function renderIdle() {
  render(
    <Toured
      traffic={IDLE}
      cartridge={MMC3}
      snapshot={FRAME}
      inspector={INSPECTOR}
      route={undefined}
      pads={UNREAD}
      selected={undefined}
      idle
    />,
  );
}

function renderPanel(
  cartridge: Cartridge = MMC3,
  pads: PadsState = UNREAD,
  selected?: number,
  onSelect: (index: number) => void = () => undefined,
  start?: Tour,
) {
  render(
    <Toured
      traffic={IDLE}
      cartridge={cartridge}
      snapshot={FRAME}
      inspector={INSPECTOR}
      route={undefined}
      pads={pads}
      selected={selected}
      onSelect={onSelect}
      start={start}
    />,
  );
}

describe("HardwarePanel", () => {
  it("labels every part with what it is", () => {
    renderPanel();
    expect(screen.getByRole("region", { name: "Hardware" })).toBeDefined();
    const board = screen.getByRole("group", { name: /^Bytes on each wire this frame/ });
    expect(
      Array.from(board.querySelectorAll("[data-chip]"), (part) => [
        part.getAttribute("role"),
        part.getAttribute("aria-label"),
      ]).map(([role, label]) => `${role ?? ""} ${label ?? ""}`),
    ).toEqual(
      [
        "Program ROM: PRG-ROM, on the cartridge",
        "Mapper: MMC3",
        "Tile graphics (ROM): CHR-ROM, on the cartridge",
        "CPU: Ricoh RP2A03",
        "PPU, the graphics chip: Ricoh RP2C02",
        "Work RAM: 2 KiB of static RAM",
        "Address decoder: 74LS139",
        "Address latch: 74LS373",
        "Video RAM: 2 KiB of static RAM",
        "Controller 1: 4021 shift register, inside the pad",
        "Controller 2: 4021 shift register, inside the pad",
      ].map((label) => `button ${label}`),
    );
  });

  it("leaves the mapper off a board without one", () => {
    renderPanel({ ...MMC3, mapper: 0, board: "NROM", bankingChip: undefined });
    expect(screen.queryByRole("button", { name: /^Mapper/ })).toBeNull();
  });

  it("explains a part while the pointer is on it", () => {
    renderPanel();
    const ppu = screen.getByRole("button", { name: /^PPU/ });
    fireEvent.pointerEnter(ppu);

    const about = dock();
    expect(ppu.getAttribute("aria-describedby")).toBe(about.id);
    expect(within(about).getByText("PPU, the graphics chip")).toBeDefined();
    expect(within(about).getByText("Ricoh RP2C02")).toBeDefined();
    expect(about.textContent).toContain("The Picture Processing Unit draws the picture.");
    expect(within(about).getByText("256 × 240 pixels")).toBeDefined();

    fireEvent.pointerLeave(ppu);
    expect(resting()).toBe(true);
    expect(ppu.hasAttribute("aria-describedby")).toBe(false);
  });

  it("shows the tiles in the drawer of the board's tile memory, and no other part's", () => {
    renderPanel();
    const point = (name: RegExp) => {
      fireEvent.pointerEnter(screen.getByRole("button", { name }));
      return within(dock());
    };
    expect(
      point(/^Tile graphics/)
        .getAllByRole("img")
        .map((table) => table.getAttribute("aria-label")),
    ).toEqual(["Pattern table $0000", "Pattern table $1000"]);
    expect(point(/^Program ROM/).queryByRole("img")).toBeNull();
  });

  it("shows OAM's sprites in the PPU's explanation, saying what OAM holds of the one pointed at", () => {
    renderPanel();
    fireEvent.pointerEnter(screen.getByRole("button", { name: /^PPU/ }));
    const oam = within(within(dock()).getByRole("region", { name: "Object attribute memory" }));
    const sheet = oam.getByRole("img", { name: /^The 64 sprites in OAM: 8 × 8 sprites/ });
    expect(oam.getByRole("img", { name: "64 of 64 sprites on the picture" })).toBeDefined();
    vi.spyOn(sheet, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 78, 78));
    fireEvent.pointerMove(sheet, { clientX: 1, clientY: 1 });
    expect(oam.getByText(/^Sprite 0, at 0, 1: tile \$00, palette 0\.$/)).toBeDefined();
  });

  it("shows the CPU's registers and their values in its explanation", () => {
    renderPanel();
    fireEvent.pointerEnter(screen.getByRole("button", { name: /^CPU/ }));
    const table = within(within(dock()).getByRole("region", { name: "CPU registers" }));
    const names = table.getAllByRole("rowheader").map((cell) => cell.textContent);
    expect(names).toEqual(["A", "X", "Y", "S", "PC", "P"]);
    expect(table.getByRole("row", { name: /^PC \$[0-9A-F]{4}/ })).toBeDefined();
  });

  it("shows the tiles above the banks in the opened cartridge", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /^Tile graphics/ }));
    const block = document.querySelector('[data-block="chr"]');
    fireEvent.pointerEnter(block ?? document.body);
    const drawer = within(dock());
    const tiles = drawer.getByRole("region", { name: "Pattern tables" });
    const banks = drawer.getByRole("list", { name: "Character memory banks" });
    expect(
      tiles.compareDocumentPosition(banks) & Node.DOCUMENT_POSITION_FOLLOWING,
      "the banks come after",
    ).not.toBe(0);
  });

  it("says what each small part is for, by its own value", () => {
    renderPanel();
    expect(screen.getAllByRole("img", { name: /^Resistor R\d+: / })).toHaveLength(13);
    const said = (name: string) => {
      const part = screen.getByRole("img", { name });
      fireEvent.pointerEnter(part);
      const about = dock();
      expect(part.getAttribute("aria-describedby")).toBe(about.id);
      const text = about.textContent;
      fireEvent.pointerLeave(part);
      return text;
    };
    expect(said("Resistor R10: 220 kΩ")).toContain("red, red, yellow, gold");
    expect(said("Capacitor C44: 220 pF")).toContain("into the CPU");
    expect(said("Transistor Q1: 2SA937")).toContain("picture signal");
    expect(said("Diode array: DA3")).toContain("controller port 2");
    expect(said("Six inverters: 74HCU04")).toContain("sound amplifier");
  });

  it("lights the rest of the circuit of the part pointed at", () => {
    renderPanel();
    const lit = () => document.querySelectorAll(".lights__part").length;
    expect(lit()).toBe(0);
    const mixer = screen.getByRole("img", { name: "Resistor R7: 20 kΩ" });
    fireEvent.pointerEnter(mixer);
    expect(lit()).toBeGreaterThan(5);
    expect(document.querySelector(".lights")?.classList).toContain("tone--apu");
    fireEvent.pointerLeave(mixer);
    expect(lit()).toBe(0);
  });

  it("names a chip's pin, and joins it to what it is wired to", () => {
    renderPanel();
    const pin = screen.getByRole("img", { name: "CPU pin 1" });
    fireEvent.pointerOver(pin);
    const text = dock().textContent;
    expect(text).toContain("AD1");
    expect(text).toContain("R4, R7");
    expect(document.querySelector(".lights__line")).not.toBeNull();
    fireEvent.pointerOut(pin);
    expect(resting()).toBe(true);
  });

  it("follows a signal across the board, stop by stop, until Escape", () => {
    renderPanel(MMC3, UNREAD, undefined, undefined, firstTour());
    expect(
      screen.queryByRole("button", { name: "Signal tour" }),
      "the Learn dialog starts it, not the zoom keys",
    ).toBeNull();
    const bar = screen.getByRole("region", { name: "Signal tour" });
    expect(bar.textContent).toContain("The CPU plays the notes");
    expect(bar.textContent).toContain("1 of 7");

    fireEvent.click(within(bar).getByRole("button", { name: "Next" }));
    expect(bar.textContent).toContain("Current becomes voltage");
    expect(document.querySelector(".lights__line")).not.toBeNull();
    fireEvent.keyDown(bar, { key: "ArrowLeft" });
    expect(bar.textContent).toContain("1 of 7");

    fireEvent.click(within(bar).getByRole("button", { name: "Reset" }));
    expect(bar.textContent).toContain("Power on, or the button");
    fireEvent.keyDown(bar, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Signal tour" })).toBeNull();
  });

  it("ends the tour when a part is opened", () => {
    renderPanel(MMC3, UNREAD, undefined, undefined, firstTour());
    fireEvent.click(screen.getByRole("button", { name: /^PPU/ }));
    fireEvent.click(screen.getByRole("button", { name: "Board" }));
    expect(screen.queryByRole("region", { name: "Signal tour" })).toBeNull();
  });

  it("goes back to the board when a tour starts with a part open", () => {
    const panel = (tour: Tour | undefined) => (
      <HardwarePanel
        traffic={IDLE}
        cartridge={MMC3}
        snapshot={FRAME}
        inspector={INSPECTOR}
        route={undefined}
        pads={UNREAD}
        selected={undefined}
        tour={tour}
        onTour={() => undefined}
      />
    );
    const { rerender } = render(panel(undefined));
    fireEvent.click(screen.getByRole("button", { name: /^PPU/ }));
    expect(screen.getByRole("navigation", { name: "Zoom" })).toBeDefined();
    rerender(panel(firstTour()));
    expect(screen.queryByRole("navigation", { name: "Zoom" }), "the part is closed").toBeNull();
    expect(screen.getByRole("region", { name: "Signal tour" }).textContent).toContain("1 of 7");
  });

  it("explains each controller port by its own register, with the pads put away", () => {
    localStorage.clear();
    renderPanel();
    const ports = [1, 2].map((player) => {
      const port = screen.getByRole("img", {
        name: `Controller port ${String(player)}: ${player === 1 ? "P4" : "P5"}, a 7-position header`,
      });
      fireEvent.pointerEnter(port);
      const text = dock().textContent;
      fireEvent.pointerLeave(port);
      return text;
    });
    expect(ports[0]).toContain("Each read of $4016 pulls CLK low");
    expect(ports[1]).toContain("Each read of $4017 pulls CLK low");
    expect(ports[1]).toContain("/OE2");
  });

  it("explains a focused part until Escape", () => {
    renderPanel();
    const mapper = screen.getByRole("button", { name: /^Mapper/ });
    fireEvent.focus(mapper);
    expect(dock().textContent).toContain(
      "On this board it switches $8000–$9FFF and $A000–$BFFF of the CPU's addresses",
    );

    fireEvent.keyDown(window, { key: "Escape" });
    expect(resting()).toBe(true);
  });

  it("stays open while other panes scroll, and closes when the part scrolls away", () => {
    const pane = document.body.appendChild(document.createElement("div"));
    renderPanel();
    fireEvent.pointerEnter(screen.getByRole("button", { name: /^CPU/ }));

    fireEvent.scroll(pane);
    expect(resting()).toBe(false);

    fireEvent.scroll(document);
    expect(resting()).toBe(true);
    pane.remove();
  });

  it("draws the buttons held on each pad", () => {
    renderPanel(MMC3, { ...UNREAD, held: [Button.A | Button.Start, Button.Left] });
    expect(screen.getByRole("button", { name: /^Controller 1/ }).getAttribute("aria-label")).toBe(
      "Controller 1: 4021 shift register, inside the pad, holding A, Start",
    );
    expect(
      screen.getByRole("button", { name: /^Controller 2/ }).querySelectorAll(".pad__button--held"),
    ).toHaveLength(1);
  });

  it("draws the controllers only once switched on, and remembers the switch", () => {
    localStorage.clear();
    renderPanel();
    const board = screen.getByRole("group", { name: /^Bytes on each wire this frame/ });
    const top = () => board.getAttribute("viewBox")?.split(" ")[1];
    expect(screen.queryByRole("button", { name: /^Controller 1/ })).toBeNull();
    expect(top()).toBe("0");

    const toggle = screen.getByRole("button", { name: "Controllers", pressed: false });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /^Controller 1/ })).toBeDefined();
    expect(screen.getAllByText("not read this frame")).toHaveLength(2);
    expect(Number(top())).toBeLessThan(0);
    expect(localStorage.getItem(LAYOUT_KEYS.controllers)).toBe("on");

    fireEvent.click(toggle);
    expect(screen.queryByRole("button", { name: /^Controller 1/ })).toBeNull();
    expect(localStorage.getItem(LAYOUT_KEYS.controllers)).toBe("off");
  });

  it("says when nothing read a pad", () => {
    renderPanel();
    expect(screen.getAllByText("not read this frame")).toHaveLength(2);
  });

  it("shows each read and selects the one clicked", () => {
    const onSelect = vi.fn<(index: number) => void>();
    renderPanel(MMC3, polled(Button.A), 14, onSelect);
    const reads = screen.getByRole("group", { name: "Player 1's reads" });
    const cells = within(reads).getAllByRole("button");
    expect(cells.map((cell) => cell.getAttribute("aria-label"))).toEqual([
      "Read for A: 1, held",
      "Read for B: 0, not held",
      "Read for Select: 0, not held",
      "Read for Start: 0, not held",
      "Read for Up: 0, not held",
      "Read for Down: 0, not held",
      "Read for Left: 0, not held",
      "Read for Right: 0, not held",
    ]);
    expect(cells[1]?.classList).toContain("xray__read--selected");

    fireEvent.click(cells[2] ?? reads);
    fireEvent.keyDown(cells[3] ?? reads, { key: "Enter" });
    expect(onSelect.mock.calls).toEqual([[18], [22]]);
  });

  it("warns of reads sample DMA shifted", () => {
    renderPanel(MMC3, polled(Button.B, 1));
    const first = screen.getByRole("button", { name: /^Read for A/ });
    expect(first.getAttribute("aria-label")).toBe(
      "Read for A: 1, held, but the controller reported B",
    );
    expect(first.classList).toContain("xray__read--misread");
    expect(screen.getByText("sample DMA shifted 1 read: it got the next button")).toBeDefined();
  });

  it("zooms into a part when it is opened, and back out", () => {
    renderPanel();
    const cpu = screen.getByRole("button", { name: /^CPU:/ });
    fireEvent.click(cpu);
    const zoom = screen.getByRole("navigation", { name: "Zoom" });
    expect(zoom.textContent).toBe("BoardCPU");
    expect(within(zoom).getByText("CPU").getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("group", { name: /^Bytes on each wire/ })).toBeNull();

    fireEvent.keyDown(screen.getByRole("group", { name: /^The 2A03's die/ }), { key: "Escape" });
    expect(screen.queryByRole("navigation", { name: "Zoom" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^CPU:/ }));
  });

  describe("where the browser can show a move", () => {
    /** Ends every animation started. */
    let land: () => void;

    beforeEach(() => {
      const landings: (() => void)[] = [];
      land = () => {
        for (const landing of landings.splice(0)) {
          landing();
        }
      };
      vi.stubGlobal("matchMedia", () => ({ matches: false }));
      Object.defineProperty(Element.prototype, "animate", {
        configurable: true,
        value: () => ({
          finished: new Promise<void>((done) => landings.push(done)),
          cancel: () => undefined,
        }),
      });
    });

    afterEach(() => {
      Reflect.deleteProperty(Element.prototype, "animate");
    });

    const board = () => screen.queryByRole("group", { name: /^Bytes on each wire/ });
    const inside = () => screen.queryByRole("group", { name: /^The 2C02's die/ });

    it("keeps the board until the part opened has been flown to, and the part on the way back", async () => {
      renderPanel();
      fireEvent.click(screen.getByRole("button", { name: /^PPU, the graphics chip/ }));
      expect(board()).not.toBeNull();
      expect(inside()).not.toBeNull();
      await waitFor(() => {
        land();
        expect(board()).toBeNull();
      });
      expect(inside()).not.toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "Board" }));
      expect(inside()).not.toBeNull();
      await waitFor(() => {
        land();
        expect(inside()).toBeNull();
      });
      expect(board()).not.toBeNull();
    });

    it("leaves the board in its place when a move is called off", () => {
      renderPanel();
      fireEvent.click(screen.getByRole("button", { name: /^PPU, the graphics chip/ }));
      const scene = board()?.parentElement;
      expect(scene?.style.position).toBe("absolute");
      fireEvent.click(screen.getByRole("button", { name: "Board" }));
      expect(inside()).toBeNull();
      expect(scene?.isConnected).toBe(true);
      expect(scene?.style.position).toBe("");
    });
  });

  it("opens a focused part with Enter, and shows the APU's units on the CPU's own drawing", () => {
    renderPanel();
    fireEvent.keyDown(screen.getByRole("button", { name: /^CPU:/ }), { key: "Enter" });
    const drawing = screen.getByRole("group", { name: /^The 2A03's die/ });
    const noise = screen.getByRole("button", { name: /^Noise/ });
    fireEvent.click(noise);
    expect(screen.getByRole("navigation", { name: "Zoom" }).textContent).toBe("BoardCPU");
    expect(screen.getByRole("group", { name: /^The 2A03's die/ })).toBe(drawing);
    expect(noise.getAttribute("aria-pressed")).toBe("true");
    expect(within(dock()).getByText("Noise channel")).toBeDefined();
    expect(within(dock()).getByRole("group", { name: "Envelope" })).toBeDefined();
  });

  it("explains an opened chip's parts and pins, and opens a unit from its parts", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /^CPU:/ }));
    const drawing = screen.getByRole("group", { name: /^The 2A03's die/ });

    const adder = within(drawing).getByRole("img", { name: "Adder and logic" });
    fireEvent.pointerOver(adder);
    expect(dock().textContent).toContain("Adder hold register");
    fireEvent.pointerOut(adder);
    const letGo = () => within(dock()).queryByRole("button", { name: /let go/ });
    fireEvent.click(adder);
    expect(screen.getByRole("button", { name: /^ALU/ }).getAttribute("aria-pressed")).toBe("true");
    expect(letGo()).not.toBeNull();
    fireEvent.click(adder);
    expect(letGo()).toBeNull();

    // A part shows the registers it holds, and no others of its unit's.
    fireEvent.pointerOver(within(drawing).getByRole("img", { name: "X register" }));
    expect(within(dock()).getByRole("group", { name: "X" })).toBeDefined();
    expect(within(dock()).queryByRole("group", { name: "Y" })).toBeNull();

    fireEvent.pointerOver(within(drawing).getByRole("img", { name: "Pin 33, /NMI" }));
    const about = dock().textContent;
    expect(about).toContain("CPU pin 33");
    expect(about).toContain("The 6502's input circuits");
  });

  it("shows a unit's registers while it is pointed at, and keeps them once it is clicked", () => {
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /^PPU/ }));
    const port = screen.getByRole("button", { name: /^Registers: CTRL/ });
    const scroll = screen.getByRole("button", { name: /^Scroll v t x w/ });

    const about = within(dock());
    fireEvent.pointerEnter(scroll);
    expect(about.getByRole("group", { name: "v" })).toBeDefined();
    fireEvent.pointerLeave(scroll);

    fireEvent.click(port);
    expect(about.getByRole("group", { name: "PPUCTRL" })).toBeDefined();
    expect(port.getAttribute("aria-pressed")).toBe("true");
    // Pointing elsewhere on the way to it does not change it.
    fireEvent.pointerEnter(scroll);
    expect(about.queryByRole("group", { name: "v" })).toBeNull();
    expect(about.getByRole("group", { name: "PPUCTRL" })).toBeDefined();

    fireEvent.click(about.getByRole("button", { name: /let go/ }));
    expect(about.getByRole("group", { name: "v" })).toBeDefined();
    expect(port.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("navigation", { name: "Zoom" })).toBeDefined();
  });

  it("explains parts in a dock that stays at the right, on the home page as beside a game", () => {
    renderIdle();
    const dock = screen.getByRole("complementary", { name: "About this part" });
    expect(dock.classList).toContain("part-dock--right");
    expect(dock.textContent).toContain("The NES's mainboard");
    // The board's key says what each of its colours is made of.
    const materials = { name: "What the board is made of" };
    const rows = within(within(dock).getByRole("list", materials)).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector("strong")?.textContent)).toEqual(
      BOARD_MATERIALS.map(({ name }) => name),
    );

    // On the board, it explains the part pointed at, and the board again once none is.
    const ppu = screen.getByRole("button", { name: /^PPU/ });
    fireEvent.pointerEnter(ppu);
    expect(dock.textContent).toContain("PPU, the graphics chip");
    expect(within(dock).queryByRole("list", materials)).toBeNull();
    fireEvent.pointerLeave(ppu);
    expect(dock.textContent).toContain("The NES's mainboard");
    expect(within(dock).getByRole("list", materials)).toBeDefined();

    // A warning among a part's paragraphs is set apart, as a note.
    const rf = screen.getByRole("img", { name: /^RF modulator/ });
    fireEvent.pointerEnter(rf);
    expect(within(dock).getByRole("note").textContent).toContain("Seen solder-side");
    fireEvent.pointerLeave(rf);
    expect(screen.queryByRole("tooltip")).toBeNull();

    // An opened chip's units show their registers there, kept on a click.
    fireEvent.click(screen.getByRole("button", { name: /^CPU:/ }));
    expect(dock.textContent).toContain("Ricoh RP2A03");
    // Until one is pointed at, it says what the units' colours mean.
    const key = { name: "What the colours mean" };
    expect(within(dock).getByRole("list", key).textContent).toContain("Sound channels");
    const noise = screen.getByRole("button", { name: /^Noise/ });
    fireEvent.click(noise);
    fireEvent.pointerEnter(screen.getByRole("button", { name: /^PC/ }));
    expect(within(dock).getByRole("group", { name: "Envelope" })).toBeDefined();
    expect(within(dock).queryByRole("list", key)).toBeNull();
    // Its foot offers to let go of the part kept in it, and only then has a foot.
    expect(within(dock).getByRole("button", { name: /let go/ })).toBeDefined();
    // Escape lets it go first, and only then goes back to the board.
    fireEvent.keyDown(noise, { key: "Escape" });
    expect(within(dock).queryByRole("group", { name: "Envelope" })).toBeNull();
    fireEvent.keyDown(noise, { key: "Escape" });
    expect(screen.queryByRole("navigation", { name: "Zoom" })).toBeNull();
    expect(within(dock).queryByRole("button", { name: /let go/ })).toBeNull();
  });

  it("folds the dock to a rail that names the part, remembered from the home page to a game", () => {
    renderIdle();
    const about = dock();
    const fold = within(about).getByRole("button", { name: "Explanations", expanded: true });

    fireEvent.click(fold);
    expect(about.classList).toContain("part-dock--folded");
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    const explanation = document.getElementById(fold.getAttribute("aria-controls") ?? "");
    expect(explanation?.hidden).toBe(true);
    expect(fold.textContent).toBe("NES-CPU-07");
    const ppu = screen.getByRole("button", { name: /^PPU/ });
    fireEvent.pointerEnter(ppu);
    expect(fold.textContent).toBe("Ricoh RP2C02");
    fireEvent.pointerLeave(ppu);
    expect(localStorage.getItem(LAYOUT_KEYS.rightDockFolded)).toBe("on");

    cleanup();
    renderPanel();
    expect(dock().classList).toContain("part-dock--right");
    const again = within(dock()).getByRole("button", { name: "Explanations", expanded: false });
    fireEvent.click(again);
    expect(document.getElementById(again.getAttribute("aria-controls") ?? "")?.hidden).toBe(false);
    expect(localStorage.getItem(LAYOUT_KEYS.rightDockFolded)).toBe("off");
  });

  it("says why it cannot show a part's insides", () => {
    render(
      <Toured
        traffic={IDLE}
        cartridge={MMC3}
        snapshot={FRAME}
        inspector={{ ...INSPECTOR, chipsAt: () => ({ kind: "unknown", reason: "Gone." }) }}
        route={undefined}
        pads={UNREAD}
        selected={0}
        onSelect={() => undefined}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Video RAM/ }));
    expect(
      screen.getByText("The chips' state at this cycle could not be found: Gone."),
    ).toBeDefined();
  });
});
