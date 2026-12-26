/**
 * The albums' order and their tiles, one home for the window's Albums view and a second screen's
 * Library: a shelf's order within an artist, the newest years first, box sets folded to one tile.
 */
import { describe, expect, it } from "vitest";
import type { MediaNode } from "@shared/model";
import { albumTiles, setVolumes, sortAlbums, tilesBreak, type AlbumFacts } from "./albumOrder";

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

  it("keep a box set held in two libraries as two sets, each disc once", () => {
    const inLibrary = (serverUdn: string) =>
      [1, 2].map((d) =>
        album(`Anthology (Disc ${d})`, "The Band", undefined, {
          id: `${serverUdn}-${d}`,
          serverUdn,
        }),
      );
    const [nas, usb] = [inLibrary("nas"), inLibrary("usb")];
    // by title the two libraries' discs alternate, as the Albums view's order has them
    const shown = sortAlbums([...nas, ...usb], "title");
    expect(albumTiles(shown).map((t) => t.set?.volumes.map((v) => v.id))).toEqual([
      ["nas-1", "nas-2"],
      ["usb-1", "usb-2"],
    ]);
    // and an open disc's volumes are its own library's
    expect(setVolumes(usb[1], shown)).toEqual(usb);
    expect(setVolumes(usb[1], [...nas, usb[1]])).toBeNull();
    expect(setVolumes(album("Before", "Someone"), shown)).toBeNull();
  });

  it("leave a lone volume and two editions as they are", () => {
    const tiles = albumTiles([album("Live (Disc 1)", "A"), album("Live", "B"), album("Live", "B")]);
    expect(tiles.every((t) => t.set == null)).toBe(true);
    expect(tiles).toHaveLength(3);
  });
});

describe("where a sort's known part ends", () => {
  const one = album("One", "Blur");
  const two = album("Two", "Blur");
  const three = album("Three", "Blur");
  const facts: AlbumFacts = {
    dr: (n) => (n === two ? { dr: 12, lufs: -9 } : n === three ? { dr: 8, lufs: null } : null),
    play: (n) =>
      n === one
        ? { plays: 4, lastAt: 9, whole: 0 }
        : n === two
          ? { plays: 1, lastAt: 5, whole: 1 }
          : { plays: 0, lastAt: null, whole: 0 },
  };
  const broken = (sort: Parameters<typeof tilesBreak>[1], reversed = false) => {
    const tiles = albumTiles(sortAlbums([one, two, three], sort, reversed, facts));
    const rest = tilesBreak(tiles, sort, reversed, facts);
    return rest && [tiles.slice(rest.at).map((t) => t.node.title), rest.words];
  };

  it("heads the albums not analyzed, not played, or never heard whole", () => {
    expect(broken("dr")).toEqual([["One"], "Not analyzed, by title"]);
    expect(broken("loudness")).toEqual([["One", "Three"], "Not analyzed, by title"]);
    expect(broken("plays")).toEqual([["Three"], "Not played, by title"]);
    expect(broken("lastPlayed")).toEqual([["Three"], "Not played, by title"]);
    expect(broken("wholeListens")).toEqual([
      ["One", "Three"],
      "Not heard all the way through, most played first",
    ]);
  });

  it("heads nothing in a sort every album has its place in, nor in a reversed order", () => {
    expect(broken("title")).toBeNull();
    expect(broken("year")).toBeNull();
    expect(broken("dr", true)).toBeNull();
  });

  it("knows a box set by any of its volumes", () => {
    const vols = [album("Box (Disc 1)", "Can"), album("Box (Disc 2)", "Can")];
    const boxed: AlbumFacts = { dr: (n) => (n === vols[1] ? { dr: 10 } : null) };
    const tiles = albumTiles(sortAlbums([...vols, one], "dr", false, boxed));
    expect(tiles.map((t) => t.node.title)).toEqual(["Box (Disc 1)", "One"]);
    expect(tilesBreak(tiles, "dr", false, boxed)?.at).toBe(1);
  });
});
