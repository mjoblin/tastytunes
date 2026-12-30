import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtistInfo, BandMember, MbArtistFacts } from "@shared/model";
import { bandPeopleIn, factsFilled, fillLineup, type BandPerson } from "./bandYears";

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
    expect(factsFilled(facts, people("crowded-house")).members).toEqual([
      "Elroy",
      "Liam Finn",
      "Neil Finn",
      "Nick Seymour",
      "Mitchell Froom",
    ]);
    // a band no one is in now keeps the members it had
    const over = [stint("Ann", "a1", "1980", "1987"), stint("Bo", "b1", "1980", "1987")];
    expect(factsFilled({ ...facts, members: ["Ann", "Bo"], lineup: over }, []).members).toEqual([
      "Ann",
      "Bo",
    ]);
  });
});

describe("a band's answer as someone looks", () => {
  let asked: string[] = [];
  let answer: () => Promise<unknown>;
  beforeEach(() => {
    asked = [];
    vi.resetModules();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.stubGlobal("fetch", (url: string) => {
      asked.push(String(url));
      return answer();
    });
    return () => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    };
  });
  const info = (wikidata: string | null, kind: "group" | "person" = "group"): ArtistInfo => ({
    name: "Crowded House",
    summary: null,
    wikipediaUrl: null,
    musicbrainzUrl: null,
    wikidata,
    musicbrainzFacts: {
      kind,
      begin: "1985",
      end: null,
      beginArea: null,
      members: [],
      lineup: crowded,
      website: null,
      bandcamp: null,
    },
  });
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
    const { withBandYears } = await import("./bandYears");
    answer = ok;
    const held = info("Q900001");
    expect(neil(await withBandYears(held))).toBe("1985");
    // what was handed in is untouched: the kept answer stays MusicBrainz's
    expect(neil(held)).toBeNull();
    expect(neil(await withBandYears(held))).toBe("1985");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("Q900001");
    await withBandYears(held, true);
    expect(asked).toHaveLength(2);
    await withBandYears(info(null));
    await withBandYears(info("Q900002", "person"));
    expect(asked).toHaveLength(2);
  });

  it("shows the lineup as it was when Wikidata fails or is slow, and has it on the next look", async () => {
    const { withBandYears } = await import("./bandYears");
    answer = () => Promise.reject(new Error("away"));
    expect(neil(await withBandYears(info("Q900003")))).toBeNull();
    let land: (v: unknown) => void = () => {};
    answer = () => new Promise((resolve) => (land = resolve));
    const slow = withBandYears(info("Q900004"));
    await vi.advanceTimersByTimeAsync(2_100);
    expect(neil(await slow)).toBeNull();
    land(await ok());
    await vi.advanceTimersByTimeAsync(0);
    const before = asked.length;
    expect(neil(await withBandYears(info("Q900004")))).toBe("1985");
    expect(asked).toHaveLength(before);
  });
});
