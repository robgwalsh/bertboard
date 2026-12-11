import { describe, expect, it } from "vitest";
import { fakePad } from "../test/platform";
import {
  KEYBOARD,
  NO_DEVICE,
  assignDevices,
  chooseDevice,
  connectedPads,
  keepConnected,
} from "./players";

const pad = (index: number) => ({ kind: "pad", index }) as const;

describe("connectedPads", () => {
  it("lists the pads in slot order, saying which the browser knows the layout of", () => {
    expect(connectedPads([fakePad(0), null, fakePad(2, [], [], { mapping: "" })])).toEqual([
      { index: 0, id: "Test pad", standard: true },
      { index: 2, id: "Test pad", standard: false },
    ]);
  });
});

describe("assignDevices", () => {
  it("gives the pads out first, then the keyboard", () => {
    const pads = (count: number) =>
      connectedPads(Array.from({ length: count }, (_, i) => fakePad(i)));
    expect(assignDevices(pads(0), {})).toEqual({ 1: KEYBOARD, 2: NO_DEVICE });
    expect(assignDevices(pads(1), {})).toEqual({ 1: pad(0), 2: KEYBOARD });
    expect(assignDevices(pads(3), {})).toEqual({ 1: pad(0), 2: pad(1) });
  });

  it("follows the user's choices, giving the rest what nobody chose", () => {
    const pads = connectedPads([fakePad(0)]);
    expect(assignDevices(pads, { 1: KEYBOARD })).toEqual({ 1: KEYBOARD, 2: pad(0) });
    expect(assignDevices(pads, { 2: NO_DEVICE })).toEqual({ 1: pad(0), 2: NO_DEVICE });
    expect(assignDevices([], { 1: NO_DEVICE })).toEqual({ 1: NO_DEVICE, 2: KEYBOARD });
  });
});

describe("chooseDevice", () => {
  it("trades a device the other player has for the chooser's", () => {
    const devices = { 1: pad(0), 2: KEYBOARD };
    expect(chooseDevice({}, devices, 1, KEYBOARD)).toEqual({ 1: KEYBOARD, 2: pad(0) });
    expect(chooseDevice({}, devices, 2, pad(1))).toEqual({ 2: pad(1) });
    expect(chooseDevice({}, { 1: NO_DEVICE, 2: NO_DEVICE }, 1, NO_DEVICE)).toEqual({
      1: NO_DEVICE,
    });
  });
});

describe("keepConnected", () => {
  it("forgets the choices of pads that are gone", () => {
    const pads = connectedPads([fakePad(0)]);
    expect(keepConnected({ 1: pad(1), 2: KEYBOARD }, pads)).toEqual({ 2: KEYBOARD });
    expect(keepConnected({ 1: pad(0) }, pads)).toEqual({ 1: pad(0) });
  });
});
