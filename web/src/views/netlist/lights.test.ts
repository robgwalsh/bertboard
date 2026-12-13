import { describe, expect, it } from "vitest";
import { lightsFor, partKeyOf, pinKeyOf, stopBounds, tourLights } from "./lights";
import { boxOf, spotOf } from "./netlist";
import { SIGNALS } from "./signals";

describe("lightsFor", () => {
  it("lights the rest of a part's circuit", () => {
    const lights = lightsFor(partKeyOf("R7"));
    expect(lights?.tone).toBe("apu");
    expect(lights?.boxes).toContainEqual(boxOf("R8"));
    expect(lights?.boxes).not.toContainEqual(boxOf("R10"));
    // The 74HCU04 by the two pins that take part, not whole.
    expect(lights?.dots).toContainEqual(spotOf("U9.11"));
    expect(lights?.dots).not.toContainEqual(spotOf("U9.5"));
  });

  it("lights only the supply's own parts for one of them", () => {
    const lights = lightsFor(partKeyOf("C1"));
    expect(lights?.dots).toEqual([]);
    expect(lights?.boxes).toContainEqual(boxOf("C46"));
  });

  it("joins a pin to what it is wired to", () => {
    const lights = lightsFor(pinKeyOf("U6.1"));
    expect(lights?.dots).toEqual([spotOf("U6.1")]);
    expect(lights?.boxes).toEqual([boxOf("R4"), boxOf("R7")]);
    expect(lights?.links).toHaveLength(2);
    expect(lightsFor(pinKeyOf("U6.40"))?.links).toEqual([]);
  });

  it("lights the circuits of the parts with no note of their own, and nothing for the rest", () => {
    expect(lightsFor("crystal")?.tone).toBe("cpu");
    expect(lightsFor("cic:400")?.tone).toBe("nmi");
    expect(lightsFor("expansion")).toBeUndefined();
    expect(lightsFor("cpu")).toBeUndefined();
  });
});

describe("tourLights", () => {
  it("lights where the signal is, the way it came, and where it has been", () => {
    const [sound] = SIGNALS;
    if (sound === undefined) {
      throw new Error("there are no signals");
    }
    const first = tourLights(sound, 0);
    expect(first.now.dots).toEqual([spotOf("U6.1"), spotOf("U6.2")]);
    expect(first.now.links).toEqual([]);
    const second = tourLights(sound, 1);
    expect(second.now.boxes).toEqual([boxOf("R4"), boxOf("R3")]);
    expect(second.now.links).toHaveLength(2);
    expect(second.before.dots).toEqual(first.now.dots);
  });
});

describe("stopBounds", () => {
  it("is the box round everything a stop lights", () => {
    const bounds = stopBounds(["U6.1", "U6.2"]);
    expect(bounds.x).toBe(spotOf("U6.1")?.x);
    expect(bounds.height).toBe(0);
    expect(bounds.width).toBeGreaterThan(0);
  });
});
