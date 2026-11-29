import { describe, expect, it } from "vitest";
import type { AlbumFacts } from "./model";
import { albumKind, albumLabel, albumNeighbors } from "./albumNotes";

const wd = (labels: string[], follows: string | null, followedBy: string | null): AlbumFacts => ({
  released: null,
  labels: labels.map((name, i) => ({ id: `Q${i + 1}`, name })),
  follows: follows ? { id: "Q10", name: follows } : null,
  followedBy: followedBy ? { id: "Q11", name: followedBy } : null,
});

describe("an album's kind", () => {
  it("is Compilation or Live where MusicBrainz says so, else its primary type", () => {
    expect(albumKind({ type: "Album", secondaryTypes: ["Compilation"] })).toBe("Compilation");
    expect(albumKind({ type: "Album", secondaryTypes: ["Live"] })).toBe("Live");
    expect(albumKind({ type: "Album", secondaryTypes: [] })).toBe("Album");
    expect(albumKind({ type: "EP" })).toBe("EP");
    expect(albumKind({ type: null, secondaryTypes: [] })).toBeNull();
  });
});

describe("an album's label", () => {
  it("is Wikidata's when it names exactly one, else MusicBrainz's", () => {
    const mb = "EMI Music Group Australasia";
    expect(albumLabel({ label: mb, wikidataFacts: wd(["Food Records"], null, null) })).toBe(
      "Food Records",
    );
    expect(albumLabel({ label: mb, wikidataFacts: wd(["A", "B"], null, null) })).toBe(mb);
    expect(albumLabel({ label: mb, wikidataFacts: null })).toBe(mb);
    expect(albumLabel({ label: null })).toBeNull();
  });
});

describe("an album's neighbors", () => {
  it("are the run's before and after, each only when known", () => {
    expect(albumNeighbors({ wikidataFacts: wd([], "Parklife", "The Great Escape") })).toEqual({
      before: "Parklife",
      after: "The Great Escape",
    });
    expect(albumNeighbors({ wikidataFacts: wd([], null, "Think Tank") })).toEqual({
      before: null,
      after: "Think Tank",
    });
    expect(albumNeighbors({})).toEqual({ before: null, after: null });
  });
});
