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
// Ghost's, as it answered them (2026-12-12): its singer six stints in turn, each credited under a
// persona, and its anonymous members without years.
const ghost = JSON.parse(
  readFileSync(join(__dirname, "__fixtures__", "musicbrainz-artist-ghost-members.json"), "utf8"),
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

  it("keeps the name each stint is credited under where it isn't the member's own", () => {
    const lineup = lineupOf(ghost);
    const singer = lineup.filter((m) => m.name === "Tobias Forge");
    expect(singer.map((m) => [m.credit, m.begin, m.end])).toEqual([
      ["Papa Emeritus", "2008", "2012"],
      ["Papa Emeritus II", "2012", "2015"],
      ["Papa Emeritus III", "2015", "2017"],
      ["Papa Emeritus 0", "2017", "2018"],
      ["Cardinal Copia", "2018", "2020"],
      ["Papa Emeritus IV", "2020", null],
    ]);
    // a member credited under no other name has none
    expect(lineup.filter((m) => m.name !== "Tobias Forge").every((m) => m.credit === null)).toBe(
      true,
    );
    // nor one credited under their own
    const own = lineupOf({
      type: "Group",
      relations: [
        {
          type: "member of band",
          direction: "backward",
          begin: "1990",
          end: null,
          attributes: ["drums"],
          "target-credit": "Dee Moss",
          artist: { id: "d1", name: "Dee Moss" },
        },
      ],
    });
    expect(own[0].credit).toBeNull();
  });

  it("reads the supporting musicians pointing back at it as touring stints, after the band", () => {
    const rel = (type: string, name: string, begin: string | null, attributes: string[]) => ({
      type,
      direction: "backward",
      begin,
      end: null,
      attributes,
      artist: { id: `id-${name}`, name },
    });
    const lineup = lineupOf({
      type: "Group",
      relations: [
        rel("instrumental supporting musician", "Michael Kenney", "1988", ["keyboard"]),
        rel("member of band", "Nicko McBrain", "1982-12-01", ["drums (drum set)"]),
        rel("vocal supporting musician", "Val Choir", "1995", ["background vocals"]),
        rel("supporting musician", "Tom Rowley", "2013", []),
        // the band supporting someone else: not its lineup
        { ...rel("supporting musician", "Johnny Gentle", "1960", []), direction: "forward" },
      ],
    });
    expect(lineup.map((m) => [m.name, m.additional, m.supporting])).toEqual([
      ["Nicko McBrain", false, false],
      ["Michael Kenney", true, true],
      ["Val Choir", true, true],
      ["Tom Rowley", true, true],
    ]);
    expect(lineup[1].roles).toEqual(["keyboard"]);
  });

  it("asks again once for an answer saved before the lineup was read", () => {
    const held = {
      name: "Weezer",
      summary: null,
      wikipediaUrl: null,
      musicbrainzUrl: null,
      wikidata: null,
      entryAsked: true,
      wikidataFacts: null,
      musicbrainzFacts: { ...mbArtistFacts(weezer), lineup: undefined },
    } satisfies ArtistInfo;
    expect(artistBehind(held)).toBe(true);
    expect(artistBehind({ ...held, musicbrainzFacts: mbArtistFacts(weezer) })).toBe(false);
    expect(artistBehind({ ...held, musicbrainzFacts: null })).toBe(false);
  });

  it("asks again once for a lineup saved before its credited names were read", () => {
    const facts = mbArtistFacts(weezer);
    const held = {
      name: "Weezer",
      summary: null,
      wikipediaUrl: null,
      musicbrainzUrl: null,
      wikidata: null,
      entryAsked: true,
      wikidataFacts: null,
      musicbrainzFacts: {
        ...facts,
        lineup: (facts.lineup ?? []).map(({ credit: _credit, ...m }) => m),
      },
    } satisfies ArtistInfo;
    expect(artistBehind(held)).toBe(true);
    // and one saved before its touring players were read
    expect(
      artistBehind({
        ...held,
        musicbrainzFacts: {
          ...facts,
          lineup: (facts.lineup ?? []).map(({ supporting: _supporting, ...m }) => m),
        },
      }),
    ).toBe(true);
    expect(artistBehind({ ...held, musicbrainzFacts: facts })).toBe(false);
    // an empty lineup (a person) has nothing to ask again for
    expect(artistBehind({ ...held, musicbrainzFacts: { ...facts, lineup: [] } })).toBe(false);
  });
});
