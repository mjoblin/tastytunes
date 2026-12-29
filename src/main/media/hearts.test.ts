import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Favorite, FavoriteMedia, MediaIndexPools, MediaNode } from "@shared/model";
import { nodeFavorite } from "@shared/model";

// A second screen's hearts: which copies in the library are lit, by the server and the id there, and
// which favorites no library has.
let favorites: Favorite[] = [];
let pools: MediaIndexPools[] = [];
let libraries: Array<{ udn: string; state: string; gone?: boolean }> = [];
vi.mock("../data/favorites", () => ({ getFavorites: () => favorites }));
vi.mock("./mediaIndex", () => ({ poolsKept: () => pools, status: () => libraries }));
const { carriedHeart, favoritesLost, libraryHearts, libraryNode, madeNow, playingAlbumKey } =
  await import("./hearts");

const track = (id: string, over: Partial<MediaNode> = {}): MediaNode =>
  ({
    id,
    title: "One",
    artist: "Band",
    album: "Record",
    isContainer: false,
    upnpClass: "object.item.audioItem.musicTrack",
    artUrl: null,
    durationSecs: 200,
    serverUdn: "s",
    ...over,
  }) as MediaNode;
const album = (id: string, over: Partial<MediaNode> = {}): MediaNode =>
  track(id, {
    title: "Record",
    isContainer: true,
    upnpClass: "object.container.album.musicAlbum",
    ...over,
  });
const pool = (udn: string, albums: MediaNode[], tracks: MediaNode[]): MediaIndexPools => ({
  udn,
  serverName: udn,
  artists: [],
  albums: albums.map((n) => ({ ...n, serverUdn: udn })),
  tracks: tracks.map((n) => ({ ...n, serverUdn: udn })),
});
const heart = (n: MediaNode, at = 1): Favorite => madeNow(nodeFavorite(n), at);
const station = { kind: "station", name: "Jazz FM", url: "http://a.test", addedAt: 1 } as Favorite;

beforeEach(() => {
  favorites = [];
  pools = [pool("s", [album("al")], [track("t1"), track("t2", { title: "Two" })])];
  libraries = [{ udn: "s", state: "ready" }];
});

describe("the library's hearts", () => {
  it("are the copies the favorites are of, a station none", () => {
    favorites = [heart(pools[0].albums[0]), heart(pools[0].tracks[1]), station];
    expect([...libraryHearts()].sort()).toEqual(["s|al", "s|t2"]);
  });

  it("are the same list until a favorite or the library changes", () => {
    favorites = [heart(pools[0].tracks[0])];
    const was = libraryHearts();
    expect(libraryHearts()).toBe(was);
    favorites = [];
    expect(libraryHearts()).toEqual([]);
    favorites = [heart(track("t1"))];
    expect(libraryHearts()).toEqual(["s|t1"]);
    pools = [pool("s", [], [track("moved")])];
    expect(libraryHearts()).toEqual(["s|moved"]);
  });

  it("each copy is asked for by itself", () => {
    favorites = [heart(pools[0].tracks[0])];
    const of = (n: MediaNode): FavoriteMedia | null => carriedHeart(nodeFavorite(n));
    expect(of(pools[0].tracks[0])?.title).toBe("One");
    expect(of(pools[0].tracks[1])).toBeNull();
    expect(of(pools[0].albums[0])).toBeNull();
  });
});

describe("an album or a track by its server and id", () => {
  it("is that server's, and that kind's", () => {
    pools = [pool("o", [album("al", { title: "Another" })], []), ...pools];
    expect(libraryNode("album", "s", "al")?.title).toBe("Record");
    expect(libraryNode("track", "s", "t2")?.title).toBe("Two");
    expect(libraryNode("track", "s", "al")).toBeNull();
    expect(libraryNode("album", "none", "al")).toBeNull();
  });
});

describe("the favorites in no library", () => {
  it("are said once the libraries are read, and follow a change in any of the three", () => {
    favorites = [heart(pools[0].tracks[0]), heart(track("gone", { title: "Elsewhere" }))];
    const was = favoritesLost();
    expect(was.size).toBe(1);
    expect(favoritesLost()).toBe(was);
    favorites = favorites.slice(0, 1);
    expect(favoritesLost().size).toBe(0);
    pools = [pool("s", [], [])];
    expect(favoritesLost().size).toBe(1);
  });
});

describe("a favorite made now", () => {
  it("is of its own copy, a station's having none", () => {
    const { addedAt: _a, ...unmade } = station;
    expect(madeNow(unmade as never, 9)).toEqual({ ...station, addedAt: 9 });
    expect(madeNow(nodeFavorite(track("t1")), 9)).toMatchObject({
      addedAt: 9,
      copy: expect.anything() as unknown,
    });
  });
});

describe("the album playing", () => {
  const playing = (title: string) =>
    ({ title, artist: "Band", album: "Record", durationSecs: 200, artUrl: null }) as never;
  it("is the library's copy by its key, none when the library hasn't it", () => {
    expect(playingAlbumKey(playing("One"))).toBe("s|al");
    pools = [pool("s", [album("moved")], [track("t1")])];
    expect(playingAlbumKey(playing("One"))).toBe("s|moved");
    pools = [];
    expect(playingAlbumKey(playing("One"))).toBeNull();
  });
});
