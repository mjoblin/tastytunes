import { describe, expect, it } from "vitest";
import { tracksWords } from "./tracksWords";

// A place's tracks as words: by running place on a single disc, by disc on a set (each disc's
// numbers its own, as the credit grid and the track rows number them).
describe("a place's tracks as words", () => {
  it("runs a single disc's tracks together", () => {
    expect(tracksWords([0, 1, 2, 3, 6])).toBe("tracks 1 to 4 and 7");
    expect(tracksWords([6])).toBe("track 7");
  });

  it("names a set's tracks by disc", () => {
    // the Blue Album's deluxe: ten tracks, then fourteen
    expect(tracksWords([10, 11, 12, 13], [10, 14])).toBe("tracks 1 to 4 on disc 2");
    expect(tracksWords([2, 3, 4, 10], [10, 14])).toBe(
      "tracks 3 to 5 on disc 1 and track 1 on disc 2",
    );
  });
});
