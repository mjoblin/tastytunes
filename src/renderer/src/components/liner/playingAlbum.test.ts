import { describe, expect, it, vi } from "vitest";
import type { ArtistAlbum } from "@shared/model";
import type { NowOn } from "./useLinerSubject";

vi.mock("@/store", () => ({ useStore: Object.assign(() => null, { subscribe: () => () => {} }) }));
vi.mock("@/api", () => ({ tt: {} }));
const { playingAlbum } = await import("./playingAlbum");

// Which of an artist's albums is playing, whatever the screen holds.
const album = (id: string, title: string, copy: string | null = null, year = 1990): ArtistAlbum =>
  ({
    id,
    title,
    year,
    copy: copy ? { serverUdn: "nas", id: copy } : null,
  }) as unknown as ArtistAlbum;
const theirs = [
  album("g-harbour", "Harbour Lights", "harbour"),
  album("g-paper", "Paper Weather"),
  album("g-best", "Greatest Hits"),
];
const now = (
  artist: string,
  title: string,
  copy: { serverUdn: string | null; id: string } | null = null,
  playing = true,
  isRadio = false,
): NowOn =>
  ({
    subject: { title: "A song", artist, album: title, playing, isRadio, notes: { artist } },
    copy: copy ? { album: { ...copy, title, year: null }, tracks: [], at: 0 } : null,
  }) as unknown as NowOn;

describe("playingAlbum", () => {
  it("is the library's copy that plays, whatever its title or the credit on the track", () => {
    const copy = { serverUdn: "nas", id: "harbour" };
    expect(
      playingAlbum(theirs, now("Someone Else", "Harbour Lights (2011)", copy), "Low Tide")?.id,
    ).toBe("g-harbour");
    // the same id on another server is another album
    expect(
      playingAlbum(theirs, now("Someone Else", "X", { ...copy, serverUdn: "usb" }), "Low Tide"),
    ).toBeNull();
  });

  it("is one the library doesn't have, by its title", () => {
    expect(playingAlbum(theirs, now("Low Tide", "Paper Weather"), "Low Tide")?.id).toBe("g-paper");
    expect(playingAlbum(theirs, now("Low Tide & Ada Quill", "Paper Weather"), "Low Tide")?.id).toBe(
      "g-paper",
    );
  });

  it("is never another artist's album of the same title", () => {
    expect(playingAlbum(theirs, now("Ada Quill", "Greatest Hits"), "Low Tide")).toBeNull();
    expect(playingAlbum(theirs, now("Low Tide", "Greatest Hits"), "Low Tide", true)).toBeNull();
  });

  it("is none with nothing playing, or a station", () => {
    expect(
      playingAlbum(theirs, now("Low Tide", "Paper Weather", null, false), "Low Tide"),
    ).toBeNull();
    expect(
      playingAlbum(theirs, now("Low Tide", "Paper Weather", null, true, true), "Low Tide"),
    ).toBeNull();
    expect(playingAlbum(null, now("Low Tide", "Paper Weather"), "Low Tide")).toBeNull();
  });
});
