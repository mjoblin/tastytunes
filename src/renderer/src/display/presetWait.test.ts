import { describe, expect, it } from "vitest";
import { markStillStands, presetAnswered } from "./presetWait";

describe("a preset's tap and its answer", () => {
  it("is not answered by a mark that stood at the tap, until the row is seen without it", () => {
    // tapped again while it still says "Nothing played": no answer yet, the row tunes
    let stands = true;
    expect(presetAnswered({ lit: false, dead: true }, stands)).toBe(false);
    // the app clears the mark at the recall: seen without it, it stands no more
    stands = markStillStands(stands, { lit: false, dead: false });
    expect(stands).toBe(false);
    expect(presetAnswered({ lit: false, dead: false }, stands)).toBe(false);
    // the recall comes to nothing again: this tap's own answer
    stands = markStillStands(stands, { lit: false, dead: true });
    expect(presetAnswered({ lit: false, dead: true }, stands)).toBe(true);
  });

  it("is answered by a light at once, and by a mark that came after the tap", () => {
    expect(presetAnswered({ lit: true, dead: true }, true)).toBe(true);
    expect(presetAnswered({ lit: false, dead: true }, false)).toBe(true);
    expect(presetAnswered(undefined, false)).toBe(false);
  });
});
