import { describe, expect, it } from "vitest";
import type { TrackOnCopy } from "@shared/model";
import { albumPageKey, linerPageOf, samePage } from "./linerPage";

const copy = (id: string, title: string): Pick<TrackOnCopy, "album"> =>
  ({ album: { id, serverUdn: "udn-1", title } }) as unknown as Pick<TrackOnCopy, "album">;
const song = (title: string, album: string, artist = "The Lanterns") => ({ artist, album, title });

describe("whether Liner Notes still shows the same page", () => {
  it("knows an album by its name without the disc the streamer adds", () => {
    expect(albumPageKey("Low Tide - High Tide [Disc 2]")).toBe("low tide - high tide");
    expect(albumPageKey("Low Tide - High Tide")).toBe("low tide - high tide");
    expect(albumPageKey(null)).toBe("");
  });

  it("stays on an album from one disc to the other, with or without the library's copy", () => {
    const one = song("First", "Low Tide [Disc 1]");
    const two = song("Second", "Low Tide [Disc 2]");
    expect(samePage(linerPageOf("album", one, null), linerPageOf("album", two, null))).toBe(true);
    const has = copy("a1", "Low Tide");
    expect(samePage(linerPageOf("album", one, has), linerPageOf("album", two, has))).toBe(true);
    // the copy found a beat after the names
    expect(samePage(linerPageOf("album", one, null), linerPageOf("album", one, has))).toBe(true);
  });

  it("stays on an album whose next track names a guest, by the library's copy", () => {
    const has = copy("a1", "Low Tide");
    const was = linerPageOf("album", song("First", "Low Tide"), has);
    const guest = song("Second", "Low Tide", "The Lanterns & A Guest");
    expect(samePage(was, linerPageOf("album", guest, has))).toBe(true);
    // the artist's own tab is about someone else then
    const artist = linerPageOf("artist", song("First", "Low Tide"), has);
    expect(samePage(artist, linerPageOf("artist", guest, has))).toBe(false);
  });

  it("starts another album, another copy, another tab and another track at the top", () => {
    const was = linerPageOf("album", song("First", "Low Tide"), copy("a1", "Low Tide"));
    const other = linerPageOf("album", song("First", "Low Tide"), copy("a2", "Low Tide"));
    expect(samePage(was, other)).toBe(false);
    expect(samePage(was, linerPageOf("album", song("One", "High Tide"), null))).toBe(false);
    expect(samePage(was, linerPageOf("artist", song("First", "Low Tide"), null))).toBe(false);
    const track = linerPageOf("track", song("First", "Low Tide"), null);
    expect(samePage(track, linerPageOf("track", song("Second", "Low Tide"), null))).toBe(false);
    expect(samePage(null, was)).toBe(false);
  });
});
