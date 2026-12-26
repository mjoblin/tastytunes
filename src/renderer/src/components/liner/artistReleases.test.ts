import { describe, expect, it } from "vitest";
import { releaseLine } from "./releaseLine";

describe("an artist's new release, as its line says it", () => {
  it("says what it is and its day, and whether it is out", () => {
    expect(releaseLine({ ep: false, out: false, date: "2027-01-15" })).toBe("New album January 15");
    expect(releaseLine({ ep: true, out: true, date: "2026-12-18" })).toBe("New EP out December 18");
  });
});
