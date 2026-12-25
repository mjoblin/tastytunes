import { describe, expect, it, vi } from "vitest";
import type { NewRelease } from "@shared/model";

vi.mock("@/api", () => ({ tt: {} }));
vi.mock("@/store", () => ({ useStore: () => null }));
import { FACT_SEP } from "@/lib/mediaFacts";
import {
  choiceIn,
  choicesOf,
  outNowLine,
  releaseHold,
  releaseNote,
  releasesLabel,
} from "./newReleases";

const release = (over: Partial<NewRelease> = {}): NewRelease => ({
  id: "g",
  title: "Record",
  artist: "Ivy Lane",
  artistId: "a",
  date: "2027-01-15",
  out: false,
  ep: false,
  cover: null,
  copy: null,
  place: 0,
  ...over,
});
const copy = { serverUdn: "uuid:nas", id: "5", title: "Record", artist: "Ivy Lane", artUrl: null };

describe("whose new releases", () => {
  it("offers a screen not allowed the plays the popular ones alone, and the window its library's", () => {
    expect(choicesOf(true, true)).toEqual(["most", "all", "popular"]);
    expect(choicesOf(false, true)).toEqual(["popular"]);
    expect(choicesOf(false, false)).toEqual(["all", "popular"]);
    // a choice no longer offered is no choice
    expect(choiceIn("most", ["all", "popular"])).toBeNull();
    expect(choiceIn("popular", ["popular"])).toBe("popular");
  });

  it("names the choice for what it has to go by", () => {
    expect(releasesLabel("all", true)).toBe("All artists you've played");
    expect(releasesLabel("all", false)).toBe("In your library");
    expect(outNowLine("most", true)).toContain("artists you've played 10 or more times");
    expect(outNowLine("popular", true)).toContain("most popular first");
  });
});

describe("a new release's card", () => {
  it("says its day under a heading, and out or coming without one", () => {
    expect(releaseNote(release(), "coming")).toBe("January 15");
    expect(releaseNote(release(), null)).toBe("Coming January 15");
    expect(releaseNote(release({ out: true, date: "2026-12-04", ep: true }), null)).toBe(
      `EP${FACT_SEP}Out December 4`,
    );
    expect(releaseNote(release({ copy }), "out")).toBe("In your library");
  });

  it("opens the library's copy, else its page by its release group and its artist", () => {
    expect(releaseHold(release({ copy }))).toMatchObject({
      album: { id: "5", serverUdn: "uuid:nas" },
    });
    expect(releaseHold(release())).toMatchObject({
      album: { title: "Record", artist: "Ivy Lane", year: "2027" },
      group: "g",
      artistMbid: "a",
    });
  });
});
