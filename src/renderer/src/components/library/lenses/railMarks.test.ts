import { describe, expect, it } from "vitest";
import { letterAlong, letterAtTop, litMark, railMarks } from "./railMarks";

const AZ = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

describe("railMarks", () => {
  it("shows every letter where each has its row", () => {
    const marks = railMarks(AZ, 40);
    expect(marks).toHaveLength(27);
    expect(marks.every((m) => !m.dot)).toBe(true);
  });

  it("where short, runs letter, dot, letter from the first letter to the last", () => {
    const marks = railMarks(AZ, 14);
    expect(marks).toHaveLength(13);
    expect(marks[0]).toEqual({ letter: "#", dot: false });
    expect(marks.at(-1)).toEqual({ letter: "Z", dot: false });
    expect(marks.map((m) => m.dot)).toEqual(marks.map((_, i) => i % 2 === 1));
    // each mark lands on a letter further on than the last
    const at = marks.map((m) => AZ.indexOf(m.letter));
    expect(at.every((v, i) => i === 0 || v > at[i - 1])).toBe(true);
  });

  it("keeps three marks at the least, and a short list whole", () => {
    expect(railMarks(AZ, 1).map((m) => m.letter)).toEqual(["#", "M", "Z"]);
    expect(railMarks(["A", "B", "C"], 1)).toHaveLength(3);
  });
});

describe("letterAlong", () => {
  it("reads a finger across the whole alphabet, ends included", () => {
    expect(letterAlong(AZ, 0)).toBe("#");
    expect(letterAlong(AZ, 0.5)).toBe("M");
    expect(letterAlong(AZ, 1)).toBe("Z");
    expect(letterAlong(AZ, -0.2)).toBe("#");
    expect(letterAlong([], 0.5)).toBeUndefined();
  });
});

describe("litMark", () => {
  it("lights the letter's own mark, else the last mark before it", () => {
    const marks = railMarks(AZ, 14);
    expect(litMark(marks, AZ, "#")).toBe(0);
    expect(litMark(marks, AZ, "Z")).toBe(marks.length - 1);
    const b = litMark(marks, AZ, "B");
    expect(AZ.indexOf(marks[b].letter)).toBeLessThanOrEqual(AZ.indexOf("B"));
    expect(litMark(marks, AZ, null)).toBe(-1);
  });
});

describe("the letter the rail lights", () => {
  // five to a row: N's one card ends the row S begins in
  const starts = new Map([
    ["F", 0],
    ["M", 1],
    ["N", 25],
    ["S", 27],
    ["V", 58],
  ]);

  it("is the top card's as the grid scrolls", () => {
    expect(letterAtTop(starts, 0, null)).toBe("F");
    expect(letterAtTop(starts, 5, null)).toBe("M");
    expect(letterAtTop(starts, 30, null)).toBe("S");
  });

  it("is the one pressed while the grid stands where the press landed, its row begun by another's cards", () => {
    expect(letterAtTop(starts, 25, null)).toBe("N");
    expect(letterAtTop(starts, 25, { letter: "S", top: 25 })).toBe("S");
    // the last letter's row, short of the top
    expect(letterAtTop(starts, 40, { letter: "V", top: 40 })).toBe("V");
  });

  it("goes back to the top card's once the grid moves on, or the letter is searched away", () => {
    expect(letterAtTop(starts, 30, { letter: "V", top: 40 })).toBe("S");
    expect(letterAtTop(new Map([["F", 0]]), 0, { letter: "S", top: 0 })).toBe("F");
  });
});
