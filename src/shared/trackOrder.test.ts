import { describe, expect, it } from "vitest";
import type { MediaNode } from "./model";
import { TRACK_ORDERS, trackComparator, type TrackOrder } from "./trackOrder";

const track = (
  title: string,
  artist: string | null,
  album: string | null,
  trackNumber: number | null,
  year: string | null,
): MediaNode => ({ title, artist, album, trackNumber, year }) as MediaNode;

const tracks = [
  track("Second", "The Cure", "Wish", 2, "1992"),
  track("First", "The Cure", "Wish", 1, "1992"),
  track("Apart", "Blur", "Modern Life", 3, "1993"),
  track("Loose", null, null, null, null),
  track("Älone", "Can", "Ege", 1, "1972"),
];
const names = (order: TrackOrder): string[] =>
  [...tracks].sort(trackComparator(order)).map((t) => t.title);

describe("a library's tracks in order", () => {
  it("by title, an accent beside its letter", () => {
    expect(names("title")).toEqual(["Älone", "Apart", "First", "Loose", "Second"]);
  });
  it("by artist, a leading The passed over, each album in its running order, the unnamed last", () => {
    expect(names("artist")).toEqual(["Apart", "Älone", "First", "Second", "Loose"]);
  });
  it("by album, each in its running order, those on none last", () => {
    expect(names("album")).toEqual(["Älone", "Apart", "First", "Second", "Loose"]);
  });
  it("by year, the newest first, the undated last", () => {
    expect(names("year")).toEqual(["Apart", "First", "Second", "Älone", "Loose"]);
  });
  it("one for each order there is", () => {
    for (const o of TRACK_ORDERS) expect(names(o)).toHaveLength(tracks.length);
  });
});
