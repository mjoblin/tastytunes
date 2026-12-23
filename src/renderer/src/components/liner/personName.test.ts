import { describe, expect, it } from "vitest";
import { shownPersonName } from "./personName";

describe("what a person held by their MusicBrainz id is called", () => {
  it("is their answer's name once it is in, never the spelling they were asked by", () => {
    expect(shownPersonName("A Credit's Spelling", "an-id", { name: "Their Own Name" })).toBe(
      "Their Own Name",
    );
  });

  it("is the asked name while the answer is asked, and for anyone held by name", () => {
    expect(shownPersonName("A Credit's Spelling", "an-id", null)).toBe("A Credit's Spelling");
    expect(shownPersonName("Blur", null, { name: "Blur (band)" })).toBe("Blur");
  });
});
