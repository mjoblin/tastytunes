import { describe, expect, it } from "vitest";
import { pressingKnown } from "./model";

// Which matches name the pressing itself (the screen then shows its catalog number and format):
// a release id in the tags, a barcode, a catalog number, a person's choice. A track list or the
// recordings' codes find the album among pressings that share them.
describe("pressingKnown", () => {
  it("is a pressing for the tags, a barcode, a catalog number and a choice", () => {
    for (const how of ["tags", "barcode", "catalog"] as const)
      expect(pressingKnown({ how, chosen: false })).toBe(true);
    expect(pressingKnown({ how: "chosen", chosen: true })).toBe(true);
  });

  it("is the album alone for a track list or the recordings' codes", () => {
    expect(pressingKnown({ how: "tracklist", chosen: false })).toBe(false);
    expect(pressingKnown({ how: "isrc", chosen: false })).toBe(false);
  });
});
