import { describe, expect, it } from "vitest";
import { keyedValue } from "./sliderKeys";

describe("a slider's keys", () => {
  const eq = { min: -6, max: 3, step: 0.5 };
  it("moves a step with an arrow and five with Page Up and Page Down", () => {
    expect(keyedValue("ArrowUp", 0, eq)).toBe(0.5);
    expect(keyedValue("ArrowRight", 0, eq)).toBe(0.5);
    expect(keyedValue("ArrowDown", 0, eq)).toBe(-0.5);
    expect(keyedValue("PageUp", -2, eq)).toBe(0.5);
    expect(keyedValue("PageDown", 0, eq)).toBe(-2.5);
  });
  it("stops at its ends, which Home and End go to", () => {
    expect(keyedValue("ArrowUp", 3, eq)).toBe(3);
    expect(keyedValue("PageDown", -5, eq)).toBe(-6);
    expect(keyedValue("Home", 1, eq)).toBe(-6);
    expect(keyedValue("End", 1, eq)).toBe(3);
  });
  it("leaves every other key alone", () => {
    for (const key of ["Enter", " ", "Tab", "Escape", "a"])
      expect(keyedValue(key, 0, eq)).toBeNull();
  });
});
