import { describe, expect, it, vi } from "vitest";
import type { NewRelease } from "@shared/model";

vi.mock("@/api", () => ({ tt: {} }));
vi.mock("@/store", () => ({ useStore: () => null }));
import { FACT_SEP } from "@/lib/mediaFacts";
import {
  choiceIn,
  choicesOf,
  outNowAsked,
  outNowLine,
  releaseHold,
  releaseNote,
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

  it("says whose they are, how far back they reach, and when there are none", () => {
    expect(outNowLine("most", true, "month", true)).toBe(
      "Albums and EPs from the last 30 days, by artists you've played 10 or more times, most played first.",
    );
    expect(outNowLine("all", true, "quarter", true)).toContain(
      "from the last 3 months, by artists you've played or have in your library",
    );
    // the plays not to be read, they are the library's alone
    expect(outNowLine("all", false, "year", true)).toContain(
      "from the last year, by artists in your library",
    );
    expect(outNowLine("popular", true, "half", true)).toContain("most popular first");
    expect(outNowLine("all", false, "half", false)).toBe(
      "No albums or EPs from the last 6 months by artists in your library.",
    );
    expect(outNowAsked("year")).toContain("a minute");
    expect(outNowAsked("month")).not.toContain("a minute");
  });
});

describe("a new release's card", () => {
  it("says its day under a heading, and out or coming without one", () => {
    expect(releaseNote(release(), "coming")).toBe("January 15");
    expect(releaseNote(release(), null)).toBe("Coming January 15");
    const december = new Date(2026, 11, 24, 12).getTime();
    const ep = release({ out: true, date: "2026-12-04", ep: true });
    expect(releaseNote(ep, null, december)).toBe(`EP${FACT_SEP}Out December 4`);
    // one out in an earlier year says which
    expect(releaseNote(release({ out: true, date: "2025-12-28" }), "out", december)).toBe(
      "December 28, 2025",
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
