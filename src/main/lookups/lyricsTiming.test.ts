import { describe, expect, it } from "vitest";
import {
  borrowedTimes,
  comparable,
  endsEarly,
  movedBy,
  steadyShift,
  type TimedRecord,
} from "./lyricsTiming";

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

describe("a song's line times held to its other records'", () => {
  const at = [10, 24, 39, 52, 71, 90, 118, 150];
  const timed = (move: (t: number, i: number) => number, from = 0): string =>
    at
      .map((t, i) => `[0${Math.floor(move(t, i) / 60)}:${(move(t, i) % 60).toFixed(2)}] line ${i}`)
      .slice(from)
      .join("\n");
  const LATE = timed((t) => t);
  const early = timed((t) => t - 2);
  /** The same, timed by another hand. */
  const byHand = timed((t, i) => t - 2.3 + (i % 3) * 0.3);
  const as = (synced: string, duration = 200): TimedRecord => ({ duration, syncedLyrics: synced });

  it("move to where the others agree, by the same for every line", () => {
    expect(steadyShift(LATE, 200, [as(early), as(byHand), as(LATE)])).toBeCloseTo(-2, 1);
    // and one that leaves out the opening agrees as well
    expect(steadyShift(LATE, 200, [as(timed((t) => t - 2, 2)), as(byHand)])).toBeLessThan(-1.5);
    // as well when they run early
    expect(steadyShift(early, 200, [as(LATE), as(timed((t, i) => t + (i % 2) * 0.5))])).toBe(2.13);
  });

  it("stay where they are on one timing's word, however many albums it is filed under", () => {
    expect(steadyShift(LATE, 200, [as(early), as(early), as(early, 201)])).toBe(0);
  });

  it("stay where they are when as many stand with them as agree on another place", () => {
    const beside = timed((t, i) => t + (i % 2) * 0.5);
    expect(steadyShift(LATE, 200, [as(early), as(byHand), as(beside)])).toBe(0);
  });

  it("stay where they are beside another length, a take that drifts, other words, or a small gap", () => {
    expect(steadyShift(LATE, 200, [as(early, 212), as(byHand, 212)])).toBe(0);
    const drifting = [0.9, 0.93].map((by) => as(timed((t) => t * by)));
    expect(steadyShift(LATE, 200, drifting)).toBe(0);
    const others = [early, byHand].map((s) => as(s.replace(/line/g, "word")));
    expect(steadyShift(LATE, 200, others)).toBe(0);
    const close = [timed((t) => t - 0.8), timed((t, i) => t - 0.8 + (i % 2) * 0.4)];
    expect(
      steadyShift(
        LATE,
        200,
        close.map((s) => as(s)),
      ),
    ).toBe(0);
    expect(steadyShift(LATE, null, [as(early), as(byHand)])).toBe(0);
  });

  it("are held to others' with lines enough alone", () => {
    expect(comparable(LATE)).toBe(true);
    expect(comparable("[00:26.00] one\n[01:58.00] two")).toBe(false);
  });

  it("move whole, none before the song starts, each tag of a shared line too", () => {
    expect(movedBy("[00:01.00][01:00.50] a\n[00:30.00] b", -2)).toBe(
      "[00:00.00][00:58.50] a\n[00:28.00] b",
    );
    expect(movedBy("[00:59.99] a", 0.02)).toBe("[01:00.01] a");
    expect(movedBy("[0:5] a", 0)).toBe("[0:5] a");
  });
});
