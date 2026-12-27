import { describe, expect, it } from "vitest";
import { scaleLibrary } from "@shared/scaleFixture";
import {
  albumOnCopy,
  albumsWithOwnTracks,
  type MediaIndexPools,
  type MediaNode,
  playingCopyOf,
} from "@shared/model";
import { findInLibrary, searchedOf } from "@shared/libraryFind";
import { TRACK_ORDERS, trackComparator } from "@shared/trackOrder";
import { pageLibrary } from "./pageLibrary";

/** The scale library with what the index says of each album's copy. */
const pools: MediaIndexPools[] = scaleLibrary(4000).map((p) => ({
  ...p,
  albums: albumsWithOwnTracks(p).map(({ album, own }) => ({
    ...album,
    copy: { key: `${album.id}-copy`, tracks: own.length, secs: 1 },
  })),
}));
const read = pageLibrary(() => pools);

describe("the library as a second screen asks for it", () => {
  it("hands over the albums and the artists without a track, once while they are the same", () => {
    const shelf = read.libraryShelf();
    expect(shelf[0]).not.toHaveProperty("tracks");
    expect(shelf[0].albums).toHaveLength(400);
    expect(read.libraryShelf()).toBe(shelf);
    expect(pageLibrary(() => [...pools]).libraryShelf()).not.toBe(shelf);
  });

  it("says a copy's format where another copy of the album is in the library, and nowhere else", () => {
    const [{ albums }] = read.libraryShelf();
    const of = (title: string) =>
      albums.filter((a) => a.title === title).map((a) => a.copy?.format);
    expect(of("Scale Album 99")).toEqual([
      expect.stringContaining("16"),
      expect.stringContaining("24"),
    ]);
    expect(of("Scale Album 98")).toEqual([undefined]);
  });

  it("keeps an artist's picture only when it is their own, not a cover off their albums", () => {
    // the fixture's servers give each artist a cover of theirs
    expect(read.libraryShelf()[0].artists.every((a) => a.artUrl == null)).toBe(true);
    const photo = "http://scale.local/photo.jpg";
    const own = [{ ...pools[0], artists: [{ ...pools[0].artists[0], artUrl: photo }] }];
    expect(pageLibrary(() => own).libraryShelf()[0].artists[0].artUrl).toBe(photo);
  });

  it("finds a copy from its title's tracks as the whole library does", () => {
    // the shelf with only the tracks asked for, as the page holds it (renderer lib/pageLibrary)
    const held = (titles: string[]): MediaIndexPools[] => {
      const got = read.libraryTitleTracks(titles);
      return read.libraryShelf().map((p) => ({
        ...p,
        tracks: got.find((g) => g.udn === p.udn)?.tracks ?? [],
      }));
    };
    const ids = (c: { album: MediaNode; tracks: MediaNode[]; at: number } | null) =>
      c && [c.album.id, c.at, c.tracks.map((t) => t.id)];
    for (const album of pools[0].albums.slice(90, 110)) {
      const some = held([album.title]);
      expect(ids(albumOnCopy(album, some))).toEqual(ids(albumOnCopy(album, pools)));
      const t = pools[0].tracks.find((x) => x.parentId === album.id)!;
      const query = {
        artist: t.artist!,
        title: t.title,
        album: t.album,
        duration: t.durationSecs,
        facts: { art: t.artUrl, rate: t.format?.rate ?? null, bits: t.format?.bits ?? null },
      };
      expect(ids(playingCopyOf(query, some))).toEqual(ids(playingCopyOf(query, pools)));
    }
  });

  it("gives a stretch of the tracks in each order, and where each letter starts", () => {
    for (const order of TRACK_ORDERS) {
      const want = [...pools[0].tracks].sort(trackComparator(order, pools));
      const page = read.libraryTracks({ find: "", order, from: 100, count: 50 });
      expect(page.tracks).toEqual(want.slice(100, 150));
      expect([page.all, page.total]).toEqual([4000, 4000]);
      expect(page.letters).toEqual(order === "year" ? null : [["S", 0]]);
    }
  });

  it("says where a track is in each order, and nothing of one it doesn't have", () => {
    for (const order of TRACK_ORDERS) {
      const [track] = read.libraryTracks({ find: "", order, from: 321, count: 1 }).tracks;
      const id = { serverUdn: track.serverUdn!, id: track.id };
      expect(read.libraryTrackPlace(order, id)).toBe(321);
      expect(read.libraryTrackPlace(order, { ...id, serverUdn: "another" })).toBeNull();
    }
  });

  it("gives an album of two discs disc by disc, as the window lists it", () => {
    const [album] = pools[0].albums;
    const discs = pools[0].tracks
      .filter((t) => t.parentId === album.id)
      .map((t, i) => ({ ...t, discNumber: (i % 2) + 1, trackNumber: (i >> 1) + 1 }));
    const two = [{ ...pools[0], albums: [album], tracks: discs }];
    const { tracks } = pageLibrary(() => two).libraryTracks({
      find: "",
      order: "album",
      from: 0,
      count: 50,
    });
    expect(tracks.map((t) => t.discNumber)).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 2, 2]);
    expect(tracks).toEqual([...discs].sort(trackComparator("album", two)));
  });

  it("narrows them by every word typed, over the title, the artist, the album and the year", () => {
    const ask = { order: "album", from: 0, count: 500 } as const;
    const one = read.libraryTracks({ ...ask, find: "scale 12.3" });
    expect(one.tracks.map((t) => t.title)).toContain("Scale 12.3");
    expect(one.all).toBe(4000);
    expect(one.total).toBe(one.tracks.length);
    expect(read.libraryTracks({ ...ask, find: "nowhere" })).toMatchObject({ total: 0, tracks: [] });
    // past the end there is nothing, and no more than an answer holds
    expect(read.libraryTracks({ ...ask, find: "", from: 5000 }).tracks).toEqual([]);
    expect(read.libraryTracks({ ...ask, find: "", count: 9999 }).tracks).toHaveLength(500);
  });

  it("finds what the window finds", () => {
    expect(read.libraryFind("album 12")).toEqual(findInLibrary(searchedOf(pools), "album 12"));
    expect(read.libraryFind("scale", 7).tracks).toHaveLength(7);
  });
});
