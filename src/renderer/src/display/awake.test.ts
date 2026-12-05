import { describe, expect, it } from "vitest";
import { awakeWords, holdsAwake, mayReplay } from "./awake";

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

describe("what the page says of keeping its screen on", () => {
  it("says it holds, waits for a tap, or is off until music plays; nothing with the switch off", () => {
    expect(awakeWords(true, "video")).toBe("On now.");
    expect(awakeWords(true, "lock")).toBe("On now.");
    expect(awakeWords(true, "waiting")).toBe("Tap the page once to start it.");
    expect(awakeWords(true, null)).toBe("Off until music plays.");
    expect(awakeWords(false, "video")).toBeNull();
  });
});

describe("a stopped video played again unasked", () => {
  it("is played again a few times a minute, then waits for a tap", () => {
    const now = 1_000_000;
    expect(mayReplay([], now)).toBe(true);
    expect(mayReplay([now - 5_000, now - 2_000], now)).toBe(true);
    expect(mayReplay([now - 9_000, now - 5_000, now - 2_000], now)).toBe(false);
    // a minute on, the old ones no longer count
    expect(mayReplay([now - 70_000, now - 65_000, now - 2_000], now)).toBe(true);
  });
});
