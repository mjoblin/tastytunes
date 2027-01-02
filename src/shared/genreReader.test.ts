import { describe, expect, it } from "vitest";
import { genreReader } from "./genreReader";
import type { MediaNode } from "./model";

// The one reader every list, agent and export asks: two libraries with an album of one title, and two
// artists' albums of one title in one of them.
const album = (
  id: string,
  title: string,
  artist: string,
  udn = "s1",
  genre?: string[],
): MediaNode =>
  ({ id, title, artist, serverUdn: udn, genre, copy: { key: `k-${id}` } }) as unknown as MediaNode;
const track = (
  title: string,
  on: string,
  artist: string,
  udn = "s1",
  genre?: string[],
): MediaNode =>
  ({ id: title, title, album: on, artist, serverUdn: udn, genre }) as unknown as MediaNode;
const pools = [
  {
    udn: "s1",
    albums: [
      album("a", "Hits", "Ivy Lane", "s1", ["Rock"]),
      album("b", "Hits", "Lone Cassette"),
      album("c", "Dawn", "Ivy Lane"),
    ],
  },
  { udn: "s2", albums: [album("d", "Hits", "Ivy Lane", "s2")] },
];
const read = genreReader(pools, { "k-a": ["art rock"], "k-b": ["dub"], "k-d": ["folk"] });

describe("a library's genres, read by one rule", () => {
  it("are an album's from MusicBrainz and its own tags together", () => {
    expect(read.album(pools[0].albums[0])).toEqual(["art rock", "Rock"]);
    expect(read.album(pools[0].albums[2])).toEqual([]);
  });

  it("are the library's for an album from a listing, which carries no copy", () => {
    expect(read.album({ ...pools[0].albums[0], copy: undefined })).toEqual(["art rock", "Rock"]);
    expect(
      read.album({ ...pools[0].albums[0], id: "elsewhere", copy: undefined, genre: ["Pop"] }),
    ).toEqual(["Pop"]);
  });

  it("give a track its own album's, of that artist and in that library", () => {
    expect(read.track(track("One", "Hits", "Ivy Lane", "s1", ["Live"]))).toEqual([
      "art rock",
      "Live",
    ]);
    expect(read.track(track("Two", "HITS", "Lone Cassette"))).toEqual(["dub"]);
    expect(read.track(track("Three", "Hits", "Ivy Lane", "s2"))).toEqual(["folk"]);
    expect(read.track(track("Four", "Nowhere", "Ivy Lane", "s1", ["Pop"]))).toEqual(["Pop"]);
  });
});
