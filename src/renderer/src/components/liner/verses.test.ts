import { describe, expect, it } from "vitest";
import { parseLrc } from "@shared/lrc";
import { lyricRows, secondColumn, sungRow } from "./verses";

const seen = (plain: string | null, lrc: string | null): string[] =>
  lyricRows(plain, lrc ? parseLrc(lrc) : null).map(
    (r) => (r.verse ? "| " : "") + (r.text || "music"),
  );

const TIMED = "[00:10.00] One\n[00:14.00] Two\n[00:18.00] Three\n[00:22.00] Four";

describe("a song's words in their verses", () => {
  it("takes the verses of timed words from the plain ones that come with them", () => {
    expect(seen("One\nTwo\n\nThree\nFour", TIMED)).toEqual(["| One", "Two", "| Three", "Four"]);
    // punctuation and capitals differ now and then, and a line can be missing from either
    expect(seen("one,\n\nthree!\nFour", TIMED)).toEqual(["| One", "Two", "| Three", "Four"]);
    expect(seen("One\nTwo\n\nNot there\nThree\nFour", TIMED)).toEqual([
      "| One",
      "Two",
      "Three",
      "Four",
    ]);
  });

  it("breaks where a timed line has no words, and says the music's own only for a long one", () => {
    const short = "[00:10.00] One\n[00:14.00]\n[00:17.00] Two\n[00:20.00]";
    expect(seen(null, short)).toEqual(["| One", "| Two"]);
    const long = "[00:00.00]\n[00:20.00] One\n[00:24.00]\n[00:40.00] Two";
    expect(seen(null, long)).toEqual(["| music", "| One", "| music", "| Two"]);
  });

  it("guesses no verse where neither marks one", () => {
    expect(seen("One\nTwo\nThree\nFour", TIMED)).toEqual(["| One", "Two", "Three", "Four"]);
    expect(seen(null, TIMED)).toEqual(["| One", "Two", "Three", "Four"]);
  });

  it("reads plain words alone by their blank lines", () => {
    expect(seen("One\r\nTwo\r\n\r\n\r\nThree\n", null)).toEqual(["| One", "Two", "| Three"]);
    expect(seen("  \n", null)).toEqual([]);
    expect(seen(null, null)).toEqual([]);
  });

  it("counts the sung line as the lines came, none being sung in a space between verses", () => {
    const rows = lyricRows(
      null,
      parseLrc("[00:10.00] One\n[00:14.00]\n[00:17.00] Two\n[00:20.00]"),
    );
    expect(sungRow(rows, -1)).toEqual({ at: -1, sung: false });
    expect(sungRow(rows, 0)).toEqual({ at: 0, sung: true });
    expect(sungRow(rows, 1)).toEqual({ at: 0, sung: false });
    expect(sungRow(rows, 2)).toEqual({ at: 1, sung: true });
    expect(sungRow(rows, 3)).toEqual({ at: 1, sung: false });
  });

  it("begins the second column at a verse, the two as near in length as verses allow", () => {
    const of = (...verses: number[]): ReturnType<typeof lyricRows> =>
      lyricRows(verses.map((n) => Array(n).fill("la").join("\n")).join("\n\n"), null);
    expect(secondColumn(of(4, 4, 4, 4))).toBe(8);
    expect(secondColumn(of(4, 4, 4))).toBe(8);
    expect(secondColumn(of(2, 9, 3))).toBe(11);
    // no verses marked: halved
    expect(secondColumn(of(9))).toBe(5);
    // never at the music's own row
    const played = lyricRows(
      null,
      parseLrc("[00:01.00] A\n[00:02.00] B\n[00:03.00]\n[00:20.00] C\n[00:21.00] D"),
    );
    expect(played[secondColumn(played)].text).toBe("C");
  });
});
