import { entryForBoard } from "../boards/catalogue";
import type { Cartridge } from "../emulator";
import { switchedRanges } from "./board-diagram";
import type { Chip } from "./xray-model";

/** A figure worth knowing about a part. */
export interface PartFact {
  readonly label: string;
  readonly value: string;
}

/** What a part on the board is, for someone meeting it for the first time. */
export interface PartInfo {
  /** What it is, in plain words. */
  readonly name: string;
  /** Its part number, or what the hardware documentation calls it. */
  readonly part: string;
  /** What it does, a paragraph each. */
  readonly paragraphs: readonly string[];
  readonly facts: readonly PartFact[];
}

function kib(bytes: number): string {
  return `${String(bytes / 1024)} KiB`;
}

/** How much character memory the cartridge has, and of what. */
export function chrSizes(cartridge: Cartridge): string {
  const rom = cartridge.chrLength - cartridge.chrRamLength;
  if (rom === 0) {
    return `${kib(cartridge.chrRamLength)} of RAM`;
  }
  return cartridge.chrRamLength === 0
    ? `${kib(rom)} of ROM`
    : `${kib(rom)} of ROM + ${kib(cartridge.chrRamLength)} of RAM`;
}

/** What `chip` is and does, on a board holding `cartridge`. */
export function partInfo(chip: Chip, cartridge: Cartridge): PartInfo {
  switch (chip) {
    case "cpu":
      return {
        name: "CPU",
        part: "Ricoh RP2A03",
        paragraphs: [
          "A 6502 core that runs the game's code. It reads the program from the cartridge, keeps its variables in work RAM, and drives every other part by reading and writing their registers.",
          "The same chip holds the APU, the sound generator (two pulse channels, a triangle, noise and a sample player), and the DMA unit that copies a page of RAM into the PPU's sprite memory.",
        ],
        facts: [
          { label: "Clock", value: "1.79 MHz" },
          { label: "Address space", value: "64 KiB" },
          { label: "Registers", value: "A, X, Y, S, P and PC" },
        ],
      };
    case "ppu":
      return {
        name: "PPU, the graphics chip",
        part: "Ricoh RP2C02",
        paragraphs: [
          "The Picture Processing Unit draws the picture. The CPU only describes the scene: which tile goes where, where each sprite is, and which colours to use. The PPU turns that into a video signal, pixel by pixel, as the TV's beam sweeps the screen.",
          "It has its own bus, which the CPU cannot reach. The CPU gets in only through eight registers at $2000–$2007 and through sprite DMA. When the picture is done, the PPU signals the CPU on /NMI: vertical blank has begun, the few thousand cycles when it is safe to change what is on screen.",
        ],
        facts: [
          { label: "Clock", value: "5.37 MHz, 3 dots per CPU cycle" },
          { label: "Frame", value: "341 dots × 262 lines" },
          { label: "Picture", value: "256 × 240 pixels" },
          { label: "Inside", value: "32 bytes of palette, 256 of sprites (OAM)" },
        ],
      };
    case "prg":
      return {
        name: "Program ROM",
        part: "PRG-ROM, on the cartridge",
        paragraphs: [
          "The game's code and data: every instruction the CPU runs, and the tables, maps and text it reads.",
          "The CPU sees it at $8000–$FFFF. The last six bytes are the vectors: the addresses of the code to run at power-on (reset), on an NMI and on an IRQ.",
        ],
        facts: [
          { label: "This cartridge", value: kib(cartridge.prgRomLength) },
          { label: "Seen at once", value: "32 KiB" },
        ],
      };
    case "chr": {
      const kind = cartridge.chrIsRam ? "RAM" : cartridge.chrRamLength > 0 ? "ROM and RAM" : "ROM";
      return {
        name: `Tile graphics (${kind})`,
        part:
          cartridge.chrRamLength > 0 && !cartridge.chrIsRam
            ? "CHR-ROM and CHR-RAM, on the cartridge"
            : `CHR-${kind}, on the cartridge`,
        paragraphs: [
          "The pattern tables: the pixels of every 8 × 8 tile the PPU draws, background and sprites alike. Each pixel takes 2 bits, so a tile is 16 bytes and has three colours plus transparent.",
          cartridge.chrIsRam
            ? "This cartridge has RAM here instead of ROM: the game copies its tiles in through $2007 while the screen is off or during vertical blank."
            : "It sits on the PPU's bus, not the CPU's: the PPU reads it thousands of times a frame while it draws.",
        ],
        facts: [
          { label: "This cartridge", value: chrSizes(cartridge) },
          { label: "Seen at once", value: "8 KiB: two tables of 256 tiles" },
        ],
      };
    }
    case "mapper": {
      const entry = entryForBoard(cartridge.board);
      const switched = entry === undefined ? undefined : switchedRanges(entry.diagram);
      const logic = (entry?.diagram.chips ?? [])
        .filter((chip) => chip.kind === "logic")
        .map((chip) => chip.label);
      return {
        name: "Mapper",
        part: logic.length > 1 ? logic.join(" + ") : (cartridge.bankingChip ?? "none"),
        paragraphs: [
          "The NES sees only 32 KiB of program and 8 KiB of tiles at once, and most games hold more. The mapper catches writes to ROM addresses, which would otherwise do nothing, and uses them to switch which bank of the bigger ROM each window shows.",
          ...(logic.length > 1
            ? [
                `“Mapper” names the board's wiring, not a part: here no one chip is the mapper, and ${logic.slice(0, -1).join(", ")} and ${logic.at(-1) ?? ""}, off-the-shelf logic chips, switch the banks between them.`,
              ]
            : []),
          ...(switched === undefined ? [] : [switched]),
        ],
        facts: [
          { label: "Board", value: `${cartridge.board}, mapper ${String(cartridge.mapper)}` },
        ],
      };
    }
    case "wram":
      return {
        name: "Work RAM",
        part: "2 KiB of static RAM",
        paragraphs: [
          "The CPU's scratch memory: the game's variables, the stack, and usually the list of sprites it copies to the PPU each frame.",
          "Its first 256 bytes, zero page, are the fastest to use: instructions that reach them are a byte shorter and a cycle quicker, so games keep their busiest variables there.",
        ],
        facts: [
          { label: "Size", value: "2 KiB" },
          { label: "Address", value: "$0000–$07FF, repeated up to $1FFF" },
          { label: "Stack", value: "$0100–$01FF" },
        ],
      };
    case "vram":
      return {
        name: "Video RAM",
        part: "2 KiB of static RAM",
        paragraphs: [
          "The nametables: which tile goes in each cell of the 32 × 30 background grid, plus a few bytes that pick a palette for each 16 × 16 pixel area.",
          "Only the PPU reaches it, and it reads it all through every frame. The CPU writes to it through $2006 and $2007, during vertical blank.",
          "2 KiB holds two screens. The cartridge decides how the PPU's four screen slots share them, side by side or stacked, which decides which way a game can scroll.",
        ],
        facts: [
          { label: "Size", value: "2 KiB: two screens" },
          { label: "Grid", value: "32 × 30 tiles a screen" },
        ],
      };
    case "decoder":
      return {
        name: "Address decoder",
        part: "74LS139",
        paragraphs: [
          "A small logic chip that watches the CPU's top address lines and decides which part answers: work RAM below $2000, the PPU from $2000 to $3FFF, and the cartridge above.",
          "The PPU has only eight registers, so they repeat every 8 bytes up to $3FFF.",
        ],
        facts: [{ label: "PPU registers", value: "$2000–$2007" }],
      };
    case "latch":
      return {
        name: "Address latch",
        part: "74LS373",
        paragraphs: [
          "To save pins, the PPU sends the low 8 bits of each address and then the data over the same eight wires. The latch catches the address byte and holds it while the data travels, so the tiles and video RAM see a whole address.",
          "Every tile and nametable fetch passes through it, which makes its wire the busiest on the board.",
        ],
        facts: [{ label: "Load", value: "Tens of thousands of bytes a frame" }],
      };
    case "pad1":
    case "pad2": {
      const player = chip === "pad1" ? 1 : 2;
      return {
        name: `Controller ${String(player)}`,
        part: "4021 shift register, inside the pad",
        paragraphs: [
          "Writing 1 and then 0 to $4016 makes both controllers take a snapshot of their eight buttons. Each read of the port then hands over the next one in bit 0: A, B, Select, Start, Up, Down, Left, Right, and 1 after the eighth.",
          "The cells beside the pad are this frame's reads, a line for each snapshot: the button the program was after, and the bit it got.",
          "When sample DMA lands on a read, the port is read twice and the pad shifts twice, so the program gets the button after the one it asked for. Those reads are marked in pink.",
        ],
        facts: [
          { label: "Port", value: player === 1 ? "$4016" : "$4017" },
          { label: "Strobe", value: "$4016, both pads" },
        ],
      };
    }
  }
}

/** The board's parts that have no view of their own. */
export type SupportPart =
  | "crystal"
  | "expansion"
  | "buffers"
  | "cic"
  | "slot"
  | "rf"
  | "panel"
  | "ceramic"
  | "port1"
  | "port2";

/**
 * What the board's other parts are and do. From the NESdev wiki's
 * [Cycle reference chart](https://www.nesdev.org/wiki/Cycle_reference_chart),
 * [CPU pinout](https://www.nesdev.org/wiki/CPU_pinout),
 * [Cartridge connector](https://www.nesdev.org/wiki/Cartridge_connector),
 * [Expansion port](https://www.nesdev.org/wiki/Expansion_port),
 * [CIC lockout chip](https://www.nesdev.org/wiki/CIC_lockout_chip),
 * [Controller port pinout](https://www.nesdev.org/wiki/Controller_port_pinout),
 * [Standard controller](https://www.nesdev.org/wiki/Standard_controller) and
 * [Zapper](https://www.nesdev.org/wiki/Zapper) pages; the controller ports'
 * headers are described from what the photograph shows of them.
 * The ceramic disc capacitors are explained as any such part is, from what
 * the photograph shows of them and the code printed on them, and the front
 * panel's connector from what the photograph shows of it and where the CIC
 * page says the reset button goes.
 */
export function supportInfo(part: SupportPart): PartInfo {
  switch (part) {
    case "port1":
      return controllerPort(1);
    case "port2":
      return controllerPort(2);
    case "crystal":
      return {
        name: "Master clock",
        part: "21.477272 MHz crystal",
        paragraphs: [
          "Every chip on the board keeps time from this crystal. The CPU divides it by 12 and the PPU by 4, so the PPU draws exactly three dots in each CPU cycle and the two never drift apart.",
        ],
        facts: [
          { label: "CPU", value: "÷ 12 = 1.789773 MHz" },
          { label: "PPU", value: "÷ 4 = 5.369318 MHz" },
        ],
      };
    case "expansion":
      return {
        name: "Expansion port",
        part: "48-pin edge connector",
        paragraphs: [
          "A connector behind a cover on the console's underside, for add-ons. Among its pins are the CPU's OUT pins and the cartridge connector's ten EXP lines.",
        ],
        facts: [],
      };
    case "buffers":
      return {
        name: "Controller buffers",
        part: "74HC368, two of them",
        paragraphs: [
          "They join the controller ports to the CPU's data bus only while it reads them. A read of $4016 or $4017 pulls the CPU's /OE1 or /OE2 pin low, which opens that port's buffers for the one cycle; the rest of the time the ports are cut off from the bus.",
          "The strobe, a write to $4016, reaches both ports straight from the CPU's OUT0 pin.",
        ],
        facts: [
          { label: "Port 1", value: "$4016, /OE1" },
          { label: "Port 2", value: "$4017, /OE2" },
        ],
      };
    case "cic":
      return {
        name: "Lockout chip",
        part: "CIC 3193A (10NES)",
        paragraphs: [
          "It holds the console in reset unless a matching chip in the cartridge answers it, which is how Nintendo kept unlicensed cartridges out. When no answer comes, it keeps resetting the console, about once a second, and the screen blinks.",
          "This emulator leaves it out: every cartridge runs.",
        ],
        facts: [],
      };
    case "slot":
      return {
        name: "Cartridge connector",
        part: "72 pins, 36 a side",
        paragraphs: [
          "The cartridge's edge pushes into it, and through it the cartridge sits on both buses: the CPU's, for its program and its mapper's registers, and the PPU's, for its tiles. Two more lines, CIRAM A10 and CIRAM /CE, let the cartridge decide which kilobyte of video RAM each nametable shows.",
          "Ten EXP lines run on to the expansion port, and four pins join the two lockout chips.",
        ],
        facts: [],
      };
    case "rf":
      return {
        name: "RF modulator",
        part: "Video and audio out",
        paragraphs: [
          "The PPU's composite video and the sound leave the console here: as they are, on the two RCA jacks, or as a TV signal on channel 3 or 4 through the RF jack.",
        ],
        facts: [],
      };
    case "panel":
      return {
        name: "Front panel connector",
        part: "5 pins, right-angled",
        paragraphs: [
          "The cable from the console's front panel plugs in here, from the board's edge: the power switch, the red power light and the reset button.",
          "The reset button does not reach the CPU. It resets the lockout chip, which holds the CPU and the PPU in reset and resets the cartridge's lockout chip too, so the two start their exchange over.",
          "A reset is not a power cycle: the CPU and the PPU start over, but work RAM, the cartridge and the picture's memory keep what they held, which is how some games tell the two apart.",
        ],
        facts: [{ label: "Reset button", value: "Lockout chip, then CPU and PPU" }],
      };
    case "ceramic":
      return {
        name: "Ceramic disc capacitor",
        part: "Dipped ceramic, two wire legs",
        paragraphs: [
          "A capacitor holds a little electric charge and gives it back: two metal faces on a thin disc of ceramic, which keeps them apart. Its value is printed beside it on the board, in picofarads: 51P is 51 pF, and 0.1µ is 0.1 µF, or 100,000 pF.",
          "It seems to float over the board because it stands on its legs. They go down through plated holes, the silver rings, and are soldered on the other side; seen from above, the body hides them.",
          "The lumpy, potato-like shape is its coating. The disc and its legs are dipped in liquid resin, which sets where it runs, so no two come out alike, and dark specks are flaws in the coating, not damage.",
          "The small ones, tens of picofarads, belong to fast signals, such as the oscillator beside the master clock's crystal. The big 0.1 µF ones usually sit by a chip's power pins and keep charge there, so the chip's sudden demands do not shake the supply for the rest of the board.",
        ],
        facts: [
          { label: "Code on a body", value: "104: 10 and four zeros, in pF" },
          { label: "Z after it", value: "Tolerance: +80% / −20%" },
          { label: "16V", value: "The most voltage it is rated for" },
        ],
      };
  }
}

/** What a controller port's header is and carries, for the port `player` plugs into. */
function controllerPort(player: 1 | 2): PartInfo {
  const port = player === 1 ? "$4016" : "$4017";
  return {
    name: `Controller port ${String(player)}`,
    part: `${player === 1 ? "P4" : "P5"}, a 7-position header`,
    paragraphs: [
      `The cable from the ${player === 1 ? "first" : "second"} controller socket, on the console's front, plugs in here. The socket has seven contacts: +5V and ground to power the pad, OUT and CLK from the console, and D0, D3 and D4 back to it.`,
      `A standard controller uses five of them. While bit 0 of $4016 is 1, OUT is high and the 4021 shift register in the pad keeps loading its eight buttons; writing 0 holds them. Each read of ${port} pulls CLK low for the cycle it lasts: the CPU takes the bit on D0, and as CLK rises again the pad moves its next button there.`,
      "The console inverts D0 on the way in, so a held button reads 1. D3 and D4 are for other devices: the Zapper light gun reports on D3 whether it sees light, and on D4 its trigger.",
    ],
    facts: [
      { label: "Read at", value: `${port}, bits 0, 3 and 4` },
      { label: "Strobe", value: "$4016 bit 0 (OUT), both ports" },
      { label: "Clock", value: `Low during each read of ${port}` },
      { label: "Through", value: `74HC368, opened by /OE${String(player)}` },
      { label: "Cord colours", value: "+5V white, GND brown, OUT orange, CLK red, D0 yellow" },
    ],
  };
}
