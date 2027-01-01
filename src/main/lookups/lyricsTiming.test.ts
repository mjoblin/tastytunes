import { describe, expect, it } from "vitest";
import { borrowedTimes, endsEarly, type TimedRecord } from "./lyricsTiming";

const lrc = (...times: number[]): string =>
  times.map((t) => `[${Math.floor(t / 60)}:${(t % 60).toFixed(2)}] a line`).join("\n");
const STUDIO = lrc(26, 60.5, 118, 165, 207.6);
const at = (synced: string, ...lengths: number[]): TimedRecord[] =>
  lengths.map((duration) => ({ duration, syncedLyrics: synced }));

describe("a song's line times", () => {
  it("are another recording's when as many shorter ones, all of a length, carry the very same", () => {
    const studio = at(STUDIO, 230, 230, 231);
    expect(borrowedTimes(STUDIO, 337, [...at(STUDIO, 337, 337, 338), ...studio])).toBe(true);
    // the record itself needn't be on the search's list
    expect(borrowedTimes(STUDIO, 337, studio)).toBe(true);
    // two uploads round a time their own way
    const rounded = lrc(26.1, 60.3, 118.2, 165, 207.9);
    expect(borrowedTimes(STUDIO, 337, at(rounded, 230, 231))).toBe(true);
  });

  it("are its own when more records at its own length carry them than at any one shorter", () => {
    const own = at(STUDIO, 336, 336, 337, 338);
    expect(borrowedTimes(STUDIO, 337, [...own, ...at(STUDIO, 230, 230, 231)])).toBe(false);
    // shorter ones of many lengths are strays, not a recording
    expect(borrowedTimes(STUDIO, 337, [...own, ...at(STUDIO, 215, 230, 245, 260, 275)])).toBe(
      false,
    );
  });

  it("are its own beside one shorter edit, with the same opening", () => {
    expect(borrowedTimes(STUDIO, 600, at(STUDIO, 600, 232))).toBe(false);
    expect(borrowedTimes(STUDIO, 600, at(STUDIO, 232))).toBe(false);
  });

  it("are its own when the shorter recordings' times are others, or there are none", () => {
    const other = lrc(20, 52, 101, 150, 190);
    expect(borrowedTimes(STUDIO, 337, at(other, 230, 230, 230))).toBe(false);
    expect(borrowedTimes(STUDIO, 337, at(lrc(26, 60.5, 118), 230, 230))).toBe(false);
    expect(borrowedTimes(STUDIO, 337, [{ duration: 230, syncedLyrics: null }, {}])).toBe(false);
  });

  it("aren't asked about when the track ends soon after its last line, or has no length", () => {
    expect(endsEarly(STUDIO, 240)).toBe(false);
    expect(endsEarly(STUDIO, 337)).toBe(true);
    expect(endsEarly(STUDIO, null)).toBe(false);
    expect(endsEarly("no times here", 337)).toBe(false);
    expect(borrowedTimes(STUDIO, 240, at(STUDIO, 215, 215, 215))).toBe(false);
    expect(borrowedTimes(STUDIO, null, at(STUDIO, 230, 230))).toBe(false);
  });
});
