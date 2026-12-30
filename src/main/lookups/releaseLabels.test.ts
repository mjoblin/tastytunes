import { describe, expect, it } from "vitest";
import { labelsOf, yearLabelsIn, type MbLabeled } from "./releaseLabels";

const out = (date: string | null, ...labels: string[]): MbLabeled => ({
  date,
  status: "Official",
  "label-info": labels.map((name) => ({ label: { name } })),
});

describe("the labels a release names", () => {
  it("are its own, each once, and none for one put out without a label", () => {
    expect(labelsOf(out("1995", "Helium-3", "Warner", "Warner"))).toEqual(["Helium-3", "Warner"]);
    expect(labelsOf(out("1995", "[no label]"))).toEqual([]);
    // a label whose name is in brackets is one
    expect(labelsOf(out("1995", "[PIAS]"))).toEqual(["[PIAS]"]);
    expect(labelsOf({ "label-info": [{ label: null }, {}] })).toEqual([]);
    expect(labelsOf({})).toEqual([]);
  });
});

describe("an album's labels, over its releases", () => {
  it("are its first year's, the most named first, never whichever country was first", () => {
    const releases = [
      out("2009-09-11", "Warner Music México"),
      out("2009-09-14", "Warner Bros.", "Helium-3"),
      out("2009-09-15", "Warner Bros."),
      out("2009", "[no label]"),
      out("2015", "Reissues"),
      out("2016", "Reissues"),
      out("2017", "Reissues"),
    ];
    expect(yearLabelsIn(releases)).toEqual([
      { name: "Warner Bros.", releases: 2 },
      { name: "Warner Music México", releases: 1 },
      { name: "Helium-3", releases: 1 },
    ]);
  });

  it("put the one more releases name in all first, of two as often named that year", () => {
    const releases = [out("2002-03", "Locked On"), out("2002-04", "679"), out("2010", "679")];
    expect(yearLabelsIn(releases).map((l) => l.name)).toEqual(["679", "Locked On"]);
  });

  it("leave out a promo's while there are official ones, and read undated ones with no other", () => {
    const promo = { ...out("1996", "Promo Pressings"), status: "Promotion" };
    expect(yearLabelsIn([promo, out("1997", "Parlophone")]).map((l) => l.name)).toEqual([
      "Parlophone",
    ]);
    expect(yearLabelsIn([promo]).map((l) => l.name)).toEqual(["Promo Pressings"]);
    expect(yearLabelsIn([out(null, "Lantern")]).map((l) => l.name)).toEqual(["Lantern"]);
    expect(yearLabelsIn([])).toEqual([]);
  });
});
