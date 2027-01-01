import { describe, expect, it } from "vitest";
import { TRACKS_ASK_MAX } from "./pageLibrary";
import {
  MAX_RADIO_TAGS,
  PAGE_READS,
  PAGE_READS_HELD,
  PAGE_READS_LISTENING,
  PAGE_READS_STATIONS,
  isLibraryRead,
  isPageRead,
  pageReadArgsOk,
  pageReadRefresh,
} from "./pageReads";

const album = { album: { serverUdn: "uuid:nas-1", id: "a" } };
const playing = { playing: { artist: "Band", title: "Song", album: null, duration: 200 } };

describe("a page read's arguments", () => {
  it("takes what each read's handler takes, a ref of either kind", () => {
    expect(pageReadArgsOk("albumRecord", [album])).toBe(true);
    expect(pageReadArgsOk("albumRecord", [playing])).toBe(true);
    expect(pageReadArgsOk("fetchArtistInfo", ["Band"])).toBe(true);
    expect(pageReadArgsOk("fetchAlbumInfo", ["Band", "Record", false, album])).toBe(true);
    // a missing album's notes, by its release group
    const group = "a1a1a1a1-b2b2-c3c3-d4d4-e5e5e5e5e5e5";
    expect(pageReadArgsOk("fetchAlbumInfo", ["Band", "Record", null, { group }])).toBe(true);
    expect(pageReadArgsOk("fetchAlbumInfo", ["Band", "Record", null, { group: "x" }])).toBe(false);
    expect(pageReadArgsOk("libraryShelf", [])).toBe(true);
    expect(pageReadArgsOk("libraryTitleTracks", [["Record", "Record [Disc 2]"]])).toBe(true);
    expect(pageReadArgsOk("libraryFind", ["cure", null])).toBe(true);
    const ask = { find: "", order: "title", from: 0, count: 100 };
    expect(pageReadArgsOk("libraryTracks", [ask])).toBe(true);
    // a stretch no longer than an answer may be, in an order there is, from a place in a list
    expect(pageReadArgsOk("libraryTracks", [{ ...ask, count: TRACKS_ASK_MAX + 1 }])).toBe(false);
    expect(pageReadArgsOk("libraryTracks", [{ ...ask, order: "plays" }])).toBe(false);
    expect(pageReadArgsOk("libraryTracks", [{ ...ask, from: -1 }])).toBe(false);
    const track = { serverUdn: "u", id: "t" };
    expect(pageReadArgsOk("libraryTrackPlace", ["title", track])).toBe(true);
    expect(pageReadArgsOk("libraryTrackPlace", ["plays", track])).toBe(false);
    expect(pageReadArgsOk("libraryTrackPlace", ["title", { id: "t" }])).toBe(false);
    expect(pageReadArgsOk("listeningYear", [2026])).toBe(true);
    expect(pageReadArgsOk("audioStatsMany", [["k1", "k2"]])).toBe(true);
  });

  it("takes an argument left out as JSON carries it: null, or a field gone", () => {
    // JSON.stringify turns an undefined argument into null and drops an undefined field
    expect(pageReadArgsOk("fetchAlbumInfo", ["Band", "Record", null, album])).toBe(true);
    expect(pageReadArgsOk("albumArt", ["Band", "Record"])).toBe(true);
    expect(pageReadArgsOk("albumsOfPeople", [[{ name: "Someone" }]])).toBe(true);
    expect(
      pageReadArgsOk("fetchTrackInfo", [{ artist: "Band", title: "Song", album: "Record" }]),
    ).toBe(true);
  });

  it("refuses a number where a name goes, a string where a list goes, and one argument too many", () => {
    expect(pageReadArgsOk("fetchArtistInfo", [42])).toBe(false);
    expect(pageReadArgsOk("fetchAlbumInfo", [1, 2])).toBe(false);
    expect(pageReadArgsOk("radioByTags", ["rock"])).toBe(false);
    expect(pageReadArgsOk("albumRecord", [{ album: { serverUdn: 1, id: "a" } }])).toBe(false);
    expect(pageReadArgsOk("albumRecord", [])).toBe(false);
    expect(pageReadArgsOk("libraryShelf", ["more"])).toBe(false);
    expect(pageReadArgsOk("listeningYear", ["2026"])).toBe(false);
    expect(pageReadArgsOk("newReleases", ["popular"])).toBe(true);
    expect(pageReadArgsOk("newReleases", [null])).toBe(true);
    expect(pageReadArgsOk("newReleases", ["mine"])).toBe(false);
    expect(pageReadArgsOk("newReleases", ["library", "year"])).toBe(true);
    expect(pageReadArgsOk("popularReleases", ["half"])).toBe(true);
    expect(pageReadArgsOk("popularReleases", ["decade"])).toBe(false);
  });

  it("bounds a station search to a handful of tags and a name to a line", () => {
    const tags = (n: number) => Array.from({ length: n }, (_, i) => `tag${i}`);
    expect(pageReadArgsOk("radioByTags", [tags(MAX_RADIO_TAGS)])).toBe(true);
    expect(pageReadArgsOk("radioByTags", [tags(MAX_RADIO_TAGS + 1)])).toBe(false);
    expect(pageReadArgsOk("artistLogo", ["x".repeat(2_001)])).toBe(false);
  });

  it("is one table: its reads, the held ones, the listening record's, a refresh's place, stations and the index", () => {
    expect([...PAGE_READS].sort()).toEqual(
      [
        "albumArt",
        "albumArtHeld",
        "albumCredits",
        "albumDiscArt",
        "albumDrMap",
        "albumOfGroup",
        "albumPlaces",
        "albumRecord",
        "albumSingles",
        "albumVersions",
        "albumsOfPeople",
        "streamingPlaces",
        "artistAlbums",
        "artistBackdrop",
        "artistChoices",
        "artistInfluences",
        "artistLogo",
        "artistPictures",
        "artistWorkedWith",
        "artistAppearsOn",
        "audioLoudMany",
        "audioStatsMany",
        "creditArtist",
        "libraryArtistIs",
        "discogsPressing",
        "fetchAlbumInfo",
        "fetchArtistInfo",
        "fetchLyrics",
        "fetchTrackInfo",
        "getRecents",
        "keysSaved",
        "libraryArtByKeys",
        "listeningYear",
        "listeningYears",
        "libraryFind",
        "libraryGenres",
        "libraryShelf",
        "libraryTitleTracks",
        "libraryTracks",
        "libraryTrackPlace",
        "newReleases",
        "pictureCredit",
        "playStats",
        "popularReleases",
        "radioByTags",
        "radioSearch",
        "radioTop",
        "memberBands",
        "similarArtists",
        "artistTopSongs",
        "artistReleases",
        "songCovers",
        "soundsLike",
        "trackLineage",
      ].sort(),
    );
    expect([...PAGE_READS_HELD].sort()).toEqual(
      [
        "albumArtHeld",
        "albumCredits",
        "albumDrMap",
        "albumPlaces",
        "artistAppearsOn",
        "artistChoices",
        "artistPictures",
        "audioLoudMany",
        "audioStatsMany",
        "getRecents",
        "keysSaved",
        "libraryArtByKeys",
        "listeningYear",
        "listeningYears",
        "libraryFind",
        "libraryGenres",
        "libraryShelf",
        "libraryTitleTracks",
        "libraryTracks",
        "libraryTrackPlace",
        "playStats",
      ].sort(),
    );
    expect([...PAGE_READS_LISTENING].sort()).toEqual([
      "getRecents",
      "listeningYear",
      "listeningYears",
      // whose new releases they are says who is played; the popular ones' read says nothing
      "newReleases",
      "playStats",
    ]);
    expect([...PAGE_READS_STATIONS].sort()).toEqual(["radioByTags", "radioSearch", "radioTop"]);
    expect(
      PAGE_READS.filter((m) => pageReadRefresh(m) != null).map((m) => [m, pageReadRefresh(m)]),
    ).toEqual(
      expect.arrayContaining([
        ["fetchTrackInfo", 1],
        ["fetchAlbumInfo", 2],
        ["fetchArtistInfo", 1],
        ["fetchLyrics", 1],
      ]),
    );
    expect(PAGE_READS.filter((m) => pageReadRefresh(m) != null)).toHaveLength(4);
    expect(PAGE_READS.filter(isLibraryRead).sort()).toEqual([
      "libraryFind",
      "libraryShelf",
      "libraryTitleTracks",
      "libraryTrackPlace",
      "libraryTracks",
    ]);
    // the window's own whole library is never a page's to read
    expect(isPageRead("mediaIndexPools")).toBe(false);
    expect(isPageRead("albumRecord")).toBe(true);
    expect(isPageRead("savePreset")).toBe(false);
    expect(isPageRead("constructor")).toBe(false);
  });
});
