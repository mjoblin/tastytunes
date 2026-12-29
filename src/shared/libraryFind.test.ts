import { describe, expect, it } from "vitest";
import type { ArtistGroup, MediaNode } from "./model";
import { findInLibrary, searchedOf } from "./libraryFind";

const album = (title: string, artist: string, artUrl: string | null = null): MediaNode =>
  ({ id: `${artist}|${title}`, title, artist, artUrl, isContainer: true }) as MediaNode;
const artist = (name: string, own: string | null = null): ArtistGroup => ({
  key: name.toLowerCase(),
  name,
  own,
  cover: "http://x/cover.jpg",
  albums: [album("One", name)],
  tracks: [],
});
const track = (
  title: string,
  artist: string | null,
  album: string,
  artUrl: string | null = null,
): MediaNode => ({ id: `${album}|${title}|${artUrl}`, title, artist, album, artUrl }) as MediaNode;

const index = {
  artists: [
    artist("Paradise Lost"),
    artist("Lost Horizons"),
    artist("The Cure"),
    artist("Carpenter Brut"),
  ],
  albums: [
    album("Draconian Times", "Paradise Lost"),
    album("Lost Paradise", "Paradise Lost"),
    album("Disintegration", "The Cure"),
    album("Disintegration", "The Cure", "http://x/d.jpg"),
  ],
  tracks: [
    track("Alone", "The Cure", "Songs of a Lost World"),
    track("Alone", "Heart", "Bad Animals"),
    track("Never Alone", "Dropkick Murphys", "Do or Die"),
    track("The Last Time", "Paradise Lost", "Draconian Times"),
    track("Lost", "The Cure", "The Cure"),
    // a second copy of one album's track, the first without a picture
    track("Lost", "The Cure", "The Cure", "http://x/c.jpg"),
    track("Alone in the Dark", null, "Field Recordings"),
  ],
};

describe("finding in the library", () => {
  it("puts a name that starts with what is typed first, then a word that does", () => {
    expect(findInLibrary(index, "lost").artists.map((a) => a.name)).toEqual([
      "Lost Horizons",
      "Paradise Lost",
    ]);
  });

  it("finds albums by their title or their artist, each album once, the copy with a picture kept", () => {
    const { albums } = findInLibrary(index, "disin");
    expect(albums).toHaveLength(1);
    expect(albums[0].artUrl).toBe("http://x/d.jpg");
    expect(findInLibrary(index, "paradise").albums.map((a) => a.title)).toEqual([
      "Lost Paradise",
      "Draconian Times",
    ]);
  });

  it("says of an artist their own picture, else a cover, and how much of theirs there is", () => {
    const artists = [artist("The Cure", "http://x/photo.jpg"), artist("Curve")];
    expect(findInLibrary({ ...index, artists }, "cur").artists).toEqual([
      { key: "curve", name: "Curve", artUrl: "http://x/cover.jpg", albums: 1, tracks: 0 },
      { key: "the cure", name: "The Cure", artUrl: "http://x/photo.jpg", albums: 1, tracks: 0 },
    ]);
  });

  it("counts an album two libraries hold once, as the albums under the artist list it", () => {
    const copies = [
      album("Wish", "The Cure"),
      album("Wish", "The Cure"),
      album("Faith", "The Cure"),
    ];
    const songs = [track("Lost", "The Cure", "Wish"), track("Lost", "The Cure", "Wish")];
    const artists = [{ ...artist("The Cure"), albums: copies, tracks: songs }];
    const found = findInLibrary({ artists, albums: copies, tracks: songs }, "cure");
    expect(found.albums).toHaveLength(2);
    expect(found.artists[0]).toMatchObject({ albums: 2, tracks: 1 });
  });

  it("searches the libraries laid out once, an artist with nothing of theirs left out", () => {
    const pools = [
      {
        udn: "u",
        serverName: "Shelf",
        albums: [album("Wish", "The Cure")],
        artists: [{ ...album("Nobody", ""), artist: null }],
        tracks: [track("Alone", "Heart", "Private Audition")],
      },
    ];
    const laid = searchedOf(pools);
    expect(laid.artists.map((a) => a.name).sort()).toEqual(["Heart", "The Cure"]);
    expect(searchedOf(pools)).toBe(laid);
  });

  it("finds nothing for nothing typed, and keeps to the most asked", () => {
    expect(findInLibrary(index, "  ")).toEqual({ artists: [], albums: [], tracks: [] });
    expect(findInLibrary(index, "a", 2).artists).toHaveLength(2);
    expect(findInLibrary(index, "a", 2).tracks).toHaveLength(2);
  });

  const named = (typed: string): string[] =>
    findInLibrary(index, typed).tracks.map((t) => `${t.title} (${t.artist})`);

  it("finds a track by its title, the closest first, one with no artist left out", () => {
    expect(named("alone")).toEqual([
      "Alone (Heart)",
      "Alone (The Cure)",
      "Never Alone (Dropkick Murphys)",
    ]);
  });

  it("finds a track by its title and its artist together, never by its artist alone", () => {
    expect(named("alone cure")).toEqual(["Alone (The Cure)"]);
    expect(named("the cure")).toEqual([]);
    // the artist's name in the title is the title's match
    expect(named("lost")).toEqual(["Lost (The Cure)"]);
  });

  it("names a track once for the album it is on, the copy with a picture kept", () => {
    const { tracks } = findInLibrary(index, "lost cure");
    expect(tracks.map((t) => t.artUrl)).toEqual(["http://x/c.jpg"]);
  });
});

describe("how close a name is", () => {
  it("is the same with its accents typed or not", () => {
    const artists = [artist("The Björk Tribute"), artist("Björk"), artist("Notbjork")];
    for (const q of ["bjork", "björk"])
      expect(
        findInLibrary({ ...index, artists }, q).artists.map((a) => a.name),
        q,
      ).toEqual(["Björk", "The Björk Tribute", "Notbjork"]);
  });
});
