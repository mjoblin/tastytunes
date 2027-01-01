import { describe, expect, it } from "vitest";
import { playWhy } from "./pagePlay";

describe("why a press came to nothing", () => {
  const words = { refused: "TastyTunes couldn't add this album.", late: "The album wasn't added." };

  it("is said in the button's own words, or by the library that is away, and not where it did it", () => {
    expect(playWhy("done", words)).toBeNull();
    expect(playWhy("refused", words)).toBe(words.refused);
    expect(playWhy("late", words)).toBe(words.late);
    expect(playWhy("unheard", words)).toBe("TastyTunes didn't answer.");
    expect(playWhy({ away: "Shelf" }, words)).toMatch(/Shelf/);
  });
});
