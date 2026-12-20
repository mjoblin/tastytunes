import { describe, expect, it } from "vitest";
import { playsWords, times } from "./playsLine";

describe("the Track tab's plays", () => {
  it("says how often and how many to the end, then when it was last played", () => {
    expect(playsWords(12, 9, "3 days ago")).toBe(
      "Played 12 times, 9 of them to the end. Last played 3 days ago.",
    );
    expect(playsWords(3, 3, "yesterday")).toBe(
      "Played 3 times, each to the end. Last played yesterday.",
    );
    expect(playsWords(4, 0, "2 weeks ago")).toBe("Played 4 times. Last played 2 weeks ago.");
    expect(playsWords(2, 1, "today")).toBe(
      "Played twice, 1 of them to the end. Last played today.",
    );
  });

  it("says a single play in one sentence with its day", () => {
    expect(playsWords(1, 1, "today")).toBe("Played once, today.");
    expect(playsWords(1, 0, "3 days ago")).toBe("Played once, 3 days ago.");
  });

  it("counts in words up to two", () => {
    expect([times(1), times(2), times(7)]).toEqual(["once", "twice", "7 times"]);
  });
});
