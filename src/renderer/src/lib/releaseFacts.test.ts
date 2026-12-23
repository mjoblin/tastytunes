import { describe, expect, it } from "vitest";
import type { ReleaseChoice } from "@shared/model";
import { FACT_SEP } from "@/lib/mediaFacts";
import {
  countryName,
  formatsOf,
  refreshedListing,
  releaseLabelLine,
  releaseLine,
} from "./releaseFacts";

const choice = (over: Partial<ReleaseChoice>): ReleaseChoice => ({
  id: "r",
  title: "Blur: The Best Of",
  date: "2000-10-30",
  country: "GB",
  label: "Food",
  catalog: "7243 5 29871 2 2",
  formats: ["CD"],
  tracks: 18,
  status: "Official",
  note: null,
  fits: true,
  ...over,
});

describe("a release's facts in the chooser", () => {
  it("names the country, MusicBrainz's own regions too, and none for an unknown one", () => {
    expect(countryName("GB")).toBe("United Kingdom");
    expect(countryName("XE")).toBe("Europe");
    expect(countryName("XW")).toBe("Worldwide");
    expect(countryName("XU")).toBeNull();
    expect(countryName(null)).toBeNull();
  });

  it("writes the media as collectors do", () => {
    expect(formatsOf(["CD"])).toBe("CD");
    expect(formatsOf(["CD", "CD"])).toBe("2×CD");
    expect(formatsOf(["CD", "DVD-Video"])).toBe("CD and DVD-Video");
    expect(formatsOf([])).toBeNull();
  });

  it("puts when, where, on what and how many on one line, the label and its number on the next", () => {
    expect(releaseLine(choice({}))).toBe(
      ["2000", "United Kingdom", "CD", "18 tracks"].join(FACT_SEP),
    );
    expect(releaseLine(choice({ date: null, country: null, formats: [], tracks: 1 }))).toBe(
      "1 track",
    );
    expect(releaseLabelLine(choice({ note: "remastered" }))).toBe(
      ["Food", "7243 5 29871 2 2", "remastered"].join(FACT_SEP),
    );
    expect(releaseLabelLine(choice({ label: null, catalog: null }))).toBeNull();
  });
});

describe("the chooser's list after a refresh", () => {
  const rows = { choices: [], whole: true };
  it("is what came back", () => {
    expect(refreshedListing({ kind: "unreachable" }, rows)).toEqual({ kind: "ready", ...rows });
  });
  it("keeps the rows on screen when nothing came back, no longer sure to be whole", () => {
    expect(refreshedListing({ kind: "ready", ...rows }, null)).toEqual({
      kind: "ready",
      choices: [],
      whole: false,
    });
    expect(refreshedListing({ kind: "unreachable" }, null)).toEqual({ kind: "unreachable" });
  });
});
