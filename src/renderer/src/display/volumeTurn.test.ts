import { describe, expect, it } from "vitest";
import { STEP_DEG, turnBetween } from "./volumeTurn";

describe("the volume ring's turn", () => {
  it("is the short way round, clockwise positive", () => {
    expect(turnBetween(10, 30)).toBe(20);
    expect(turnBetween(30, 10)).toBe(-20);
    // across the left, where the angle jumps from 180 to -180
    expect(turnBetween(170, -170)).toBe(20);
    expect(turnBetween(-170, 170)).toBe(-20);
  });

  it("owes a step for about a detent's travel", () => {
    expect(STEP_DEG).toBeGreaterThanOrEqual(5);
    expect(STEP_DEG).toBeLessThanOrEqual(12);
  });
});
