import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  dateOf,
  entityIn,
  nameOf,
  readAlbumFacts,
  readArtistFacts,
  readSongFacts,
  unnamed,
  withNames,
  type WdEntity,
} from "./wikidataFacts";

// Saved answers (trimmed to the properties read) for the three entries the plan read by hand:
// Blur (Q485820), "Blur: The Best Of" (Q785415) and "Song 2" (Q85357), and the names of what
// they point at, as wbgetentities answered (2026-11-29).
const FIX = join(__dirname, "__fixtures__", "wikidata");
const saved = (qid: string): WdEntity =>
  entityIn(JSON.parse(readFileSync(join(FIX, `${qid}.json`), "utf8")), qid) as WdEntity;
const NAMES = new Map(
  Object.entries(
    (
      JSON.parse(readFileSync(join(FIX, "labels.json"), "utf8")) as {
        entities: Record<string, { labels?: Record<string, { value?: string }> }>;
      }
    ).entities,
  ).map(([id, e]) => [id, nameOf(e.labels)]),
);

/** A copy of an entry with one property's statements replaced (or removed with []). */
function edited(e: WdEntity, pid: string, statements: unknown[]): WdEntity {
  return { ...e, claims: { ...e.claims, [pid]: statements as never } };
}
const item = (id: string, rank = "normal"): object => ({
  mainsnak: { snaktype: "value", datavalue: { value: { "entity-type": "item", id } } },
  rank,
});
const time = (t: string, precision: number, rank = "normal"): object => ({
  mainsnak: { snaktype: "value", datavalue: { value: { time: t, precision } } },
  rank,
});

describe("an artist's entry", () => {
  it("reads a band: formed, where, its members in order, its website and logo", () => {
    const f = readArtistFacts(saved("Q485820"));
    expect(f.kind).toBe("group");
    expect(f.formed).toEqual({ year: 1988, month: null, day: null });
    expect(f.formedIn).toEqual({ id: "Q84", name: null });
    expect(f.members.map((m) => m.id)).toEqual(["Q272069", "Q335184", "Q1138490", "Q1190550"]);
    expect(f.website).toBe("https://www.blur.co.uk/");
    expect(f.logo).toBe("Blur-logo.svg");
    expect(f.bandcamp).toBeNull();
    expect(f.born).toBeNull();
    expect(f.dissolved).toBeNull();
  });

  it("names what it points at, a name kept only in the shared label too", () => {
    const f = withNames(readArtistFacts(saved("Q485820")), NAMES);
    expect(f.formedIn?.name).toBe("London");
    expect(f.members.map((m) => m.name)).toEqual([
      "Damon Albarn",
      "Graham Coxon",
      "Alex James",
      "Dave Rowntree",
    ]);
    expect(unnamed(f)).toEqual([]);
    expect(unnamed(readArtistFacts(saved("Q485820")))).toEqual([
      "Q84",
      "Q272069",
      "Q335184",
      "Q1138490",
      "Q1190550",
    ]);
  });

  it("reads a person: born and where, died, and no band's facts", () => {
    const person: WdEntity = {
      claims: {
        P31: [item("Q5")] as never,
        P569: [time("+1968-03-23T00:00:00Z", 11)] as never,
        P19: [item("Q84")] as never,
        P570: [time("+2020-00-00T00:00:00Z", 9)] as never,
        P527: [item("Q1")] as never,
        P3283: [
          { mainsnak: { snaktype: "value", datavalue: { value: "SomeArtist" } }, rank: "normal" },
        ] as never,
      },
    };
    const f = readArtistFacts(person);
    expect(f.kind).toBe("person");
    expect(f.born).toEqual({ year: 1968, month: 3, day: 23 });
    expect(f.died).toEqual({ year: 2020, month: null, day: null });
    expect(f.birthplace?.id).toBe("Q84");
    expect(f.members).toEqual([]);
    expect(f.bandcamp).toBe("https://someartist.bandcamp.com");
  });

  it("leaves out a member the entry marks as having left", () => {
    const left = {
      ...item("Q272069"),
      qualifiers: {
        P582: [
          {
            snaktype: "value",
            datavalue: { value: { time: "+2003-00-00T00:00:00Z", precision: 9 } },
          },
        ],
      },
    };
    const f = readArtistFacts(edited(saved("Q485820"), "P527", [left, item("Q335184")]));
    expect(f.members.map((m) => m.id)).toEqual(["Q335184"]);
  });

  it("shows nothing for a fact the entry doesn't hold, or holds as unknown", () => {
    const blur = saved("Q485820");
    const bare = edited(
      edited(edited(blur, "P571", []), "P740", [{ mainsnak: { snaktype: "somevalue" } }]),
      "P856",
      [],
    );
    const f = readArtistFacts(bare);
    expect(f.formed).toBeNull();
    expect(f.formedIn).toBeNull();
    expect(f.website).toBeNull();
    // members alone still say band
    expect(f.kind).toBe("group");
    expect(readArtistFacts({}).kind).toBeNull();
  });
});

describe("Wikidata's ranks and precision", () => {
  it("leaves out a deprecated statement and prefers a preferred one", () => {
    const blur = saved("Q485820");
    const f = readArtistFacts(
      edited(blur, "P571", [
        time("+1989-00-00T00:00:00Z", 9, "deprecated"),
        time("+1990-00-00T00:00:00Z", 9),
        time("+1988-00-00T00:00:00Z", 9, "preferred"),
      ]),
    );
    expect(f.formed?.year).toBe(1988);
    const g = readArtistFacts(
      edited(blur, "P571", [
        time("+1989-00-00T00:00:00Z", 9, "deprecated"),
        time("+1990-00-00T00:00:00Z", 9),
      ]),
    );
    expect(g.formed?.year).toBe(1990);
  });

  it("reads a date only to its precision, and a decade or a BCE date as none", () => {
    expect(dateOf({ time: "+1997-04-07T00:00:00Z", precision: 11 })).toEqual({
      year: 1997,
      month: 4,
      day: 7,
    });
    expect(dateOf({ time: "+1997-04-07T00:00:00Z", precision: 10 })).toEqual({
      year: 1997,
      month: 4,
      day: null,
    });
    expect(dateOf({ time: "+1997-04-07T00:00:00Z", precision: 9 })).toEqual({
      year: 1997,
      month: null,
      day: null,
    });
    expect(dateOf({ time: "+1990-00-00T00:00:00Z", precision: 8 })).toBeNull();
    expect(dateOf({ time: "-0500-00-00T00:00:00Z", precision: 9 })).toBeNull();
    expect(dateOf("1997")).toBeNull();
  });

  it("takes the earliest of several release dates, not the first listed", () => {
    const f = readSongFacts(
      edited(saved("Q85357"), "P577", [
        time("+1997-04-07T00:00:00Z", 11),
        time("+1997-01-29T00:00:00Z", 11),
        time("+1998-00-00T00:00:00Z", 9),
      ]),
    );
    expect(f.released).toEqual({ year: 1997, month: 1, day: 29 });
  });

  it("takes a merged entry's answer under the id it was merged into", () => {
    const body = { entities: { Q2: { id: "Q2", claims: {} } } };
    expect(entityIn(body, "Q1")?.id).toBe("Q2");
    expect(entityIn({ entities: {} }, "Q1")).toBeNull();
  });
});

describe("an album's entry", () => {
  it("reads its date, its label and its neighbors from its series", () => {
    const f = withNames(readAlbumFacts(saved("Q785415")), NAMES);
    expect(f.released).toEqual({ year: 2000, month: 10, day: 30 });
    expect(f.labels).toEqual([{ id: "Q5465369", name: "Food Records" }]);
    expect(f.follows).toEqual({
      id: "Q2706610",
      name: "The 10 Year Limited Edition Anniversary Box Set",
    });
    expect(f.followedBy).toEqual({ id: "Q889228", name: "Think Tank" });
  });

  it("falls back to its own follows and followed by, and has none without either", () => {
    const album = saved("Q785415");
    const own = edited(edited(edited(album, "P361", []), "P155", [item("Q10")]), "P156", [
      item("Q11"),
    ]);
    const f = readAlbumFacts(own);
    expect([f.follows?.id, f.followedBy?.id]).toEqual(["Q10", "Q11"]);
    const none = readAlbumFacts(edited(album, "P361", []));
    expect([none.follows, none.followedBy]).toEqual([null, null]);
  });
});

describe("a song's entry", () => {
  it("reads its video, its date and the album it was a single from", () => {
    const f = withNames(readSongFacts(saved("Q85357")), NAMES);
    // the video's qualifiers: its title, its views, its upload date and its length
    expect(f.videos).toEqual([{ id: "SSbBvKaM6sk", secs: 123, preferred: false }]);
    expect(f.released).toEqual({ year: 1997, month: 4, day: 7 });
    expect(f.album).toEqual({ id: "Q548770", name: "Blur" });
  });

  it("keeps every video not deprecated, marks the preferred one, and reads a length", () => {
    const video = (id: string, rank: string, secs?: [string, string]): object => ({
      mainsnak: { snaktype: "value", datavalue: { value: id } },
      rank,
      ...(secs
        ? {
            qualifiers: {
              P2047: [
                {
                  snaktype: "value",
                  datavalue: {
                    value: { amount: secs[0], unit: `http://www.wikidata.org/entity/${secs[1]}` },
                  },
                },
              ],
            },
          }
        : {}),
    });
    const f = readSongFacts(
      edited(saved("Q85357"), "P1651", [
        video("aaaaaaaaaaa", "deprecated"),
        video("bbbbbbbbbbb", "normal", ["+123", "Q11574"]),
        video("ccccccccccc", "preferred", ["+2", "Q7727"]),
      ]),
    );
    expect(f.videos).toEqual([
      { id: "bbbbbbbbbbb", secs: 123, preferred: false },
      { id: "ccccccccccc", secs: 120, preferred: true },
    ]);
  });
});
