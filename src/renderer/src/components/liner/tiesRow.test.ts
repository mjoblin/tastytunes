import { describe, expect, it } from "vitest";
import { cardsPerRow, tiesShown } from "./tiesRow";

describe("the related artists' row", () => {
  const all = ["a", "b", "c", "d", "e"];
  it("shows every card and offers nothing more until the row is measured", () => {
    expect(tiesShown(all, null, false)).toEqual({ shown: all, beyondRow: 0 });
    expect(tiesShown(all, null, true)).toEqual({ shown: all, beyondRow: 0 });
  });
  it("shows the one row closed, all of them open, and how many lie beyond the row", () => {
    expect(tiesShown(all, 3, false)).toEqual({ shown: ["a", "b", "c"], beyondRow: 2 });
    expect(tiesShown(all, 3, true)).toEqual({ shown: all, beyondRow: 2 });
    expect(tiesShown(all, 8, false)).toEqual({ shown: all, beyondRow: 0 });
  });
  it("fits cards by the row's width, one at the least", () => {
    expect(cardsPerRow(400, 76, 12)).toBe(4);
    expect(cardsPerRow(76, 76, 12)).toBe(1);
    expect(cardsPerRow(10, 76, 12)).toBe(1);
  });
});
