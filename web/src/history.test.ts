import { describe, expect, it } from "vitest";
import { StateHistory } from "./history";

const state = (n: number) => Uint8Array.of(n);

describe("StateHistory", () => {
  it("goes back to the state before the newest, which then is the newest", () => {
    const history = new StateHistory<Uint8Array>(4);
    [1, 2, 3].forEach((n) => {
      history.push(state(n));
    });
    expect(history.back()).toEqual(state(2));
    expect(history.length).toBe(2);
    expect(history.back()).toEqual(state(1));
    expect(history.back()).toBeUndefined();
    expect(history.length).toBe(1);
  });

  it("goes back several states at once, as far as the oldest", () => {
    const history = new StateHistory<Uint8Array>(8);
    [1, 2, 3, 4, 5, 6].forEach((n) => {
      history.push(state(n));
    });
    expect(history.back(2)).toEqual(state(4));
    expect(history.length).toBe(4);
    expect(history.back(4)).toEqual(state(1));
    expect(history.length).toBe(1);
    expect(history.back(4)).toBeUndefined();
  });

  it("forgets the oldest states when full", () => {
    const history = new StateHistory<Uint8Array>(3);
    [1, 2, 3, 4, 5].forEach((n) => {
      history.push(state(n));
    });
    expect(history.length).toBe(3);
    expect(history.back()).toEqual(state(4));
    expect(history.back()).toEqual(state(3));
    expect(history.back()).toBeUndefined();
    history.push(state(6));
    expect(history.back()).toEqual(state(3));
  });

  it("finds the newest state that matches", () => {
    const history = new StateHistory<Uint8Array>(3);
    [1, 2, 3, 4].forEach((n) => {
      history.push(state(n));
    });
    expect(history.latest((s) => (s[0] ?? 0) % 2 === 1)).toEqual(state(3));
    expect(history.latest((s) => s[0] === 1)).toBeUndefined();
  });

  it("clears", () => {
    const history = new StateHistory<Uint8Array>(2);
    history.push(state(1));
    history.push(state(2));
    history.clear();
    expect(history.length).toBe(0);
    expect(history.back()).toBeUndefined();
  });

  it("holds at least one state", () => {
    expect(() => new StateHistory<Uint8Array>(0)).toThrow(RangeError);
  });
});
