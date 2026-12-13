import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NETS } from "./nes-cpu-07";

/**
 * Compares our netlist with the board file `scripts/fetch-netlist.sh`
 * fetches; skipped without it.
 */
const FILE = new URL("../../../../target/netlist/Motherboard.kicad_pcb", import.meta.url);

/**
 * Pins that are on another net there, or on none here, each because the
 * NES-CPU-11 is not the NES-CPU-07.
 */
const DIFFERENT: Readonly<Record<string, string>> = {
  "C9.1": "on +5V in OpenTendo's schematics of both boards; its board file has it elsewhere",
  "C2.1": "ours has a diode in C2's place, on the lockout chip's input, as the NES-CPU-04 has",
  "C2.2": "the same diode's other end",
  "U10.1": "the 11 has R19 between the lockout chip and the cartridge",
  "U10.2": "the 11 has R18 between the lockout chip and the cartridge",
  "C6.2": "the 11 has R17 beside the lockout clock's resonator",
  "X2.1": "the 11 has R17 beside the lockout clock's resonator",
};

type Node = string | readonly Node[];

/** KiCad's files are nested lists of words and quoted strings. */
function parse(text: string): Node {
  const stack: Node[][] = [[]];
  for (const [, quoted, bracket, word] of text.matchAll(
    /"((?:[^"\\]|\\.)*)"|([()])|([^\s()"]+)/g,
  )) {
    if (bracket === "(") {
      stack.push([]);
    } else if (bracket === ")") {
      const done = stack.pop() ?? [];
      stack.at(-1)?.push(done);
    } else {
      stack.at(-1)?.push(quoted ?? word ?? "");
    }
  }
  return stack[0]?.[0] ?? [];
}

const lists = (node: Node, name: string): (readonly Node[])[] =>
  typeof node === "string"
    ? []
    : node.flatMap((child) => (typeof child !== "string" && child[0] === name ? [child] : []));

/** Each pad's net, by designator and pad number. */
function padNets(board: Node): ReadonlyMap<string, string> {
  return new Map(
    lists(board, "footprint").flatMap((part) => {
      const ref = lists(part, "property").find((property) => property[1] === "Reference")?.[2];
      return lists(part, "pad").flatMap((pad) => {
        const name = lists(pad, "net")[0]?.[2];
        return typeof ref === "string" && typeof pad[1] === "string" && typeof name === "string"
          ? [[`${ref}.${pad[1]}`, name] as const]
          : [];
      });
    }),
  );
}

describe.runIf(existsSync(FILE))("OpenTendo's board file", () => {
  it("joins what our netlist joins, but for what the two boards do differently", () => {
    const theirs = padNets(parse(readFileSync(FILE, "utf8")));
    expect(theirs.size).toBeGreaterThan(400);

    const wrong = NETS.flatMap((net) => {
      const pins = net.pins.filter((pin) => !(pin in DIFFERENT));
      const names = new Set(pins.map((pin) => theirs.get(pin)));
      return names.size === 1 && !names.has(undefined)
        ? []
        : [`${net.name}: ${pins.map((pin) => `${pin}=${theirs.get(pin) ?? "?"}`).join(" ")}`];
    });
    expect(wrong).toEqual([]);

    // And none of their joints is missing from ours, between parts both boards have.
    const ours = new Set(NETS.flatMap((net) => net.pins));
    const parts = new Set([...ours].map((pin) => pin.split(".")[0]));
    const missing = [...theirs].filter(
      ([pin, name]) =>
        parts.has(pin.split(".")[0]) && !ours.has(pin) && !name.startsWith("unconnected-"),
    );
    expect(missing).toEqual([]);
  });

  it("lists no difference that is not one", () => {
    const theirs = padNets(parse(readFileSync(FILE, "utf8")));
    for (const pin of Object.keys(DIFFERENT)) {
      const net = NETS.find((each) => each.pins.includes(pin));
      const others = (net?.pins ?? []).filter((other) => !(other in DIFFERENT));
      expect(
        others.map((other) => theirs.get(other)),
        pin,
      ).not.toEqual(others.map(() => theirs.get(pin)));
    }
  });
});
