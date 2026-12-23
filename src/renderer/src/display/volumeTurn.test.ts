import { describe, expect, it } from "vitest";
import { DEAD_CENTER, outOfCenter, STEP_DEG, turnBetween } from "./volumeTurn";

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

describe("the middle of the ring", () => {
  it("counts no turn inside its middle, and does from there out", () => {
    // a ring 200px across: its half 100, the middle's edge 35 out
    expect(outOfCenter(0, 0, 100)).toBe(false);
    expect(outOfCenter(20, 20, 100)).toBe(false);
    expect(outOfCenter(DEAD_CENTER * 100, 0, 100)).toBe(true);
    expect(outOfCenter(0, -80, 100)).toBe(true);
  });
});
