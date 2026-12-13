import { describe, expect, it } from "vitest";
import { ACTION_GROUPS, META_ACTIONS } from "./actions";
import { BUTTON_NAMES } from "./buttons";

describe("ACTION_GROUPS", () => {
  it("holds every action once, so all can be bound", () => {
    const grouped = ACTION_GROUPS.flatMap((group) => group.actions);
    expect([...grouped].sort()).toEqual([...BUTTON_NAMES, ...META_ACTIONS].sort());
  });
});
