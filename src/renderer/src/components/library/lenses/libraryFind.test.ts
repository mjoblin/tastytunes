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
    expect(findInLibrary(index, "  ")).toEqual({ artists: [], albums: [] });
    expect(findInLibrary(index, "a", 2).artists).toHaveLength(2);
  });
});
