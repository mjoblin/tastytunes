import { describe, expect, it } from "vitest";
import type { TrackOnCopy } from "@shared/model";
import { albumIdentity, copyId, sameAlbum, sameCopy } from "./albumIdentity";

// Which album it is: told by its copy or its release group, never by its title alone.
const copy = (
  artist: string,
  title: string,
  {
    tracks = 10,
    secs = 2400,
    year = null,
    rate = 44100,
  }: { tracks?: number; secs?: number | null; year?: string | null; rate?: number } = {},
): TrackOnCopy =>
  ({
    album: {
      id: "a",
      title,
      artist,
      year,
      copy: {
        key: `${artist}|${title}|${tracks}|${rate}|16`.toLowerCase(),
        tracks,
        secs,
      },
    },
    tracks: [],
    at: 0,
  }) as unknown as TrackOnCopy;
const of = (c: TrackOnCopy) => albumIdentity(null, c);
const named = (artist: string, album: string, group?: string) =>
  albumIdentity({ artist, album, group }, null);

const blue = copy("Weezer", "Weezer", { secs: 2477, year: "1994" });
const green = copy("Weezer", "Weezer", { secs: 1700, year: "2001" });

describe("albumIdentity", () => {
  it("keeps two albums of one name, track count and format apart", () => {
    expect(blue.album.copy?.key).toBe(green.album.copy?.key);
    expect(copyId(blue)).not.toBe(copyId(green));
    expect(of(blue)?.key).not.toBe(of(green)?.key);
    expect(sameAlbum(of(blue), of(green))).toBe(false);
    expect(sameCopy(blue, green)).toBe(false);
  });

  it("keeps two missing albums of one name apart, by their release groups", () => {
    const a = named("Weezer", "Weezer", "g-blue");
    const b = named("Weezer", "Weezer", "g-green");
    expect(a?.key).not.toBe(b?.key);
    expect(sameAlbum(a, b)).toBe(false);
    // nor does the library's own stand for a missing one
    expect(sameAlbum(of(blue), b)).toBe(false);
  });

  it("keeps another artist's album of the same title apart", () => {
    const queen = copy("Queen", "Greatest Hits", { tracks: 17, year: "1981" });
    const abba = copy("ABBA", "Greatest Hits", { tracks: 14, year: "1975" });
    expect(sameAlbum(of(queen), of(abba))).toBe(false);
    expect(sameAlbum(named("Queen", "Greatest Hits"), named("ABBA", "Greatest Hits"))).toBe(false);
  });

  it("lets another copy of the same album stand while its own is asked", () => {
    const hires = copy("Weezer", "Weezer", { secs: 2480, year: "1994", rate: 96000 });
    const deluxe = copy("Weezer", "Weezer", { tracks: 24, secs: 5400, year: "1994" });
    expect(sameAlbum(of(blue), of(hires))).toBe(true);
    expect(sameAlbum(of(blue), of(deluxe))).toBe(true);
    // with no years, the lengths say; with neither, nothing does
    const plain = (secs: number | null) => of(copy("Low", "Trust", { secs }));
    expect(sameAlbum(plain(2400), plain(2405))).toBe(true);
    expect(sameAlbum(plain(2400), plain(3400))).toBe(false);
    expect(sameAlbum(plain(null), plain(2400))).toBe(false);
  });

  it("lets the names stand while the library's copy is not found yet", () => {
    expect(sameAlbum(named("Weezer", "Weezer"), of(blue))).toBe(true);
    expect(sameAlbum(of(blue), named("Weezer", "Weezer"))).toBe(true);
    expect(albumIdentity({ artist: "Low", album: null }, null)).toBeNull();
    expect(sameAlbum(null, of(blue))).toBe(false);
  });

  it("knows one copy on two servers, their lengths a second apart", () => {
    expect(sameCopy(blue, copy("Weezer", "Weezer", { secs: 2478 }))).toBe(true);
    expect(sameCopy(blue, null)).toBe(false);
  });
});
