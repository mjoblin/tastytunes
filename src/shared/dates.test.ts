import { describe, expect, it } from "vitest";
import { dayOf, stillToCome } from "./dates";

const now = new Date(2026, 11, 27, 11).getTime();

describe("whether a date is still to come", () => {
  it("is by the day on this computer's calendar, today's already here", () => {
    expect(dayOf(now)).toBe("2026-12-27");
    expect(stillToCome("2026-12-28", now)).toBe(true);
    expect(stillToCome("2026-12-27", now)).toBe(false);
    expect(stillToCome("1997-02-10", now)).toBe(false);
  });

  it("takes a month or a year alone as here once it has begun", () => {
    expect(stillToCome("2026-12", now)).toBe(false);
    expect(stillToCome("2027-01", now)).toBe(true);
    expect(stillToCome("2026", now)).toBe(false);
    expect(stillToCome("2027", now)).toBe(true);
  });
});
