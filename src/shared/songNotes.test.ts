import { describe, expect, it } from "vitest";
import type { SongFacts, TrackInfo } from "./model";
import { albumCoreKey, firstRelease, songVideo, youtubeUrl } from "./songNotes";

const facts = (album: string | null): SongFacts => ({
  videos: [],
  released: null,
  album: album ? { id: "Q1", name: album } : null,
});
const info = (
  firstReleased: string | null,
  albumYear: number | null,
  album: string | null = null,
): Pick<TrackInfo, "firstReleased" | "albumYear" | "wikidataFacts"> => ({
  firstReleased,
  albumYear,
  wikidataFacts: facts(album),
});

describe("where a song first came out", () => {
  it("says the year and the album when the album playing is a later one (a best-of)", () => {
    expect(firstRelease(info("1997-01-29", 2000, "Blur"), "Blur: The Best Of")).toEqual({
      year: 1997,
      album: "Blur",
    });
  });

  it("says the year alone when only the year differs, or Wikidata names no album", () => {
    expect(firstRelease(info("1997-01-29", 2000), "Blur: The Best Of")).toEqual({
      year: 1997,
      album: null,
    });
    expect(firstRelease(info("1994", 2012, "Parklife"), "Parklife (Special Edition)")).toEqual({
      year: 1994,
      album: null,
    });
  });

  it("says nothing on the album it first came out on, in any edition", () => {
    expect(firstRelease(info("1997-01-29", 1997, "Blur"), "Blur")).toBeNull();
    expect(firstRelease(info("1997-01-29", 1997, "Blur"), "Blur [Disc 1]")).toBeNull();
    expect(firstRelease(info("1997", null, "Blur"), "Blur (Remastered)")).toBeNull();
  });

  it("says nothing when it can't tell: no date, or neither the album's year nor its name", () => {
    expect(firstRelease(info(null, 2000, "Blur"), "Blur: The Best Of")).toBeNull();
    expect(firstRelease(info("1997", null), "Blur: The Best Of")).toBeNull();
  });

  it("knows an edition's title as the album's", () => {
    expect(albumCoreKey("Blur (Remastered) [Disc 1]")).toBe(albumCoreKey("blur"));
    expect(albumCoreKey("(What's the Story) Morning Glory?")).toBe(
      albumCoreKey("(What's the Story) Morning Glory?"),
    );
  });
});

describe("the song's video", () => {
  it("is the preferred one, else the length nearest the track's, else the first", () => {
    const a = { id: "aaaaaaaaaaa", secs: 300, preferred: false };
    const b = { id: "bbbbbbbbbbb", secs: 125, preferred: false };
    const c = { id: "ccccccccccc", secs: null, preferred: true };
    expect(songVideo([a, b, c], 121)?.id).toBe("ccccccccccc");
    expect(songVideo([a, b], 121)?.id).toBe("bbbbbbbbbbb");
    expect(songVideo([a, b], null)?.id).toBe("aaaaaaaaaaa");
    expect(songVideo([], 121)).toBeNull();
  });

  it("links YouTube's page for it", () => {
    expect(youtubeUrl("SSbBvKaM6sk")).toBe("https://www.youtube.com/watch?v=SSbBvKaM6sk");
  });
});
