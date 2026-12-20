import { describe, expect, it } from "vitest";
import { volumeCeiling } from "./volumeCeiling";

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
