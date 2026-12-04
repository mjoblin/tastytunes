/**
 * The albums' order and their tiles, one home for the window's Albums view and a second screen's
 * Library: a shelf's order within an artist, the newest years first, box sets folded to one tile.
 */
import { describe, expect, it } from "vitest";
import type { MediaNode } from "@shared/model";
import { albumTiles, letterOf, sortAlbums } from "./albumOrder";

const album = (title: string, artist: string, year?: string, extra: Partial<MediaNode> = {}) =>
  ({ id: `${artist}|${title}`, title, artist, year, isContainer: true, ...extra }) as MediaNode;

describe("the albums' order", () => {
  const shelf = [
    album("Disintegration", "The Cure", "1989"),
    album("Pornography", "The Cure", "1982"),
    album("Blue Lines", "Massive Attack", "1991"),
    album("Ascension", "Paradise Lost"),
    album("Draconian Times", "Paradise Lost", "1995"),
  ];

  it("by artist files a name without its The, each artist's albums earliest first, the undated after", () => {
    expect(sortAlbums(shelf, "artist").map((a) => a.title)).toEqual([
      "Pornography",
      "Disintegration",
      "Blue Lines",
      "Draconian Times",
      "Ascension",
    ]);
  });

  it("by year puts the newest first, then by title", () => {
    expect(sortAlbums(shelf, "year").map((a) => a.title)).toEqual([
      "Draconian Times",
      "Blue Lines",
      "Disintegration",
      "Pornography",
      "Ascension",
    ]);
  });

  it("by title, and reversed when asked", () => {
    expect(sortAlbums(shelf, "title", true).map((a) => a.title)[0]).toBe("Pornography");
  });

  it("a sort whose facts are missing leaves the albums by title", () => {
    expect(sortAlbums(shelf, "plays").map((a) => a.title)).toEqual(
      sortAlbums(shelf, "title").map((a) => a.title),
    );
  });
});

describe("the tiles", () => {
  it("fold a box set's volumes into one tile at the first, in volume order", () => {
    const tiles = albumTiles([
      album("Anthology (Disc 2)", "The Band"),
      album("Before", "Someone"),
      album("Anthology (Disc 1)", "The Band"),
    ]);
    expect(tiles.map((t) => t.node.title)).toEqual(["Anthology (Disc 1)", "Before"]);
    expect(tiles[0].set?.volumes.map((v) => v.title)).toEqual([
      "Anthology (Disc 1)",
      "Anthology (Disc 2)",
    ]);
  });

  it("leave a lone volume and two editions as they are", () => {
    const tiles = albumTiles([album("Live (Disc 1)", "A"), album("Live", "B"), album("Live", "B")]);
    expect(tiles.every((t) => t.set == null)).toBe(true);
    expect(tiles).toHaveLength(3);
  });
});

describe("a name's letter", () => {
  it("files The Cure under C, and anything not a letter under #", () => {
    expect(letterOf("The Cure")).toBe("C");
    expect(letterOf("ABBA")).toBe("A");
    expect(letterOf("2 Many DJs")).toBe("#");
  });
});
