import { describe, expect, it } from "vitest";
import { faderNotches, MIN_NOTCH_PX } from "./faderNotches";

// The fader's travel into notches (display/VolumeFader): its whole length the whole range, nothing
// to the ceiling, the level moving with the finger from where it was, what's left counted next.

describe("the fader's travel", () => {
  it("is a notch for each length over the ceiling, up or down, what's left kept for the next move", () => {
    // 300 points, a limit of 60: five points a notch
    expect(faderNotches(12, 300, 60)).toEqual({ notches: 2, rest: 2 });
    expect(faderNotches(-12, 300, 60)).toEqual({ notches: -2, rest: -2 });
    expect(faderNotches(4, 300, 60)).toEqual({ notches: 0, rest: 4 });
  });

  it("goes the whole range in the fader's whole length, whatever the limit", () => {
    expect(faderNotches(300, 300, 60).notches).toBe(60);
    expect(faderNotches(300, 300, 100).notches).toBe(100);
  });

  it("never takes less than its least travel a notch, a short fader and a high ceiling", () => {
    expect(faderNotches(10, 50, 100)).toEqual({ notches: 10 / MIN_NOTCH_PX, rest: 0 });
  });

  it("adds up across moves as one long move does", () => {
    let rest = 0;
    let sum = 0;
    for (const step of [3, 3, 3, 3, 3, 3, 3, 3, 3, 3]) {
      const got = faderNotches(rest + step, 300, 60);
      sum += got.notches;
      rest = got.rest;
    }
    expect(sum).toBe(faderNotches(30, 300, 60).notches);
  });
});
