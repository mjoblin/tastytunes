import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtistInfo, BandMember, MbArtistFacts } from "@shared/model";
import { membersIn } from "./bandArticle";
import {
  articleSays,
  closedWith,
  factsFilled,
  fillLineup as fill,
  rolesFilled,
  shownEnd,
  whoIsWho,
  wikidataSays,
} from "./bandLineup";
import { bandPeopleIn, type ArticlePerson, type BandPerson } from "./bandSources";

// The years a band's lineup lacks, filled from Wikidata: its own answers (2026-12-29) for Crowded
// House, whose singer and bassist MusicBrainz lists without years and whose keyboardist it leaves
// out; Duran Duran, two of whom left and came back; and R.E.M., whose manager and lawyer Wikidata
// counts among its members.
const people = (band: string): BandPerson[] =>
  bandPeopleIn(
    JSON.parse(
      readFileSync(join(__dirname, "__fixtures__", "wikidata", `band-${band}.json`), "utf8"),
    ),
  );
const fillLineup = (
  lineup: readonly BandMember[],
  band: readonly BandPerson[],
  bandEnd: string | null = null,
): BandMember[] => fill(lineup, wikidataSays(band), bandEnd);
const stint = (
  name: string,
  id: string,
  begin: string | null,
  end: string | null,
  over: Partial<BandMember> = {},
): BandMember => ({
  name,
  id,
  begin,
  end,
  ended: end != null,
  roles: [],
  additional: false,
  credit: null,
  supporting: false,
  ...over,
});
const years = (list: readonly BandMember[]): Array<[string, string | null, string | null]> =>
  list.map((m) => [m.name, m.begin, m.end]);

// as MusicBrainz lists them
const crowded = [
  stint("Tim Finn", "380221b2-54de-4801-b256-6a0f28e28d6f", "1990", "1991"),
  stint("Peter Jones", "33ed76d6-762a-4e0b-af9d-cb795f565e45", "1994", "1996"),
  stint("Elroy", "36b88fb6-7c8b-4010-8ca5-54e04eded1a1", null, null, { roles: ["guitar"] }),
  stint("Liam Finn", "842e1b63-9a2f-4964-801c-8bb9326585f9", null, null, { roles: ["guitar"] }),
  stint("Neil Finn", "3b7c93ab-40a5-4745-ab6b-eaafed2308bb", null, null),
  stint("Nick Seymour", "294b8b6f-c8cd-482b-9535-8123de5b6f5b", null, null),
  stint("Paul Hester", "eb668359-d335-427e-8a64-f317454714b5", null, "1994"),
];
const duran = [
  stint("John Taylor", "11433f50-a7da-4dc2-8ca8-84b5d160e20e", "2001", null),
  stint("Roger Taylor", "f2b7fc94-1e8d-4f4d-9a3f-620c1a5ac564", "2001", null),
  stint("John Taylor", "11433f50-a7da-4dc2-8ca8-84b5d160e20e", null, "1997"),
  stint("Nick Rhodes", "72935855-cfc9-4e02-a6cc-249fc9d09044", null, null),
  stint("Roger Taylor", "f2b7fc94-1e8d-4f4d-9a3f-620c1a5ac564", null, "1985"),
  stint("Simon Le Bon", "c53f2749-4c19-48fa-b99b-5f4c11297b2c", null, null),
  stint("Stephen Duffy", "a0580131-73f3-49c8-aac5-2c478f64a363", null, "1979"),
];

describe("the years a band's lineup lacks", () => {
  it("pairs the years of someone who left and came back, whose one entry gives every start with every end", () => {
    const of = (name: string): unknown =>
      people("duran-duran").find((p) => p.name === name)?.years ?? null;
    expect(of("Andy Taylor")).toEqual([
      { begin: "1980", end: "1986" },
      { begin: "2001", end: "2006" },
    ]);
    expect(of("John Taylor")).toEqual([
      { begin: "1978", end: "1997" },
      { begin: "2001", end: null },
    ]);
    // someone MusicBrainz has twice, by both ids
    expect(people("duran-duran").find((p) => p.name === "Stephen Duffy")?.mbids).toHaveLength(2);
  });

  it("dates the members MusicBrainz doesn't, and adds a musician only Wikidata lists", () => {
    expect(years(fillLineup(crowded, people("crowded-house")))).toEqual([
      ["Neil Finn", "1985", null],
      ["Nick Seymour", "1985", null],
      ["Paul Hester", "1985", "1994"],
      // MusicBrainz's years stand, though Wikidata gives Tim Finn no end
      ["Tim Finn", "1990", "1991"],
      ["Peter Jones", "1994", "1996"],
      ["Mitchell Froom", "2020", null],
      // no one dates these two: they stay as they were
      ["Elroy", null, null],
      ["Liam Finn", null, null],
    ]);
    const filled = fillLineup(crowded, people("crowded-house"));
    expect(filled.find((m) => m.name === "Paul Hester")?.ended).toBe(true);
    expect(filled.find((m) => m.name === "Mitchell Froom")).toMatchObject({
      id: "0af28ac4-6fcf-402d-a188-50c6b910e0bf",
      ended: false,
      additional: false,
    });
  });

  it("gives an earlier stint its beginning, keeping MusicBrainz's end and the later stint as it is", () => {
    expect(
      years(fillLineup(duran, people("duran-duran"))).filter(
        ([n]) => !/Andy|Warren|Sterling/.test(n),
      ),
    ).toEqual([
      ["John Taylor", "1978", "1997"],
      ["Nick Rhodes", "1978", null],
      ["Stephen Duffy", "1978", "1979"],
      ["Roger Taylor", "1979", "1985"],
      ["Simon Le Bon", "1980", null],
      ["John Taylor", "2001", null],
      ["Roger Taylor", "2001", null],
    ]);
  });

  it("leaves out a band's manager and lawyer, whom its entry lists among the members", () => {
    const rem = [
      stint("Michael Stipe", "905a8f9b-03dc-4f47-b9bb-ecce7ea13ab1", "1980", "2011-09-21"),
    ];
    const names = fillLineup(rem, people("rem"), "2011-09-21").map((m) => m.name);
    expect(names).toContain("Bill Berry");
    expect(names).not.toContain("Jefferson Holt");
    expect(names).not.toContain("Bertis Downs IV");
  });

  it("adds no one from their own entry alone, nor a member MusicBrainz has by another id", () => {
    const person = (over: Partial<BandPerson>): BandPerson => ({
      name: "Someone",
      mbids: ["s1"],
      plays: true,
      instruments: [],
      listed: true,
      years: [{ begin: "1990", end: null }],
      ...over,
    });
    const band = [stint("Ann", "a1", "1980", null)];
    const names = (p: BandPerson): string[] => fillLineup(band, [p]).map((m) => m.name);
    expect(names(person({}))).toEqual(["Ann", "Someone"]);
    expect(names(person({ listed: false }))).toEqual(["Ann"]);
    expect(names(person({ mbids: [] }))).toEqual(["Ann"]);
    expect(names(person({ years: [] }))).toEqual(["Ann"]);
    expect(names(person({ name: "ann" }))).toEqual(["Ann"]);
  });

  it("closes a stint it fills with a band that is over, and never dates a touring player", () => {
    const person = (name: string, id: string): BandPerson => ({
      name,
      mbids: [id],
      plays: true,
      instruments: [],
      listed: true,
      years: [{ begin: "1982", end: null }],
    });
    const lineup = [
      stint("Bo", "b1", null, null),
      stint("Cy", "c1", null, null, { additional: true, supporting: true }),
    ];
    const filled = fillLineup(lineup, [person("Bo", "b1"), person("Cy", "c1")], "1987");
    expect(years(filled)).toEqual([
      ["Bo", "1982", "1987"],
      ["Cy", null, null],
    ]);
    expect(filled[0].ended).toBe(true);
  });

  it("brings the current members with it: who joined, not who left", () => {
    const facts: MbArtistFacts = {
      kind: "group",
      begin: "1985",
      end: null,
      beginArea: null,
      members: ["Elroy", "Liam Finn", "Neil Finn", "Nick Seymour"],
      lineup: crowded,
      website: null,
      bandcamp: null,
    };
    expect(factsFilled(facts, people("crowded-house"), [], null).members).toEqual([
      "Elroy",
      "Liam Finn",
      "Neil Finn",
      "Nick Seymour",
      "Mitchell Froom",
    ]);
    // a band no one is in now keeps the members it had
    const over = [stint("Ann", "a1", "1980", "1987"), stint("Bo", "b1", "1980", "1987")];
    expect(
      factsFilled({ ...facts, members: ["Ann", "Bo"], lineup: over }, [], [], null).members,
    ).toEqual(["Ann", "Bo"]);
  });
});

// The band's Wikipedia article, by its own members section, against what MusicBrainz has of James
// (a guitarist who left in 2015 still in it) and Fat Freddy's Drop (everyone by their stage name).
describe("what a band's article fills", () => {
  const article = (band: string, ids: Record<string, string> = {}): ArticlePerson[] =>
    membersIn(
      readFileSync(join(__dirname, "__fixtures__", "wikipedia", `${band}.wikitext`), "utf8"),
    ).map((m) => ({ ...m, mbids: ids[m.article ?? ""] ? [ids[m.article ?? ""]] : [] }));
  const someone = (name: string, over: Partial<ArticlePerson> = {}): ArticlePerson => ({
    name,
    article: null,
    aliases: [],
    roles: ["guitar"],
    stints: [{ begin: "1990", end: null, roles: ["guitar"] }],
    current: null,
    mbids: [],
    ...over,
  });
  const names = (list: readonly BandMember[]): string[] => list.map((m) => m.name);

  it("ends the bar of someone who left, with the breaks between, keeping MusicBrainz's beginning", () => {
    const james = [
      stint("Larry Gott", "g1", "1984", null),
      stint("Tim Booth", "b1", "1981", null),
      stint("Adrian Oxaal", "o1", "1996", "2006"),
    ];
    const filled = fill(james, articleSays(article("james"), james));
    expect(years(filled).filter(([n]) => n === "Larry Gott")).toEqual([
      ["Larry Gott", "1984", "1995"],
      ["Larry Gott", "2001", "2001"],
      ["Larry Gott", "2007", "2015"],
    ]);
    // someone in it still is left as MusicBrainz has them, breaks and all
    expect(years(filled)).toContainEqual(["Tim Booth", "1981", null]);
    // one who came back is in it again
    expect(years(filled).filter(([n]) => n === "Adrian Oxaal")).toEqual([
      ["Adrian Oxaal", "1996", "2006"],
      ["Adrian Oxaal", "2015", null],
    ]);
  });

  it("knows a member by id, by either name, or by one spelled a little differently that can be no one else", () => {
    const band = [
      stint("Joe Dukie", "d1", null, null),
      stint("Ho Pepa", "p1", null, null),
      stint("Jetlag Johnson", "j1", null, null),
    ];
    const who = [...whoIsWho(band, article("fat-freddys-drop"))].map(([p, m]) => [p.name, m.name]);
    expect(who).toEqual([
      ["Dallas Tamaira", "Joe Dukie"],
      ["Joe Lindsay", "Ho Pepa"],
      ["Tehimana Kerr", "Jetlag Johnson"],
    ]);
    const matched = (mb: string[], theirs: string[]): string[] =>
      [
        ...whoIsWho(
          mb.map((n) => stint(n, n, null, null)),
          theirs.map((n) => someone(n)),
        ),
      ].map(([p, m]) => `${p.name}=${m.name}`);
    expect(matched(["Steve Edmondson"], ["Stephen Edmondson"])).toHaveLength(1);
    expect(matched(["Elroy"], ["Elroy Finn", "Liam Finn"])).toEqual(["Elroy Finn=Elroy"]);
    // two it could be: neither
    expect(matched(["John Young"], ["Jack Young", "James Young"])).toEqual([]);
    expect(matched(["Guido Zima"], ["Guido Montanarini"])).toEqual([]);
  });

  it("adds someone it is sure of alone: by id, or when everyone MusicBrainz lists is found there", () => {
    const band = [stint("Ann Lee", "a1", "1985", null)];
    const added = (...theirs: ArticlePerson[]): string[] =>
      names(fill(band, articleSays(theirs, band))).filter((n) => n !== "Ann Lee");
    expect(added(someone("Bo Cole", { mbids: ["b1"] }))).toEqual(["Bo Cole"]);
    // Ann isn't in this list, so Bo may be her by another name
    expect(added(someone("Bo Cole"))).toEqual([]);
    expect(added(someone("Ann Lee"), someone("Bo Cole"))).toEqual(["Bo Cole"]);
    expect(added(someone("Ann Lee"), someone("A Group of Nameless Ghouls"))).toEqual([]);
    // no years among people who have them: beside the band
    expect(added(someone("Ann Lee"), someone("Bo Cole", { stints: [] }))).toEqual([]);
    expect(added(someone("Ann Lee", { stints: [] }), someone("Bo Cole", { stints: [] }))).toEqual([
      "Bo Cole",
    ]);
    const [, bo] = fill(band, articleSays([someone("Ann Lee"), someone("Bo Cole")], band));
    expect(bo).toMatchObject({ id: null, begin: "1990", end: null, ended: false });
    // a band MusicBrainz lists no one of has the article's list
    expect(new Set(names(fill([], articleSays(article("james"), [])))).size).toBe(13);
  });

  it("says what a member plays where MusicBrainz doesn't, the main instrument the article's first", () => {
    const band = [
      stint("Ann Lee", "a1", "1985", null),
      stint("Bo Cole", "b1", "1985", null, { roles: ["bass guitar"] }),
      stint("Bo Cole", "b1", "1980", "1982"),
    ];
    const played = (p: Partial<ArticlePerson>): string[] =>
      rolesFilled(band, articleSays([someone("Ann Lee", p), someone("Bo Cole")], band))[0].roles;
    // drums would have been drawn as what she is in the band for
    expect(played({ roles: ["keyboards", "electronic percussion", "background vocals"] })).toEqual([
      "keyboards",
      "background vocals",
    ]);
    const sang = (roles: string[]) => [{ begin: "1990", end: null, roles }];
    const both = ["guitar", "lead vocals"];
    expect(played({ roles: both, stints: sang(both) })).toEqual(both);
    expect(
      played({ roles: both, stints: [...sang(["guitar"]), ...sang(["lead vocals"])] }),
    ).toEqual(["guitar"]);
    // MusicBrainz's own stand, and speak for a stint it says nothing of
    const filled = rolesFilled(band, articleSays([someone("Bo Cole")], band));
    expect(filled.map((m) => m.roles)).toEqual([[], ["bass guitar"], ["bass guitar"]]);
  });

  it("takes Wikidata's instruments only where they are of one kind", () => {
    const plays = (...instruments: string[]): string[] =>
      wikidataSays([
        { name: "Ann", mbids: ["a1"], plays: true, instruments, listed: true, years: [] },
      ])[0].roles;
    expect(plays("bass guitar", "electric bass guitar")).toEqual([
      "bass guitar",
      "electric bass guitar",
    ]);
    expect(plays("voice")).toEqual(["vocals"]);
    expect(plays("voice", "piano")).toEqual([]);
  });

  it("has Wikidata's month where both name the year", () => {
    const band = [stint("Ann Lee", "a1", null, null)];
    const wikidata: BandPerson = {
      name: "Ann Lee",
      mbids: ["a1"],
      plays: true,
      instruments: [],
      listed: true,
      years: [{ begin: "1990-03", end: "1994-05-01" }],
    };
    const theirs = someone("Ann Lee", { stints: [{ begin: "1990", end: "1995", roles: [] }] });
    expect(years(fill(band, articleSays([theirs], band, [wikidata])))).toEqual([
      ["Ann Lee", "1990-03", "1995"],
    ]);
  });

  it("ends every bar with the band, at the year its facts line shows", () => {
    const band = [
      stint("Ann", "a1", "1965", null),
      stint("Bo", "b1", "1968", "1985"),
      stint("Cy", "c1", "2022", null),
    ];
    expect(years(closedWith(band, "2014"))).toEqual([
      ["Ann", "1965", "2014"],
      ["Bo", "1968", "1985"],
      // after its end: a reunion its dates leave out
      ["Cy", "2022", null],
    ]);
    expect(years(closedWith(band, null))).toEqual(years(band));
    const over = (end: string | null, summary: string | null): string | null =>
      shownEnd({ ...lookedAt(null), summary, musicbrainzFacts: { ...groupFacts, end } });
    expect(over("2014-11-07", null)).toBe("2014-11-07");
    expect(over("2014-11-07", "They disbanded in 2014.")).toBe("2014-11-07");
    expect(over("2014", "They disbanded in 2011.")).toBeNull();
    expect(over(null, "They disbanded in 2011.")).toBeNull();
  });
});

const groupFacts: MbArtistFacts = {
  kind: "group",
  begin: "1985",
  end: null,
  beginArea: null,
  members: [],
  lineup: crowded,
  website: null,
  bandcamp: null,
};
/** Crowded House as MusicBrainz has them, with this entry in Wikidata. */
const lookedAt = (wikidata: string | null, kind: "group" | "person" = "group"): ArtistInfo => ({
  name: "Crowded House",
  summary: null,
  wikipediaUrl: null,
  musicbrainzUrl: null,
  wikidata,
  musicbrainzFacts: { ...groupFacts, kind },
});

describe("a band's answer as someone looks", () => {
  let asked: string[] = [];
  let answer: () => Promise<unknown>;
  beforeEach(() => {
    asked = [];
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
    vi.stubGlobal("fetch", (url: string) => {
      asked.push(String(url));
      return answer();
    });
    return () => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    };
  });
  const info = lookedAt;
  const body = JSON.parse(
    readFileSync(join(__dirname, "__fixtures__", "wikidata", "band-crowded-house.json"), "utf8"),
  ) as unknown;
  const ok = (): Promise<unknown> =>
    Promise.resolve({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: () => Promise.resolve(body),
    });
  const neil = (a: ArtistInfo): string | null | undefined =>
    a.musicbrainzFacts?.lineup?.find((m) => m.name === "Neil Finn")?.begin;

  it("asks once a band and keeps it, again on a refresh, and never for a person or without an entry", async () => {
    const { withBandLineup } = await import("./bandLineup");
    answer = ok;
    const held = info("Q900001");
    expect(neil(await withBandLineup(held))).toBe("1985");
    // what was handed in is untouched: the kept answer stays MusicBrainz's
    expect(neil(held)).toBeNull();
    expect(neil(await withBandLineup(held))).toBe("1985");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("Q900001");
    const again = withBandLineup(held, true);
    await vi.advanceTimersByTimeAsync(500);
    await again;
    expect(asked).toHaveLength(2);
    await withBandLineup(info(null));
    await withBandLineup(info("Q900002", "person"));
    expect(asked).toHaveLength(2);
  });

  it("shows the lineup as it was when Wikidata fails or is slow, and has it on the next look", async () => {
    const { withBandLineup } = await import("./bandLineup");
    answer = () => Promise.reject(new Error("away"));
    expect(neil(await withBandLineup(info("Q900003")))).toBeNull();
    let land: (v: unknown) => void = () => {};
    answer = () => new Promise((resolve) => (land = resolve));
    const slow = withBandLineup(info("Q900004"));
    await vi.advanceTimersByTimeAsync(2_100);
    expect(neil(await slow)).toBeNull();
    land(await ok());
    await vi.advanceTimersByTimeAsync(0);
    const before = asked.length;
    expect(neil(await withBandLineup(info("Q900004")))).toBe("1985");
    expect(asked).toHaveLength(before);
  });

  it("reads the band's article and its separate list, whose people it asks Wikidata for by title, and keeps the three", async () => {
    const { withBandLineup } = await import("./bandLineup");
    const text = (name: string): string =>
      readFileSync(join(__dirname, "__fixtures__", "wikipedia", `${name}.wikitext`), "utf8");
    const says = (said: unknown): Promise<unknown> =>
      Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: () => Promise.resolve(said),
      });
    const page = (content: string): unknown => ({
      query: { pages: [{ revisions: [{ slots: { main: { content } } }] }] },
    });
    vi.stubGlobal("fetch", (url: string) => {
      const u = decodeURIComponent(String(url));
      asked.push(u);
      if (u.includes("titles=List of the Cure band members"))
        return says(page(text("list-of-the-cure-band-members")));
      if (u.includes("titles=The_Cure")) return says(page(text("the-cure")));
      const row = {
        t: { value: "Reeves Gabrels" },
        mbid: { value: "b1198796-0000-4000-8000-000000000001" },
      };
      return says({ results: { bindings: u.includes("VALUES ?t") ? [row] : [] } });
    });
    const cure: ArtistInfo = {
      ...lookedAt(null),
      wikipediaUrl: "https://en.wikipedia.org/wiki/The_Cure",
      musicbrainzFacts: {
        ...groupFacts,
        members: ["Robert Smith"],
        lineup: [
          stint("Robert Smith", "s1", "1976", null, { roles: ["lead vocals"] }),
          stint("Lol Tolhurst", "t1", "1977", "1989"),
          stint("Someone Else", "e1", "1979", "1980"),
        ],
      },
    };
    const facts = (await withBandLineup(cure)).musicbrainzFacts;
    expect(facts?.members).toEqual(["Robert Smith", "Reeves Gabrels"]);
    expect(facts?.lineup?.find((m) => m.name === "Reeves Gabrels")).toMatchObject({
      id: "b1198796-0000-4000-8000-000000000001",
      begin: "2012",
      roles: ["guitar"],
    });
    // from the separate list alone; no one it can't be sure of is added
    expect(facts?.lineup?.find((m) => m.name === "Lol Tolhurst")?.roles[0]).toBe("drums");
    expect(sorted(facts?.lineup)).toEqual([
      "Lol Tolhurst",
      "Reeves Gabrels",
      "Robert Smith",
      "Someone Else",
    ]);
    expect(asked).toHaveLength(3);
    await withBandLineup(cure);
    expect(asked).toHaveLength(3);
  });

  it("shows a kept answer past its month at once, and asks again behind it", async () => {
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const { withBandLineup } = await import("./bandLineup");
    answer = ok;
    await withBandLineup(info("Q900005"));
    vi.setSystemTime(new Date("2026-02-15T00:00:00Z"));
    answer = () => new Promise(() => {});
    expect(neil(await withBandLineup(info("Q900005")))).toBe("1985");
    await vi.advanceTimersByTimeAsync(500);
    expect(asked).toHaveLength(2);
  });
});
const sorted = (list: readonly BandMember[] | undefined): string[] =>
  (list ?? []).map((m) => m.name).sort();
