/**
 * The Tracks view's tempo facet: twenty-bpm bands, the measured tracks only, slowest first.
 */
import { describe, expect, it } from "vitest";
import type { MediaNode } from "@shared/model";
import { matchesFilter } from "@/lib/format";
import {
  drOptionsOf,
  filterFields,
  filterScopeCounts,
  albumRuns,
  orderArtistAlbums,
  orderArtists,
  tempoBandLabel,
  tempoBandOf,
  tempoOptionsOf,
  whichCopy,
  genreOptionsOf,
  trackGenresOf,
} from "./lensShared";

describe("the genre facet", () => {
  it("counts each item once a genre, its spellings one, named by the one most use, A to Z", () => {
    expect(
      genreOptionsOf([
        ["Pop", "art rock"],
        ["Pop"],
        ["Art Rock"],
        ["art rock"],
        ["pop"],
        ["Pop"],
        [],
        ["Hip-Hop", "hip hop"],
      ]),
    ).toEqual([
      { value: "artrock", label: "Art rock", count: 3 },
      { value: "hiphop", label: "Hip hop", count: 1 },
      { value: "pop", label: "Pop", count: 4 },
    ]);
  });

  it("gives an album's tracks its genres as MusicBrainz has them, and leaves the rest their own", () => {
    const node = (id: string, key?: string): MediaNode =>
      ({ id, serverUdn: "u", copy: key ? { key } : undefined }) as unknown as MediaNode;
    const known = node("a1", "k1");
    const tracks = { a1: [node("t1"), node("t2")], a2: [node("t3")] };
    const got = trackGenresOf(
      {
        albums: [known, node("a2", "k2")],
        tracksOf: (a) => tracks[a.id as "a1" | "a2"],
      },
      { k1: ["art rock"] },
    );
    expect([...got]).toEqual([
      ["u|t1", ["art rock"]],
      ["u|t2", ["art rock"]],
    ]);
  });
});

describe("the tempo facet", () => {
  it("puts a tempo in its twenty-bpm band, the ends open", () => {
    expect(tempoBandOf(62)).toBe("0");
    expect(tempoBandOf(79)).toBe("0");
    expect(tempoBandOf(80)).toBe("80");
    expect(tempoBandOf(119)).toBe("100");
    expect(tempoBandOf(165)).toBe("160");
    expect(tempoBandOf(180)).toBe("180");
    expect(tempoBandOf(212)).toBe("180");
    expect(tempoBandOf(null)).toBeNull();
    expect(tempoBandOf(0)).toBeNull();
  });

  it("names the bands as a reader asks for them", () => {
    expect(tempoBandLabel("0")).toBe("Under 80 bpm");
    expect(tempoBandLabel("160")).toBe("160–179 bpm");
    expect(tempoBandLabel("180")).toBe("180 bpm and up");
  });

  it("offers the bands the measured tracks fall in, slowest first, with their counts", () => {
    expect(tempoOptionsOf([120, 165, null, 170, 72, 121])).toEqual([
      { value: "0", label: "Under 80 bpm", count: 1 },
      { value: "120", label: "120–139 bpm", count: 2 },
      { value: "160", label: "160–179 bpm", count: 2 },
    ]);
    expect(tempoOptionsOf([null, null])).toEqual([]);
    // the DR facet beside it, for the order's contrast: most dynamic first
    expect(drOptionsOf([9, 12]).map((o) => o.value)).toEqual(["12", "9"]);
  });
});

describe("the Artists lens's orders", () => {
  const album = (title: string, extra: Partial<MediaNode> = {}): MediaNode =>
    ({
      id: title,
      title,
      parentId: null,
      isContainer: true,
      upnpClass: "object.container.album.musicAlbum",
      ...extra,
    }) as MediaNode;
  // in name order, as the index gives them
  const artists = [
    { name: "Alvvays", albums: [album("Antisocialites", { recentRank: 2 })], plays: 4 },
    {
      name: "The Cure",
      albums: [album("Songs of a Lost World", { addedAt: 200 }), album("Disintegration")],
      plays: 9,
    },
    { name: "Ellie Goulding", albums: [], plays: 0 },
    { name: "Wet Leg", albums: [album("Moisturizer", { addedAt: 300 })], plays: 4 },
    { name: "Wilco", albums: [album("Cousin", { recentRank: 1 })], plays: 0 },
  ];
  const names = (xs: typeof artists): string[] => xs.map((a) => a.name);
  const plays = (a: (typeof artists)[number]): number => a.plays;

  it("keeps the index's name order for Name", () => {
    expect(names(orderArtists(artists, "name", false, plays))).toEqual(names(artists));
  });

  it("puts the most played first, ties and the unplayed in name order", () => {
    expect(names(orderArtists(artists, "plays", false, plays))).toEqual([
      "The Cure",
      "Alvvays",
      "Wet Leg",
      "Ellie Goulding",
      "Wilco",
    ]);
  });

  it("ranks an artist by their newest album: dated newest first, then a server's list, then the rest by name", () => {
    expect(names(orderArtists(artists, "added", false, plays))).toEqual([
      "Wet Leg",
      "The Cure",
      "Wilco",
      "Alvvays",
      "Ellie Goulding",
    ]);
  });

  it("turns the whole list when reversed", () => {
    expect(names(orderArtists(artists, "plays", true, plays))).toEqual([
      "Wilco",
      "Ellie Goulding",
      "Wet Leg",
      "Alvvays",
      "The Cure",
    ]);
  });
});

describe("the Tracks filter's scope", () => {
  const tracks = [
    { title: "A Kind of Magic", artist: "Queen", album: "Greatest Hits", year: "1981" },
    { title: "All I See", artist: "The Magic Numbers", album: "Those the Brokes", year: "2006" },
    { title: "Polaris", artist: "Parannoul", album: "After the Magic", year: "2023" },
    { title: "Magic Magic", artist: "Magic Band", album: "Magic", year: null },
  ];
  it("counts each field's matches as the filter finds them, all fields first", () => {
    expect(filterScopeCounts(tracks, "magic")).toEqual({ all: 4, title: 2, artist: 2, album: 2 });
    // every word somewhere: two words in one field, or across fields only when all are searched
    expect(filterScopeCounts(tracks, "magic queen")).toEqual({
      all: 1,
      title: 0,
      artist: 0,
      album: 0,
    });
  });
  it("is the filter's own rule: each scope's count is what the filter shows in it", () => {
    for (const scope of [null, "title", "artist", "album"] as const) {
      const shown = tracks.filter((t) => matchesFilter("magic", filterFields(t, scope))).length;
      expect(shown).toBe(filterScopeCounts(tracks, "magic")[scope ?? "all"]);
    }
  });
  it("counts a name typed without its accents or punctuation, as the filter finds it", () => {
    const marked = [
      { title: "Déjà Vu", artist: "Beyoncé", album: "B'Day", year: "2006" },
      { title: "Ace of Spades", artist: "Motörhead", album: "Ace of Spades", year: "1980" },
      { title: "Me and Giuliani", artist: "!!!", album: "Louden Up Now", year: "2004" },
    ];
    const found: Array<[string, string, number]> = [
      ["beyonce", "artist", 1],
      ["motorhead", "artist", 1],
      ["deja", "title", 1],
      ["bday", "album", 1],
      ["!!!", "artist", 1],
      ["beyonce bday 2006", "all", 1],
    ];
    for (const [typed, scope, count] of found) {
      const field = scope === "all" ? null : (scope as "title" | "artist" | "album");
      expect(marked.filter((t) => matchesFilter(typed, filterFields(t, field)))).toHaveLength(
        count,
      );
      expect(filterScopeCounts(marked, typed)).toMatchObject({ [scope]: count, all: 1 });
    }
  });
});

describe("the artist page's album order", () => {
  const album = (title: string, year: string | null): MediaNode =>
    ({ id: title, title, year, isContainer: true }) as MediaNode;
  const albums = [
    album("Powerslave", "1984"),
    album("Killers", "1995"),
    album("Iron Maiden", "1980"),
    album("A Matter of Life and Death", null),
    album("Fear of the Dark", "1995"),
  ];
  const titles = (l: MediaNode[]): string[] => l.map((a) => a.title);
  it("is newest first by year, ties by title, the undated last", () => {
    expect(titles(orderArtistAlbums(albums, "year", false))).toEqual([
      "Fear of the Dark",
      "Killers",
      "Powerslave",
      "Iron Maiden",
      "A Matter of Life and Death",
    ]);
  });
  it("is A to Z by title, and reversed turns either", () => {
    expect(titles(orderArtistAlbums(albums, "title", false))).toEqual([
      "A Matter of Life and Death",
      "Fear of the Dark",
      "Iron Maiden",
      "Killers",
      "Powerslave",
    ]);
    expect(titles(orderArtistAlbums(albums, "year", true))[0]).toBe("A Matter of Life and Death");
    expect(titles(orderArtistAlbums(albums, "title", true))[0]).toBe("Powerslave");
  });
});

describe("which copy a chip names", () => {
  const copy = (id: string, titlePath?: string[], format: string | null = null): MediaNode =>
    ({ id, title: "Night Drive", titlePath, isContainer: true, format }) as unknown as MediaNode;
  const formatOf = (n: MediaNode): string | null =>
    (n as unknown as { format: string | null }).format;
  it("names the format no other copy has, unless the card's format line says it", () => {
    const a = copy("a", undefined, "FLAC · 24/96");
    const b = copy("b", undefined, "FLAC · 16/44.1");
    expect(whichCopy(a, [a, b], formatOf)).toBe("FLAC · 24/96");
    expect(whichCopy(a, [a, b], formatOf, { formatShown: true })).toBe("Copy 1");
    expect(whichCopy(b, [a, b], formatOf, { formatShown: true })).toBe("Copy 2");
  });
  it("names a folder no other copy has, but never one that only repeats the title", () => {
    const a = copy("a", ["Music", "Night Drive (Deluxe)"]);
    const b = copy("b", ["Music", "Night Drive"]);
    expect(whichCopy(a, [a, b], formatOf)).toBe("Night Drive (Deluxe)");
    expect(whichCopy(b, [a, b], formatOf)).toBe("Copy 2");
  });
  it("names the part of the path the copies don't share when their folders match", () => {
    const a = copy("a", ["Drive", "Music", "The Band - Night Drive"]);
    const b = copy("b", ["Drive", "Music", "Rock", "The Band", "The Band - Night Drive"]);
    expect(whichCopy(a, [a, b], formatOf)).toBe("Music");
    expect(whichCopy(b, [a, b], formatOf)).toBe("Rock › The Band");
  });
  it("numbers the copies nothing tells apart by their place among all, in the pools' order", () => {
    const a = copy("a", undefined, "FLAC · 24/96");
    const b = copy("b", undefined, "FLAC · 16/44.1");
    const c = copy("c", undefined, "FLAC · 16/44.1");
    expect(whichCopy(a, [a, b, c], formatOf)).toBe("FLAC · 24/96");
    expect(whichCopy(b, [a, b, c], formatOf)).toBe("Copy 2");
    expect(whichCopy(c, [a, b, c], formatOf)).toBe("Copy 3");
  });
});

describe("the artist page's albums in runs", () => {
  const album = (title: string): MediaNode =>
    ({ id: title, title, copy: { key: title, tracks: 1, secs: null } }) as MediaNode;
  const labels = (runs: ReturnType<typeof albumRuns>): Array<[string, string[]]> =>
    runs.map((r) => [r.label, r.albums.map((a) => a.title)]);
  const all = [album("New"), album("Live There"), album("Hits"), album("Demos"), album("Old")];
  it("are Albums, Live and Compilations, each in the order handed, a demo with the albums", () => {
    expect(
      labels(albumRuns(all, { "Live There": "live", Hits: "compilation", Demos: "demo" })),
    ).toEqual([
      ["Albums", ["New", "Demos", "Old"]],
      ["Live", ["Live There"]],
      ["Compilations", ["Hits"]],
    ]);
  });
  it("are the one list, Albums, with nothing known or one kind alone", () => {
    expect(labels(albumRuns(all, {}))).toEqual([["Albums", all.map((a) => a.title)]]);
    expect(labels(albumRuns([album("Hits")], { Hits: "compilation" }))).toEqual([
      ["Albums", ["Hits"]],
    ]);
  });
});
