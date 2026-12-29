import { describe, expect, it } from "vitest";
import { isPageLongPress } from "./longPress";

describe("isPageLongPress", () => {
  it("is a finger's or a pen's, off a field", () => {
    expect(isPageLongPress("touch", false)).toBe(true);
    expect(isPageLongPress("pen", false)).toBe(true);
  });

  it("leaves a field its menu, and a mouse its right-click", () => {
    expect(isPageLongPress("touch", true)).toBe(false);
    expect(isPageLongPress("mouse", false)).toBe(false);
    expect(isPageLongPress(undefined, false)).toBe(false);
  });
});
