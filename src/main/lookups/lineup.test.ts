import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { artistBehind, lineupOf, mbArtistFacts } from "./artistInfo";
import type { ArtistInfo } from "@shared/model";

// A band's lineup over the years for the Liner Notes band chart, read from MusicBrainz's artist
// answer: Weezer's "member of band" relations as it answered them (2026-11-30), a relation per
// instrument, three of them additional members.
const weezer = JSON.parse(
  readFileSync(join(__dirname, "__fixtures__", "musicbrainz-artist-weezer-members.json"), "utf8"),
) as Parameters<typeof lineupOf>[0];

describe("a band's lineup", () => {
  it("is one stint a person, every instrument they played in it, the band by when they joined, additional members after", () => {
    const lineup = lineupOf(weezer);
    expect(lineup.map((m) => [m.name, m.begin, m.end, m.additional])).toEqual([
      ["Jason Cropper", "1992-02-14", "1993", false],
      ["Matt Sharp", "1992-02-14", "1998-02", false],
      ["Patrick Wilson", "1992-02-14", null, false],
      ["Rivers Cuomo", "1992-02-14", null, false],
      ["Brian Bell", "1993", null, false],
      ["Mikey Welsh", "1998", "2001", false],
      ["Scott Shriner", "2001", null, false],
      ["Bobby Schneck", "2000", "2005", true],
      ["Daniel Brummel", "2012", "2014", true],
      ["David Elitch", "2022-05-03", "2022", true],
    ]);
    const rivers = lineup.find((m) => m.name === "Rivers Cuomo");
    expect(rivers?.roles.sort()).toEqual(["guitar", "keyboard", "lead vocals"]);
    expect(rivers?.ended).toBe(false);
    // "original" and "additional" are how they were members, not what they played
    expect(lineup.flatMap((m) => m.roles)).not.toContain("original");
    expect(lineup.flatMap((m) => m.roles)).not.toContain("additional");
    expect(lineup.find((m) => m.name === "Matt Sharp")?.ended).toBe(true);
  });

  it("keeps a person's two stints apart, and is empty for a person", () => {
    const rel = (begin: string, end: string | null, attributes: string[]) => ({
      type: "member of band",
      direction: "backward",
      begin,
      end,
      ended: end != null,
      attributes,
      artist: { id: "a1", name: "Back Again" },
    });
    const lineup = lineupOf({
      type: "Group",
      relations: [
        rel("1990", "1995", ["bass"]),
        rel("2005", null, ["bass"]),
        rel("1990", "1995", ["vocals"]),
      ],
    });
    expect(lineup.map((m) => [m.begin, m.end, m.roles])).toEqual([
      ["1990", "1995", ["bass", "vocals"]],
      ["2005", null, ["bass"]],
    ]);
    expect(mbArtistFacts({ type: "Person", relations: weezer.relations }).lineup).toEqual([]);
    expect(mbArtistFacts(weezer).lineup).toHaveLength(10);
  });

  it("asks again once for an answer saved before the lineup was read", () => {
    const held = {
      name: "Weezer",
      summary: null,
      wikipediaUrl: null,
      musicbrainzUrl: null,
      wikidata: null,
      wikidataFacts: null,
      musicbrainzFacts: { ...mbArtistFacts(weezer), lineup: undefined },
    } satisfies ArtistInfo;
    expect(artistBehind(held)).toBe(true);
    expect(artistBehind({ ...held, musicbrainzFacts: mbArtistFacts(weezer) })).toBe(false);
    expect(artistBehind({ ...held, musicbrainzFacts: null })).toBe(false);
  });
});
