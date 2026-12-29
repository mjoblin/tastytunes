import { describe, expect, it } from "vitest";
import type { AlbumSeries } from "./model";
import { albumHonors, albumRating, starsText } from "./albumLists";

const s = (
  name: string,
  number: string | null = null,
  note: string | null = null,
): AlbumSeries => ({
  name,
  number,
  note,
});
const said = (...series: AlbumSeries[]): string[] =>
  albumHonors({ series }).map((h) => [h.standing, h.title, h.by].filter(Boolean).join(" | "));

describe("the lists and awards an album is on", () => {
  it("says awards won first, then lists of all time, nominations, and a decade's or a year's", () => {
    expect(
      said(
        s("Paste: The 50 Best Albums of 1997", "4"),
        s("Pitchfork: The 150 Best Albums of the 1990s", "3", "2022-09-28"),
        s("Mercury Prize Shortlist Nominees", "1997"),
        s("Apple Music: 100 Best Albums", "12"),
        s("Rolling Stone: 500 Greatest Albums of All Time: 2023 edition", "42"),
        s("Grammy Award: Best Alternative Music Album nominees", "1998 winner"),
      ),
    ).toEqual([
      "Won | Best Alternative Music Album | Grammy Award, 1998",
      "No. 12 | 100 Best Albums | Apple Music",
      "No. 42 | 500 Greatest Albums of All Time | Rolling Stone, 2023",
      "Nominated | Mercury Prize | 1997",
      "No. 3 | 150 Best Albums of the 1990s | Pitchfork, 2022",
      "No. 4 | 50 Best Albums of 1997 | Paste",
    ]);
  });

  it("says a list once, by its newest edition", () => {
    expect(
      said(
        s("Rolling Stone: 500 Greatest Albums of All Time: 2003 edition", "17"),
        s("Rolling Stone: 500 Greatest Albums of All Time: 2023 edition", "6"),
        s("Rolling Stone: 500 Greatest Albums of All Time: 2012 edition", "17"),
      ),
    ).toEqual(["No. 6 | 500 Greatest Albums of All Time | Rolling Stone, 2023"]);
  });

  it("gives the book's numbers, which are pages, as no place", () => {
    expect(said(s("1001 Albums You Must Hear Before You Die", "685", "2005 edition"))).toEqual([
      "1001 Albums You Must Hear Before You Die | Book, 2005",
    ]);
  });

  it("reads a place only where it is one", () => {
    expect(
      said(
        s("Pitchfork: The 25 Best Grunge Albums of the 90s"),
        s("Stereogum: The 50 Best Albums of 2024", "2024.06.07"),
        s("Uncut: The 100 Greatest Debut Albums", "140"),
      ),
    ).toEqual([
      "25 Best Grunge Albums of the 90s | Pitchfork",
      "100 Greatest Debut Albums | Uncut",
      "50 Best Albums of 2024 | Stereogum",
    ]);
  });

  it("reads each way an award marks its winner, its nominees and its long list", () => {
    expect(
      said(
        s("Juno Awards: Alternative Album of the Year", "2003: winner"),
        s("Polaris Music Prize nominees", "2018 – Winner / Gagnant"),
        s("Polaris Music Prize nominees", "2008 – Long List / Longue liste"),
        s("Welsh Music Prize 2011 nominees"),
        s("Brit Award for British Album of the Year", "2007 winner"),
      ),
    ).toEqual([
      "Won | Polaris Music Prize | 2018",
      "Won | British Album of the Year | Brit Award, 2007",
      "Won | Alternative Album of the Year | Juno Award, 2003",
      "Nominated | Welsh Music Prize | 2011",
      "Longlisted | Polaris Music Prize | 2008",
    ]);
  });

  it("leaves out charts, certificates, songs, one critic's year and lists of no standing", () => {
    expect(
      said(
        s("Music Genre Tree", null, "canonical album list"),
        s("Music Canada Certified Diamond Albums"),
        s("Offizielle deutsche Charts – Album-Jahrescharts 2025", "46"),
        s("Jaguaro: One Hundred Albums You Should Remove From Your Collection Immediately", "3"),
        s("TheNeedleDrop: 50 Best Albums of 2017", "1"),
        s("Billboard 200 Decade-End Chart", "9"),
        s("Rolling Stone: 500 Greatest Songs of All Time", "1"),
        s("Quarterly: The 10 Best Albums", "1"),
        s("Timeless: The 10 Best Albums", "1"),
        s("33⅓", "15"),
      ),
    ).toEqual([]);
    expect(albumHonors({})).toEqual([]);
  });
});

describe("an album's rating", () => {
  it("is said once enough people gave one", () => {
    expect(albumRating({ rating: { stars: 3, votes: 3 } })).toBeNull();
    expect(albumRating({ rating: { stars: 4.45, votes: 76 } })).toEqual({ stars: 4.45, votes: 76 });
    expect(albumRating({ rating: null })).toBeNull();
    expect(albumRating({})).toBeNull();
  });
  it("is written to one place", () => {
    expect([4.45, 4, 3.35].map(starsText)).toEqual(["4.5", "4.0", "3.4"]);
  });
});
