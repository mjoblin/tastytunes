import { describe, expect, it } from "vitest";
import { yearsToRead } from "@/lib/historyYears";

const at = (year: number, month: number, day: number): number =>
  new Date(year, month - 1, day, 12).getTime();
const YEARS = [2025, 2026, 2027];

describe("the years the Timeline reads as it opens", () => {
  it("is the newest alone for most of a year", () => {
    expect(yearsToRead(YEARS, at(2027, 2, 1), false)).toEqual([2027]);
    expect(yearsToRead(YEARS, at(2027, 12, 31), false)).toEqual([2027]);
  });

  it("takes the year before with it in a year's first month", () => {
    expect(yearsToRead(YEARS, at(2027, 1, 1), false)).toEqual([2026, 2027]);
    expect(yearsToRead(YEARS, at(2027, 1, 29), false)).toEqual([2026, 2027]);
  });

  it("is the last year played in, however long ago", () => {
    expect(yearsToRead([2024, 2025], at(2027, 1, 1), false)).toEqual([2025]);
    expect(yearsToRead([], at(2027, 1, 1), false)).toEqual([]);
  });

  it("is every year once something narrows the list", () => {
    expect(yearsToRead(YEARS, at(2027, 6, 1), true)).toEqual(YEARS);
  });
});
