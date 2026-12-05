import { describe, expect, it } from "vitest";
import { cardRows, stepInRows } from "./cardRows";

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

describe("an arrow's step through a grid with a break", () => {
  // six dated albums, five columns, then the rest
  const g = cardRows(14, 5, 6);
  it("goes down and up within the column, the short row before the break included", () => {
    // row 0: 0-4, row 1: 5, row 2: 6-10, row 3: 11-13
    expect(stepInRows("ArrowDown", 1, 14, g)).toBe(5);
    expect(stepInRows("ArrowDown", 5, 14, g)).toBe(6);
    expect(stepInRows("ArrowUp", 8, 14, g)).toBe(5);
    expect(stepInRows("ArrowUp", 5, 14, g)).toBe(0);
    expect(stepInRows("ArrowDown", 9, 14, g)).toBe(13);
  });

  it("goes along the row and to the ends; other keys aren't the grid's", () => {
    expect(stepInRows("ArrowRight", 5, 14, g)).toBe(6);
    expect(stepInRows("ArrowLeft", 0, 14, g)).toBe(0);
    expect(stepInRows("End", 3, 14, g)).toBe(13);
    expect(stepInRows("Enter", 3, 14, g)).toBeNull();
  });
});
