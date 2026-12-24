import { describe, expect, it } from "vitest";
import type { MediaNode } from "@shared/model";
import { findInLibrary } from "./libraryFind";
import type { LensArtist } from "./useLensIndex";

const artist = (name: string): LensArtist => ({
  key: name.toLowerCase(),
  name,
  artUrl: null,
  albums: [],
  tracks: [],
});
const album = (title: string, artist: string, artUrl: string | null = null): MediaNode =>
  ({ id: `${artist}|${title}`, title, artist, artUrl, isContainer: true }) as MediaNode;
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
