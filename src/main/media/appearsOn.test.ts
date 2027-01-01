import { describe, expect, it } from "vitest";
import { libraryArtist, type MediaIndexPools, type MediaNode } from "@shared/model";
import { appearsOn } from "./appearsOn";

const node = (over: Partial<MediaNode>): MediaNode => ({
  id: over.id ?? over.title ?? "x",
  parentId: null,
  title: "x",
  upnpClass: "object.container.album.musicAlbum",
  isContainer: true,
  artUrl: null,
  artist: null,
  album: null,
  year: null,
  trackNumber: null,
  durationSecs: null,
  serverUdn: "u",
  ...over,
});
const artist = (title: string): MediaNode => node({ id: `ar-${title}`, title });
const album = (title: string, by: string, year: string): MediaNode =>
  node({ id: `al-${title}-${by}`, title, artist: by, year });
const track = (title: string, by: string, on: string, owner: string): MediaNode =>
  node({ id: `t-${title}-${on}`, title, artist: by, album: on, albumArtist: owner });
const library = (p: Partial<MediaIndexPools>): MediaIndexPools[] => [
  { udn: "u", serverName: "s", albums: [], artists: [], tracks: [], ...p },
];

// a singer filed by track on his band's best of, a guest on another's, and a band with its own
const pools = library({
  artists: [artist("Milo Jaxon"), artist("Salt N' Ember"), artist("A Composer")],
  albums: [
    album("The Very Best of the Jaxons", "The Jaxons", "1999"),
    album("Other People's Songs", "Kestrel Bay", "1985"),
    album("First Fire", "Salt N' Ember", "1987"),
  ],
  tracks: [
    track("One", "Milo Jaxon", "The Very Best of the Jaxons", "The Jaxons"),
    track("Two", "Milo Jaxon", "The Very Best of the Jaxons", "The Jaxons"),
    track("Three", "Milo Jaxon", "Other People's Songs", "Kestrel Bay"),
    track("Four", "Salt N' Ember", "First Fire", "Salt N' Ember"),
    track("Five", "Salt N' Ember", "Other People's Songs", "Kestrel Bay"),
  ],
});

describe("appearsOn: the albums of others an artist is on", () => {
  it("has each once, oldest first, with whose it is and how many of its tracks are theirs", () => {
    expect(appearsOn("Milo Jaxon", pools).map((a) => [a.title, a.by, a.year, a.tracks])).toEqual([
      ["Other People's Songs", "Kestrel Bay", 1985, 1],
      ["The Very Best of the Jaxons", "The Jaxons", 1999, 2],
    ]);
  });

  it("leaves their own albums to the shelf, and opens the library's copy", () => {
    const [only, ...rest] = appearsOn("Salt N\u2019 Ember", pools);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({
      title: "Other People's Songs",
      copy: { serverUdn: "u", id: "al-Other People's Songs-Kestrel Bay" },
    });
    expect(appearsOn("Kestrel Bay", pools)).toEqual([]);
    expect(appearsOn("Nobody Here", pools)).toEqual([]);
  });
});

describe("libraryArtist: the library's artist of a name from outside", () => {
  it("is found as MusicBrainz spells them, by the library's own name", () => {
    expect(libraryArtist(pools, "Salt N\u2019 Ember")?.name).toBe("Salt N' Ember");
    expect(libraryArtist(pools, "milo jaxon")?.name).toBe("Milo Jaxon");
  });
  it("is no one the library only lists, with nothing of theirs to show", () => {
    expect(libraryArtist(pools, "A Composer")).toBeNull();
    expect(libraryArtist(pools, "Nobody Here")).toBeNull();
  });
  it("is the spelling with more albums where the library has two, each found as it is spelled", () => {
    const two = library({
      albums: [
        album("A", "Mi\u2010Sox", "1980"),
        album("B", "Mi-Sox", "1981"),
        album("C", "Mi-Sox", "1982"),
      ],
    });
    expect(libraryArtist(two, "MI\u2011SOX")?.name).toBe("Mi-Sox");
    expect(libraryArtist(two, "Mi\u2010Sox")?.name).toBe("Mi\u2010Sox");
  });
});
