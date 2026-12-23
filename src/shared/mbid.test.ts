import { describe, expect, it } from "vitest";
import { isMbid, mbidOf, mbIdIn } from "./mbid";

const ID = "d53751bc-0595-4a60-8425-d9a19478fb55";

describe("a MusicBrainz id", () => {
  it("is the whole of its shape, in lower case", () => {
    expect(isMbid(ID)).toBe(true);
    const not = [ID.toUpperCase(), `${ID} `, `${ID}/x`, ID.slice(1), "-".repeat(36), 7, null, [ID]];
    for (const v of not) expect(isMbid(v)).toBe(false);
  });

  it("is read from one typed in capitals or with a space beside it", () => {
    expect(mbidOf(` ${ID.toUpperCase()}\n`)).toBe(ID);
    expect(mbidOf("0".repeat(36))).toBeNull();
    expect(mbidOf(undefined)).toBeNull();
  });

  it("is read from the address of what it names, and of nothing else", () => {
    expect(mbIdIn(`https://musicbrainz.org/artist/${ID}`, "artist")).toBe(ID);
    expect(mbIdIn(`https://musicbrainz.org/recording/${ID}?tab=1`, "recording")).toBe(ID);
    expect(mbIdIn(`https://coverartarchive.org/release/${ID}/123-500.jpg`, "release")).toBe(ID);
    expect(mbIdIn(`https://musicbrainz.org/release-group/${ID}`, "release-group")).toBe(ID);
    expect(mbIdIn(`https://musicbrainz.org/release-group/${ID}`, "release")).toBeNull();
    expect(mbIdIn(`https://musicbrainz.org/artist/${ID}0`, "artist")).toBeNull();
    expect(mbIdIn(null, "artist")).toBeNull();
  });
});
