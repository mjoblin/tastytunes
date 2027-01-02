import { describe, expect, it } from "vitest";
import {
  genreKey,
  genreLabel,
  genresOfAlbum,
  genresOfTrack,
  genresShared,
  genresTogether,
  hasGenre,
} from "./genres";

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

  it("is never hidden by where another came from: MusicBrainz's, then the tags it doesn't have", () => {
    expect(genresTogether(["art rock", "pop rock"], ["Rock", "My Sundays"])).toEqual([
      "art rock",
      "pop rock",
      "Rock",
      "My Sundays",
    ]);
    expect(genresTogether([], ["Rock"])).toEqual(["Rock"]);
    expect(genresTogether(["art rock"])).toEqual(["art rock"]);
  });

  it("in both is one, in the tag's spelling", () => {
    expect(genresTogether(["hip hop", "jazz"], ["Hip-Hop", "HipHop"])).toEqual(["Hip-Hop", "jazz"]);
  });

  it("is never Unknown, nor a blank", () => {
    expect(genresTogether(["unknown"], ["Unknown", " ", "UNKNOWN"])).toEqual([]);
    expect(genresTogether([], ["(Unknown Genre)", "[no genre]", "None"])).toEqual([]);
    expect(genresTogether([], ["Unknown Pleasures"])).toEqual(["Unknown Pleasures"]);
  });

  it("of an album is its copy's on MusicBrainz and its own tags", () => {
    const copy = { key: "k1" } as never;
    const known = { k1: ["art rock"] };
    expect(genresOfAlbum({ genre: ["Rock"], copy }, known)).toEqual(["art rock", "Rock"]);
    expect(genresOfAlbum({ genre: ["Rock"], copy }, { k2: ["jazz"] })).toEqual(["Rock"]);
    expect(genresOfAlbum({ genre: ["Rock"] }, known)).toEqual(["Rock"]);
    expect(genresOfAlbum({ genre: undefined }, {})).toEqual([]);
  });

  it("of a track is its album's on MusicBrainz and its own tags, not the album's", () => {
    const album = { copy: { key: "k1" }, genre: ["Soul", "Funk"] } as never;
    expect(genresOfTrack({ genre: ["Funk"] }, album, { k1: ["disco"] })).toEqual(["disco", "Funk"]);
    expect(genresOfTrack({ genre: ["Funk"] }, null, { k1: ["disco"] })).toEqual(["Funk"]);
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
  it("are those another album is of, by MusicBrainz or by its files", () => {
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
