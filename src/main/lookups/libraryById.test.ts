import { describe, expect, it } from "vitest";
import type { MediaIndexPools, MediaNode } from "@shared/model";
import { libraryById } from "./libraryById";

const album = (artist: string, title: string): MediaNode =>
  ({ id: title, title, artist, album: null, isContainer: true }) as MediaNode;
const pools = [
  {
    udn: "nas",
    serverName: "NAS",
    albums: [
      album("Harbor Kid", "One"),
      album("Harbor Kid", "Two"),
      album("The Harbor Kids", "Three"),
      album("Glass Orchard", "Four"),
    ],
    artists: [],
    tracks: [],
  },
] as MediaIndexPools[];

describe("the library's artist of a MusicBrainz id", () => {
  it("is the library's own name for them, whatever the service calls them", () => {
    const of = libraryById(
      pools,
      () => [
        ["glass orchard", "id-1"],
        ["someone else", "id-2"],
      ],
      () => null,
    );
    expect(of("id-1")).toBe("Glass Orchard");
    // known to the app, and with nothing of theirs in the library
    expect(of("id-2")).toBeNull();
    expect(of("id-3")).toBeNull();
    expect(of(null)).toBeNull();
  });

  it("is the name with more albums where the library has them under two", () => {
    const both = [
      ["the harbor kids", "id-1"],
      ["harbor kid", "id-1"],
    ] as const;
    const of = libraryById(
      pools,
      () => both,
      () => null,
    );
    expect(of("id-1")).toBe("Harbor Kid");
  });

  it("is no one where the name's own albums are another artist's", () => {
    const known = () => [["glass orchard", "id-1"]] as const;
    expect(libraryById(pools, known, () => ({ id: "id-9" }))("id-1")).toBeNull();
    expect(libraryById(pools, known, () => ({ id: "id-1" }))("id-1")).toBe("Glass Orchard");
  });

  it("reads the ids once, and only when one is asked about", () => {
    let reads = 0;
    const of = libraryById(
      pools,
      () => (reads++, []),
      () => null,
    );
    of(undefined);
    expect(reads).toBe(0);
    of("id-1");
    of("id-2");
    expect(reads).toBe(1);
  });
});
