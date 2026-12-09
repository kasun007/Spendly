import { describe, expect, it } from "vitest";
import { keyLabel } from "./use-hotkeys";

describe("key labels", () => {
  it("handles combos and a literal plus key", () => {
    expect(keyLabel("+")).toEqual(["+"]);
    expect(keyLabel("g d")).toEqual(["G", "D"]);
    expect(keyLabel("mod+b").length).toBe(2);
  });
});
