import { describe, expect, it } from "vitest";
import { genreKey, genreLabel, genresOfAlbum, genresShared, hasGenre } from "./genres";

describe("a genre", () => {
  it("is one however it is spelled", () => {
    expect(genreKey("Hip-Hop")).toBe(genreKey("Hip Hop"));
    expect(genreKey("hiphop")).toBe(genreKey("HIP HOP"));
    expect(genreKey("Électronique")).toBe("electronique");
    expect(genreKey("Rock")).not.toBe(genreKey("Rock & Roll"));
    expect(hasGenre(["Art Rock", "pop"], genreKey("art rock"))).toBe(true);
    expect(hasGenre(["Art Rock", "pop"], genreKey("rock"))).toBe(false);
  });

  it("reads as a label: MusicBrainz's small letters given a capital, a tag's own left alone", () => {
    expect(genreLabel("art rock")).toBe("Art rock");
    expect(genreLabel("contemporary r&b")).toBe("Contemporary R&B");
    expect(genreLabel("idm")).toBe("IDM");
    expect(genreLabel("uk garage")).toBe("UK garage");
    expect(genreLabel("trip hop")).toBe("Trip hop");
    expect(genreLabel("Alternative Rock")).toBe("Alternative Rock");
    expect(genreLabel(" AOR ")).toBe("AOR");
  });

  it("of an album is MusicBrainz's where they are known, else its files' own", () => {
    const copy = { key: "k1" } as never;
    expect(genresOfAlbum({ genre: ["Rock"], copy }, { k1: ["art rock", "pop rock"] })).toEqual([
      "art rock",
      "pop rock",
    ]);
    expect(genresOfAlbum({ genre: ["Rock"], copy }, { k2: ["jazz"] })).toEqual(["Rock"]);
    expect(genresOfAlbum({ genre: ["Rock"] }, { k1: ["jazz"] })).toEqual(["Rock"]);
    expect(genresOfAlbum({ genre: undefined }, {})).toEqual([]);
  });
});

// Which genres in Liner Notes are buttons: those another album of the library is of.
const album = (title: string, artist: string, key: string, genre?: string[]) => ({
  title,
  artist,
  genre,
  copy: { key } as never,
});
const shown = { title: "First Light", artist: "The Neon Collective" };
const genres = ["art rock", "dream pop", "shoegaze"];

describe("the genres that lead to other albums", () => {
  it("are those another album is of, by MusicBrainz or by its files where it has none", () => {
    const albums = [
      album("First Light", "The Neon Collective", "a"),
      album("Second", "Ivy Lane", "b", ["Rock"]),
      album("Third", "Ivy Lane", "c", ["Dream-Pop"]),
    ];
    const found = genresShared(genres, shown, albums, {
      a: ["art rock", "dream pop", "shoegaze"],
      b: ["art rock"],
    });
    expect([...found].sort()).toEqual(["artrock", "dreampop"]);
  });

  it("are none for another copy of the same album, whichever artist its files name", () => {
    const albums = [
      album("First Light", "The Neon Collective", "a"),
      album("first light", "The Neon Collective", "b"),
      { ...album("First Light", "Ivy Lane", "c"), albumArtist: "The Neon Collective" },
    ];
    const known = { a: genres, b: genres, c: genres };
    expect(genresShared(genres, shown, albums, known).size).toBe(0);
  });

  it("are any of the library's for an album it doesn't have", () => {
    const found = genresShared(
      genres,
      { title: "Elsewhere", artist: "Nobody" },
      [album("First Light", "The Neon Collective", "a")],
      { a: ["shoegaze"] },
    );
    expect([...found]).toEqual(["shoegaze"]);
  });
});
