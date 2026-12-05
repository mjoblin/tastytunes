import { describe, expect, it } from "vitest";
import { holdsAwake } from "./awake";

const playing = { on: true, resting: false, dark: false };

describe("a second screen kept on", () => {
  it("is held on while the music goes, and for the while before the page rests", () => {
    expect(holdsAwake(playing)).toBe(true);
  });

  it("lets go once the page rests or goes dark, or with its switch off", () => {
    expect(holdsAwake({ ...playing, resting: true })).toBe(false);
    expect(holdsAwake({ ...playing, dark: true })).toBe(false);
    expect(holdsAwake({ ...playing, on: false })).toBe(false);
  });
});
