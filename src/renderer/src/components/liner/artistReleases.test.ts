import { describe, expect, it } from "vitest";
import { comingLine, releaseLine } from "./releaseLine";

describe("an artist's new release, as its line says it", () => {
  it("says what it is and its day, and whether it is out", () => {
    expect(releaseLine({ ep: false, out: false, date: "2027-01-15" })).toBe("New album January 15");
    expect(releaseLine({ ep: true, out: true, date: "2026-12-18" })).toBe("New EP out December 18");
  });
});

describe("an album still to come, over its cover", () => {
  const now = new Date(2026, 11, 27).getTime();
  it("says the day, or the month where that is all that is known", () => {
    expect(comingLine("2027-01-15", now)).toBe("Coming Jan 15");
    expect(comingLine("2027-09", now)).toBe("Coming Sep");
  });
  it("says the year for one a year off, or known by its year alone", () => {
    expect(comingLine("2027-12-28", now)).toBe("Coming 2027");
    expect(comingLine("2028-02-01", now)).toBe("Coming 2028");
    expect(comingLine("2027", now)).toBe("Coming 2027");
  });
});
