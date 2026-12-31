import { describe, expect, it } from "vitest";
import { ASIDE_PX, asideAt, axisOf, FLICK, staysOpen } from "./rowSwipe";

describe("a row slid aside", () => {
  it("waits until a finger is plainly going across, and leaves the rest to the list", () => {
    expect(axisOf(-5, 3)).toBeNull();
    expect(axisOf(-12, 4)).toBe("across");
    expect(axisOf(-9, 14)).toBe("along");
    // as much one as the other is a scroll
    expect(axisOf(-10, 10)).toBe("along");
  });

  it("goes with the finger, never right of its place, and slower past the button", () => {
    expect(asideAt(-40, false)).toBe(40);
    expect(asideAt(30, false)).toBe(0);
    expect(asideAt(-ASIDE_PX - 30, false)).toBe(ASIDE_PX + 10);
    // one already open is taken from where it stands
    expect(asideAt(0, true)).toBe(ASIDE_PX);
    expect(asideAt(50, true)).toBe(ASIDE_PX - 50);
  });

  it("stays past halfway, or as a flick went", () => {
    expect(staysOpen(ASIDE_PX / 2 + 1, 0)).toBe(true);
    expect(staysOpen(ASIDE_PX / 2 - 1, 0)).toBe(false);
    expect(staysOpen(12, -FLICK)).toBe(true);
    expect(staysOpen(ASIDE_PX, FLICK)).toBe(false);
  });
});
