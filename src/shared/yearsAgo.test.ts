import { describe, expect, it } from "vitest";
import { yearsAgoToday } from "./yearsAgo";

const day = (year: number, month: number | null, d: number | null) => ({ year, month, day: d });
const TODAY = new Date(2026, 9, 30, 15, 0); // 30 October 2026, local time

describe("a date that falls today", () => {
  it("says how many years ago, when the day is today and the year is the line's", () => {
    expect(yearsAgoToday(day(2000, 10, 30), 2000, TODAY)).toBe(26);
    expect(yearsAgoToday(day(2025, 10, 30), 2025, TODAY)).toBe(1);
  });

  it("says nothing on another day, for a month or a year alone, or a year the line doesn't state", () => {
    expect(yearsAgoToday(day(2000, 10, 29), 2000, TODAY)).toBeNull();
    expect(yearsAgoToday(day(2000, 10, null), 2000, TODAY)).toBeNull();
    expect(yearsAgoToday(day(2000, null, null), 2000, TODAY)).toBeNull();
    expect(yearsAgoToday(day(2000, 10, 30), 1999, TODAY)).toBeNull();
    expect(yearsAgoToday(day(2000, 10, 30), null, TODAY)).toBeNull();
    expect(yearsAgoToday(null, 2000, TODAY)).toBeNull();
  });

  it("says nothing when the app's other date for the release has another day", () => {
    // "Song 2": MusicBrainz's 29 January against Wikidata's 7 April, on 7 April
    const april7 = new Date(2026, 3, 7, 12, 0);
    expect(yearsAgoToday(day(1997, 4, 7), 1997, april7, "1997-01-29")).toBeNull();
    expect(yearsAgoToday(day(1997, 4, 7), 1997, april7, "1997-04-07")).toBe(29);
    expect(yearsAgoToday(day(1997, 4, 7), 1997, april7, "1997")).toBe(29);
    expect(yearsAgoToday(day(1997, 4, 7), 1997, april7, null)).toBe(29);
  });

  it("says nothing for this year's date", () => {
    expect(yearsAgoToday(day(2026, 10, 30), 2026, TODAY)).toBeNull();
  });
});
