import { describe, expect, it } from "vitest";
import { volumeCeiling, volumeKeyStep } from "./volumeCeiling";

describe("the volume's ceiling as drawn", () => {
  it("is the lower of the app's limit and the streamer's own", () => {
    expect(volumeCeiling(80, 50)).toBe(50);
    expect(volumeCeiling(25, 50)).toBe(25);
    expect(volumeCeiling(null, 50)).toBe(50);
    expect(volumeCeiling(40, null)).toBe(40);
  });

  it("takes a streamer at 100, or none reported, as no ceiling of its own", () => {
    expect(volumeCeiling(null, 100)).toBeNull();
    expect(volumeCeiling(null, undefined)).toBeNull();
    expect(volumeCeiling(70, 100)).toBe(70);
  });
});

describe("an arrow key on the volume slider", () => {
  // as the slider reckons it: the level over the ceiling, a step added, back to a whole level
  const press = (level: number, ceiling: number, way: 1 | -1): number => {
    const next = Math.max(0, Math.min(1, level / ceiling + way * volumeKeyStep(ceiling)));
    return Math.round(next * ceiling);
  };
  it("moves the volume 2 points at every level under every limit, stopping at the ends", () => {
    for (let ceiling = 1; ceiling <= 100; ceiling++)
      for (let level = 0; level <= ceiling; level++) {
        expect(press(level, ceiling, 1)).toBe(Math.min(ceiling, level + 2));
        expect(press(level, ceiling, -1)).toBe(Math.max(0, level - 2));
      }
  });
});
