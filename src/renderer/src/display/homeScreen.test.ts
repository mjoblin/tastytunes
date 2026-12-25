import { describe, expect, it } from "vitest";
import { canJoinHomeScreen } from "./homeScreen";

describe("whether a page says it can join the Home Screen", () => {
  it("is in an iPad's or iPhone's browser alone, and never once opened from there", () => {
    expect(canJoinHomeScreen(false, 5)).toBe(true);
    expect(canJoinHomeScreen(true, 5)).toBe(false);
    // another tablet's browser doesn't say, and a Mac has no touch
    expect(canJoinHomeScreen(undefined, 5)).toBe(false);
    expect(canJoinHomeScreen(false, 0)).toBe(false);
  });
});
