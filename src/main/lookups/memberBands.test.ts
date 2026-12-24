import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { BandMember } from "@shared/model";
import {
  bandsIn,
  memberBands,
  MEMBERS_ASKED,
  membersToAsk,
  type BandOfMembers,
} from "./memberBands";
import type { Fetched } from "./mb";

// The other bands of a band's members, and a person's own: MusicBrainz's membership links read from
// the person's side, a request a member, each band once with every member who links it.
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const member = (n: number, over: Partial<BandMember> = {}): BandMember => ({
  name: `Member ${n}`,
  id: id(n),
  begin: null,
  end: null,
  ended: false,
  roles: [],
  additional: false,
  supporting: false,
  credit: null,
  ...over,
});
const inBand = (n: number, direction = "forward", type = "member of band") => ({
  type,
  direction,
  artist: { id: id(n), name: `Band ${n}` },
});
const sameOrder = (l: BandOfMembers[]) => Promise.resolve(l);

describe("the bands around an artist", () => {
  it("are a real person's bands, each once, never one they only played for or guested in", () => {
    const body = JSON.parse(
      readFileSync(
        join(__dirname, "__fixtures__", "musicbrainz-artist-dave-grohl-bands.json"),
        "utf8",
      ),
    ) as unknown;
    const names = bandsIn(body).map((b) => b.name);
    expect(names).toEqual(expect.arrayContaining(["Nirvana", "Foo Fighters", "Scream", "Probot"]));
    expect(names.filter((n) => n === "Queens of the Stone Age")).toHaveLength(1);
    expect(names).not.toContain("Witchypoo");
    // entered as an additional member, as a lineup would set apart
    expect(names).not.toContain("Tenacious D");
  });

  it("asks about the current members first, each once, never a touring player or one with no id", () => {
    const lineup = [
      member(1, { ended: true }),
      member(2),
      member(2, { begin: "1999" }),
      member(3, { additional: true }),
      member(4, { supporting: true }),
      member(5, { id: null }),
      ...Array.from({ length: 20 }, (_, i) => member(20 + i, { ended: true })),
    ];
    const asked = membersToAsk(lineup).map((m) => m.id);
    expect(asked.slice(0, 2)).toEqual([id(2), id(1)]);
    expect(asked).toHaveLength(MEMBERS_ASKED);
    expect(asked).not.toContain(id(3));
    expect(asked).not.toContain(id(4));
  });

  it("names every member who links a band, never the band itself, and leaves out one who didn't answer", async () => {
    const answers: Record<string, Fetched> = {
      [id(1)]: { kind: "ok", body: { relations: [inBand(50), inBand(60), inBand(70)] } },
      [id(2)]: { kind: "ok", body: { relations: [inBand(50), inBand(60)] } },
      [id(6)]: { kind: "error" },
    };
    const ask = (url: string): Promise<Fetched> =>
      Promise.resolve(answers[/artist\/([0-9a-f-]+)/.exec(url)![1]]);
    const facts = { kind: "group" as const, lineup: [member(1), member(2), member(6)] };
    expect(await memberBands(id(50), facts, ask, sameOrder)).toEqual([
      { name: "Band 60", mbid: id(60), members: ["Member 1", "Member 2"] },
      { name: "Band 70", mbid: id(70), members: ["Member 1"] },
    ]);
    const silent = { kind: "group" as const, lineup: [member(6)] };
    expect(await memberBands(id(50), silent, ask, sameOrder)).toBeNull();
  });

  it("are a person's own by their id, no one named on them, and nothing for an artist who is neither", async () => {
    let asked = 0;
    const ask = (): Promise<Fetched> => {
      asked++;
      return Promise.resolve({ kind: "ok", body: { relations: [inBand(80)] } });
    };
    const person = { kind: "person" as const, lineup: [] };
    expect(await memberBands(id(9), person, ask, sameOrder)).toEqual([
      { name: "Band 80", mbid: id(80), members: [] },
    ]);
    await memberBands(id(9), person, ask, sameOrder);
    expect(asked).toBe(1);
    expect(await memberBands(id(10), { kind: null, lineup: [] }, ask, sameOrder)).toEqual([]);
    expect(asked).toBe(1);
  });
});
