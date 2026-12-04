import { describe, expect, it } from "vitest";
import { MAX_RADIO_TAGS, pageReadArgsOk } from "./pageReadArgs";

const album = { album: { serverUdn: "uuid:nas-1", id: "a" } };
const playing = { playing: { artist: "Band", title: "Song", album: null, duration: 200 } };

describe("a page read's arguments", () => {
  it("takes what each read's handler takes, a ref of either kind", () => {
    expect(pageReadArgsOk("albumRecord", [album])).toBe(true);
    expect(pageReadArgsOk("albumRecord", [playing])).toBe(true);
    expect(pageReadArgsOk("fetchArtistInfo", ["Band"])).toBe(true);
    expect(pageReadArgsOk("fetchAlbumInfo", ["Band", "Record", false, album])).toBe(true);
    expect(pageReadArgsOk("mediaIndexPools", [])).toBe(true);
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
    expect(pageReadArgsOk("mediaIndexPools", ["more"])).toBe(false);
    expect(pageReadArgsOk("listeningYear", ["2026"])).toBe(false);
  });

  it("bounds a station search to a handful of tags and a name to a line", () => {
    const tags = (n: number) => Array.from({ length: n }, (_, i) => `tag${i}`);
    expect(pageReadArgsOk("radioByTags", [tags(MAX_RADIO_TAGS)])).toBe(true);
    expect(pageReadArgsOk("radioByTags", [tags(MAX_RADIO_TAGS + 1)])).toBe(false);
    expect(pageReadArgsOk("artistLogo", ["x".repeat(2_001)])).toBe(false);
  });
});
