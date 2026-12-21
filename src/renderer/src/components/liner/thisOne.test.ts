import { describe, expect, it, vi } from "vitest";
import type { AlbumInfo, ArtistAlbum } from "@shared/model";

vi.mock("@/store", () => ({ useStore: () => null }));
vi.mock("@/api", () => ({ tt: {} }));
const { thisOne } = await import("./AlbumRun");

// Which of an artist's albums the screen is about, where several share its title.
const album = (id: string, title: string, year: number, copy: string | null = null): ArtistAlbum =>
  ({
    id,
    title,
    year,
    copy: copy ? { serverUdn: "nas", id: copy } : null,
  }) as unknown as ArtistAlbum;
const weezers = [
  album("g-blue", "Weezer", 1994, "blue"),
  album("g-pinkerton", "Pinkerton", 1996),
  album("g-green", "Weezer", 2001, "green"),
];

describe("thisOne", () => {
  it("is the library copy's album, never the first of its title", () => {
    const green = { serverUdn: "nas", id: "green" };
    expect(thisOne(weezers, null, green, null, "Weezer", "2001")?.id).toBe("g-green");
  });

  it("is the one of its year where only the title is known, and none when that can't say", () => {
    expect(thisOne(weezers, null, null, null, "Weezer", "2001")?.id).toBe("g-green");
    expect(thisOne(weezers, null, null, null, "Weezer", null)).toBeNull();
    expect(thisOne(weezers, null, null, null, "Weezer", "2016")).toBeNull();
    // a title only one album has is that album, whatever the year
    expect(thisOne(weezers, null, null, null, "Pinkerton", null)?.id).toBe("g-pinkerton");
  });

  it("is a missing album's own release group, and the notes' group, before any title", () => {
    expect(thisOne(weezers, null, null, "g-green", "Weezer")?.id).toBe("g-green");
    const id = "11111111-1111-1111-1111-111111111111";
    const info = {
      title: "Weezer",
      year: "1994",
      musicbrainzUrl: `https://musicbrainz.org/release-group/${id}`,
    } as AlbumInfo;
    expect(thisOne([...weezers, album(id, "Weezer", 2008)], info, null, null)?.id).toBe(id);
  });
});
