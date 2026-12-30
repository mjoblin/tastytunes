import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { albumBehind, genresOf } from "./albumInfo";
import type { AlbumInfo } from "@shared/model";

// An album's genres from a real release group answer (Keane's Hopes and Fears, asked with both its
// tags and its genres): the curated genres alone, never the free tags anyone can add.
const answer = JSON.parse(
  readFileSync(
    join(__dirname, "__fixtures__", "musicbrainz-release-group-keane-hopes-and-fears.json"),
    "utf8",
  ),
) as { genres?: Array<{ name?: string; count?: number }>; tags?: unknown[] };

describe("an album's genres", () => {
  it("are MusicBrainz's curated genres, most voted first, four at most", () => {
    expect(genresOf(answer)).toEqual(["piano rock", "rock", "alternative rock", "post-britpop"]);
    // the answer's tags carry words no genre list has
    expect(JSON.stringify(answer.tags)).toContain("alternativealternative");
    expect(genresOf({})).toEqual([]);
  });

  it("are asked again for an answer saved from the tags", () => {
    const saved = {
      wikidata: null,
      entryAsked: true,
      yearLabels: [],
      secondaryTypes: [],
      series: [],
    } as unknown as AlbumInfo;
    expect(albumBehind(saved)).toBe(true);
    expect(albumBehind({ ...saved, genresCurated: true })).toBe(false);
  });
});
