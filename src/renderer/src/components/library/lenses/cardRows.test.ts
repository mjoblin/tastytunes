import { describe, expect, it } from "vitest";
import { cardRows } from "./cardRows";

const layout = (count: number, cols: number, breakAt: number | null): number[][] => {
  const g = cardRows(count, cols, breakAt);
  return Array.from({ length: g.rows }, (_, r) =>
    Array.from({ length: g.rowEnd(r) - g.rowStart(r) }, (_, j) => g.rowStart(r) + j),
  );
};

describe("a card grid's rows with a break", () => {
  it("starts the rest on a fresh row after the known part, the row a heading sits over", () => {
    expect(layout(10, 4, 6)).toEqual([
      [0, 1, 2, 3],
      [4, 5],
      [6, 7, 8, 9],
    ]);
    const g = cardRows(10, 4, 6);
    expect(g.headedRow).toBe(2);
    expect([0, 3, 4, 5, 6, 9].map(g.rowOf)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it("is the grid as it was with no break, or one at either end", () => {
    expect(layout(10, 4, null)).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6, 7],
      [8, 9],
    ]);
    expect(layout(10, 4, 0)).toEqual(layout(10, 4, null));
    expect(layout(10, 4, 10)).toEqual(layout(10, 4, null));
    expect(cardRows(10, 4, null).headedRow).toBeNull();
  });

  it("heads a row of its own when the known part fills its last row", () => {
    expect(layout(9, 3, 3)).toEqual([
      [0, 1, 2],
      [3, 4, 5],
      [6, 7, 8],
    ]);
    expect(cardRows(9, 3, 3).headedRow).toBe(1);
  });
});
