/**
 * The lenses' index over a pools snapshot: albums' tracks grouped by server and title in
 * disc order, every performer an artist, compilations by their performers, and one index
 * per snapshot. The names are placeholders chosen to show a shape.
 */
import { describe, expect, it } from "vitest";
import type { MediaIndexPools, MediaNode } from "@shared/model";
import { lensIndexOf } from "./useLensIndex";
import { LOSSLESS_TAG } from "./lensShared";

const node = (over: Partial<MediaNode>): MediaNode => ({
  id: over.id ?? over.title ?? "x",
  parentId: null,
  title: "x",
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: null,
  album: null,
  year: null,
  trackNumber: null,
  durationSecs: null,
  serverUdn: "s1",
  ...over,
});
const album = (title: string, artist: string): MediaNode =>
  node({
    id: `alb-${title}`,
    title,
    artist,
    isContainer: true,
    upnpClass: "object.container.album.musicAlbum",
  });

const pools: MediaIndexPools[] = [
  {
    udn: "s1",
    serverName: "One",
    albums: [album("Night Drive", "The Band"), album("Mixtape", "Various Artists")],
    artists: [],
    tracks: [
      node({ id: "t2", title: "Second", album: "Night Drive", artist: "The Band", trackNumber: 2 }),
      node({
        id: "t1",
        title: "First",
        album: "Night Drive",
        artist: "The Band; Guest Singer",
        artists: ["The Band", "Guest Singer"],
        trackNumber: 1,
      }),
      node({ id: "m1", title: "A", album: "Mixtape", artist: "Someone" }),
      node({ id: "m2", title: "B", album: "Mixtape", artist: "Someone Else" }),
    ],
  },
];

describe("lensIndexOf", () => {
  it("gives an album its own tracks, in disc and position order", () => {
    const ix = lensIndexOf(pools);
    expect(ix.tracksOf(pools[0].albums[0]).map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(ix.albumKey(pools[0].albums[0])).toBe("s1|night drive");
    // a compilation's tracks credit their own performers, and it is alone under its title
    expect(ix.tracksOf(pools[0].albums[1]).map((t) => t.id)).toEqual(["m1", "m2"]);
  });

  it("keeps each copy's formats and each artist's album apart when two share a title", () => {
    const fmt = (codec: string) => ({ codec }) as MediaNode["format"];
    const shared: MediaIndexPools[] = [
      {
        udn: "s1",
        serverName: "One",
        albums: [
          { ...album("Hits", "Lead"), id: "h-flac", artUrl: "http://s/flac.jpg" },
          { ...album("Hits", "Lead"), id: "h-mp3", artUrl: "http://s/mp3.jpg" },
          { ...album("Hits", "Other"), id: "h-other" },
        ],
        artists: [],
        tracks: [
          node({
            id: "f1",
            album: "Hits",
            artist: "Lead",
            artUrl: "http://s/flac.jpg",
            format: fmt("FLAC"),
          }),
          node({
            id: "p1",
            album: "Hits",
            artist: "Lead",
            artUrl: "http://s/mp3.jpg",
            format: fmt("MP3"),
          }),
          node({ id: "o1", album: "Hits", artist: "Other", format: fmt("AAC") }),
        ],
      },
    ];
    const ix = lensIndexOf(shared);
    expect([...(ix.albumCodecs.get("s1|h-flac") ?? [])]).toEqual(["FLAC", LOSSLESS_TAG]);
    expect([...(ix.albumCodecs.get("s1|h-mp3") ?? [])]).toEqual(["MP3"]);
    expect([...(ix.albumCodecs.get("s1|h-other") ?? [])]).toEqual(["AAC"]);
    expect(ix.compilationKeys.size).toBe(0);
    // which copy: a listing's own object for an album says the same as the index's, one the index
    // can't place says nothing, and each copy's tracks say their album's
    const flac = shared[0].albums[0];
    expect(ix.copyBadge(flac)).toBe("FLAC");
    expect(ix.copyBadge({ ...flac })).toBe("FLAC");
    expect(ix.copyBadge({ ...flac, id: "h-unknown" })).toBeUndefined();
    expect(ix.copyBadge(shared[0].albums[2])).toBeUndefined();
    expect(ix.trackCopyBadge(shared[0].tracks[0])).toBe("FLAC");
    expect(ix.trackCopyBadge(shared[0].tracks[1])).toBe("MP3");
    expect(ix.trackCopyBadge(shared[0].tracks[2])).toBeUndefined();
  });

  it("names an album's library only where the list doesn't already say it", () => {
    const two: MediaIndexPools[] = ["s1", "s2"].map((udn, i) => ({
      udn,
      serverName: i === 0 ? "One" : "Two",
      albums: [{ ...album("Shared", "Band"), serverUdn: udn, serverName: i === 0 ? "One" : "Two" }],
      artists: [],
      tracks: [node({ id: `t-${udn}`, album: "Shared", artist: "Band", serverUdn: udn })],
    }));
    const ix = lensIndexOf(two);
    const [a, b] = [two[0].albums[0], two[1].albums[0]];
    expect([ix.copyBadge(a), ix.copyBadge(b)]).toEqual(["One", "Two"]);
    expect(ix.copyBadge(a, { libraryShown: true })).toBeUndefined();
    expect(ix.trackCopyBadge(two[1].tracks[0])).toBe("Two");
    expect(ix.trackCopyBadge(two[1].tracks[0], { libraryShown: true })).toBeUndefined();
  });

  it("names an artist's library only where another has them too", () => {
    const artist = (title: string, udn: string, serverName: string) => ({
      ...node({ id: `ar-${title}-${udn}`, title, upnpClass: "object.container.person" }),
      serverUdn: udn,
      serverName,
    });
    const [a, b] = [artist("The Cure", "s1", "One"), artist("the cure", "s2", "Two")];
    const alone = artist("Can", "s2", "Two");
    const both: MediaIndexPools[] = [
      { udn: "s1", serverName: "One", albums: [], artists: [a], tracks: [] },
      { udn: "s2", serverName: "Two", albums: [], artists: [b, alone], tracks: [] },
    ];
    const ix = lensIndexOf(both);
    expect([a, b, alone].map((x) => ix.artistBadge(x))).toEqual(["One", "Two", undefined]);
  });

  it("makes every performer an artist, never the packed string", () => {
    const names = lensIndexOf(pools).artists.map((a) => a.name);
    expect(names).toContain("Guest Singer");
    expect(names).not.toContain("The Band; Guest Singer");
    expect(lensIndexOf(pools).artists.find((a) => a.name === "The Band")?.albums).toHaveLength(1);
  });

  it("reads an artist's own picture as main does: a server picture that is a cover is not theirs", () => {
    const covered: MediaIndexPools[] = [
      {
        udn: "s1",
        serverName: "One",
        albums: [{ ...album("Covered", "Plain"), artUrl: "http://s/covered.jpg" }],
        artists: [
          {
            ...node({ id: "ar-plain", title: "Plain", isContainer: true }),
            artUrl: "http://s/covered.jpg",
          },
          {
            ...node({ id: "ar-real", title: "Real", isContainer: true }),
            artUrl: "http://s/userart.jpg",
          },
        ],
        tracks: [node({ id: "r1", album: "Loose", artist: "Real" })],
      },
    ];
    const ix = lensIndexOf(covered);
    const of = (name: string) => ix.artists.find((a) => a.name === name);
    expect(of("Plain")).toMatchObject({ ownArt: null, artUrl: "http://s/covered.jpg" });
    expect(of("Real")).toMatchObject({
      ownArt: "http://s/userart.jpg",
      artUrl: "http://s/userart.jpg",
    });
  });

  it("lists a second screen's albums and artists without their tracks, a copy saying its own format", () => {
    const twin = (id: string, format: string | null): MediaNode => ({
      ...album("Wish", "The Cure"),
      id,
      artUrl: `http://s/${id}.jpg`,
      copy: { key: id, tracks: 12, secs: 3600, format },
    });
    const ix = lensIndexOf([
      {
        udn: "s1",
        serverName: "One",
        albums: [twin("a", "16-bit FLAC"), twin("b", "24-bit FLAC"), album("Ege", "Can")],
        artists: [],
      },
    ]);
    expect(ix.artists.map((a) => a.name)).toEqual(["Can", "The Cure"]);
    expect(ix.albums.map((a) => ix.copyBadge(a))).toEqual([
      "16-bit FLAC",
      "24-bit FLAC",
      undefined,
    ]);
  });

  it("knows the compilations, and answers one index per snapshot", () => {
    const ix = lensIndexOf(pools);
    expect([...ix.compilationKeys]).toEqual(["s1|alb-Mixtape"]);
    expect(lensIndexOf(pools)).toBe(ix);
    expect(lensIndexOf([...pools])).not.toBe(ix);
  });
});
