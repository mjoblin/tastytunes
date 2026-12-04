import { describe, expect, it } from "vitest";
import type { SongFacts, TrackInfo } from "./model";
import {
  albumCoreKey,
  firstRelease,
  recordingVideo,
  songVideo,
  youtubeSearchUrl,
  youtubeUrl,
} from "./songNotes";

// Wikidata's own date for the song is the recording's year unless a test says otherwise
const facts = (album: string | null, songYear: number | null): SongFacts => ({
  videos: [{ id: "SSbBvKaM6sk", secs: 123, preferred: false }],
  released: songYear != null ? { year: songYear, month: 4, day: 7 } : null,
  album: album ? { id: "Q1", name: album } : null,
});
const info = (
  firstReleased: string | null,
  albumYear: number | null,
  album: string | null = null,
  more: { songYear?: number | null; performance?: string[] } = {},
): Pick<TrackInfo, "firstReleased" | "albumYear" | "performance" | "wikidataFacts"> => ({
  firstReleased,
  albumYear,
  performance: more.performance ?? [],
  wikidataFacts: facts(
    album,
    more.songYear !== undefined
      ? more.songYear
      : firstReleased
        ? Number(firstReleased.slice(0, 4))
        : null,
  ),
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

  it("names the song's album only when it is this recording's: not for a cover, a live take, or a later recording", () => {
    // a cover recorded in 2002 of a song from a 1994 album
    expect(
      firstRelease(
        info("2002", 2002, "The Downward Spiral", { songYear: 1994, performance: ["cover"] }),
        "Covers",
      ),
    ).toBeNull();
    // a live take first out on a 1992 live album, of a 1975 song
    expect(
      firstRelease(
        info("1992", 2005, "Night at the Opera", { songYear: 1975, performance: ["live"] }),
        "Best of Live",
      ),
    ).toEqual({ year: 1992, album: null });
    // the recording is later than Wikidata dates the song, unmarked: the album is not named
    expect(
      firstRelease(info("2002", 2010, "The Downward Spiral", { songYear: 1994 }), "Hits"),
    ).toEqual({
      year: 2002,
      album: null,
    });
  });

  it("knows an edition's title as the album's", () => {
    expect(albumCoreKey("Blur (Remastered) [Disc 1]")).toBe(albumCoreKey("blur"));
    // a file's hyphen and straight quotes are MusicBrainz's dash and curly ones
    expect(albumCoreKey("Night Falls - Day Breaks")).toBe(
      albumCoreKey("Night Falls \u2013 Day Breaks"),
    );
    expect(albumCoreKey("Don't Look Back\u2026")).toBe(albumCoreKey("Don\u2019t Look Back..."));
    expect(albumCoreKey("(What's the Story) Morning Glory?")).toBe(
      albumCoreKey("(What's the Story) Morning Glory?"),
    );
  });
});

describe("the recording's video", () => {
  it("is the song's, but none for a cover or a live take (the video is the original's)", () => {
    expect(recordingVideo(info("1997", 2000, "Blur"), 121)?.id).toBe("SSbBvKaM6sk");
    expect(recordingVideo(info("2002", 2002, null, { performance: ["cover"] }), 121)).toBeNull();
    expect(recordingVideo(info("1997", 1999, null, { performance: ["live"] }), 121)).toBeNull();
  });

  it("is none for a re-recording: the song's year and the recording's both known and different", () => {
    expect(recordingVideo(info("2012", 2012, null, { songYear: 1997 }), 121)).toBeNull();
    // either year unknown: the video stays
    expect(recordingVideo(info("2012", 2012, null, { songYear: null }), 121)?.id).toBe(
      "SSbBvKaM6sk",
    );
    expect(recordingVideo(info(null, 2012, null, { songYear: 1997 }), 121)?.id).toBe("SSbBvKaM6sk");
  });
});

describe("another recording than the song's original", () => {
  // the album's recording out in 1991, Wikidata dating the song by its single, the year after
  const single = info("1991-09-24", 2003, "Blood Sugar Sex Magik", { songYear: 1992 });
  // the song re-recorded in 2012 and played from a 2015 collection, Wikidata dating it to 1997
  const remake = info("2012", 2015, "Blur", { songYear: 1997 });

  it("is not a single released the year after its album: it keeps its video and its album", () => {
    expect(recordingVideo(single, 125)?.id).toBe("SSbBvKaM6sk");
    expect(firstRelease(single, "Greatest Hits")).toEqual({
      year: 1991,
      album: "Blood Sugar Sex Magik",
    });
  });

  it("is a later re-recording: it loses both", () => {
    expect(recordingVideo(remake, 121)).toBeNull();
    expect(firstRelease(remake, "Remakes")).toEqual({ year: 2012, album: null });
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

  it("is none whose length is past half or twice the track's: another cut of the song", () => {
    const live = { id: "lllllllllll", secs: 1240, preferred: false };
    const edit = { id: "eeeeeeeeeee", secs: 95, preferred: false };
    const untimed = { id: "uuuuuuuuuuu", secs: null, preferred: false };
    // a 10-minute live set and a 1:35 edit for a 4:01 track: neither
    expect(songVideo([live], 241)).toBeNull();
    expect(songVideo([edit], 241)).toBeNull();
    // a long music video with an intro is still the song's (548 s against 708 s)
    expect(songVideo([{ id: "jjjjjjjjjjj", secs: 708, preferred: false }], 548)?.id).toBe(
      "jjjjjjjjjjj",
    );
    // with none near, one whose length isn't known; a preferred one whatever its length
    expect(songVideo([live, untimed], 241)?.id).toBe("uuuuuuuuuuu");
    expect(songVideo([{ ...live, preferred: true }], 241)?.id).toBe("lllllllllll");
  });

  it("links YouTube's page for it", () => {
    expect(youtubeUrl("SSbBvKaM6sk")).toBe("https://www.youtube.com/watch?v=SSbBvKaM6sk");
  });

  it("searches YouTube for any track by its artist and title", () => {
    expect(youtubeSearchUrl("Green Day", "Jesus of Suburbia")).toBe(
      "https://www.youtube.com/results?search_query=Green%20Day%20Jesus%20of%20Suburbia",
    );
    expect(youtubeSearchUrl("AC/DC", "T.N.T. & More?")).toBe(
      "https://www.youtube.com/results?search_query=AC%2FDC%20T.N.T.%20%26%20More%3F",
    );
  });
});
