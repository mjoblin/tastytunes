import { describe, expect, it } from "vitest";
import type { BandMember } from "@shared/model";
import { byInstrument, byMember, memberTip, rolesOf } from "./bandLayout";

const NOW = 2026.9;
const stint = (
  name: string,
  begin: string,
  end: string | null,
  roles: string[],
  credit: string | null = null,
): BandMember => ({
  name,
  id: `id-${name}`,
  begin,
  end,
  ended: end != null,
  roles,
  additional: false,
  credit,
});

// Ghost's singer as MusicBrainz lists him: six stints in turn, a year each end, each credited
// under a persona
const singer = [
  stint("Tobias Forge", "2008", "2012", ["lead vocals"], "Papa Emeritus"),
  stint("Tobias Forge", "2012", "2015", ["lead vocals"], "Papa Emeritus II"),
  stint("Tobias Forge", "2015", "2017", ["lead vocals"], "Papa Emeritus III"),
  stint("Tobias Forge", "2017", "2018", ["lead vocals"], "Papa Emeritus 0"),
  stint("Tobias Forge", "2018", "2020", ["lead vocals"], "Cardinal Copia"),
  stint("Tobias Forge", "2020", null, ["lead vocals"], "Papa Emeritus IV"),
];

describe("the band chart's rows", () => {
  it("gives a person credited under several names a row a name, each meeting the next", () => {
    const rows = byMember(singer, NOW);
    expect(rows.map((r) => r.label)).toEqual([
      "Papa Emeritus",
      "Papa Emeritus II",
      "Papa Emeritus III",
      "Papa Emeritus 0",
      "Cardinal Copia",
      "Papa Emeritus IV",
    ]);
    expect(rows.every((r) => r.lanes.length === 1)).toBe(true);
    const spans = rows.map((r) => r.lanes[0][0]);
    // a year alone at both ends of a hand-off: they meet in the middle of it
    expect([spans[0].b, spans[0].e, spans[1].b]).toEqual([2008, 2012.5, 2012.5]);
    for (let i = 1; i < spans.length; i++) expect(spans[i].b).toBe(spans[i - 1].e);
    expect(spans[5].e).toBe(NOW);
  });

  it("draws the personas in turn on one lane by instrument, each under its name", () => {
    const [vocals] = byInstrument(singer, NOW);
    expect(vocals.label).toBe("Vocals");
    expect(vocals.lanes).toHaveLength(1);
    expect(vocals.lanes[0].map((s) => s.name)).toEqual([
      "Papa Emeritus",
      "Papa Emeritus II",
      "Papa Emeritus III",
      "Papa Emeritus 0",
      "Cardinal Copia",
      "Papa Emeritus IV",
    ]);
  });

  it("keeps a person credited under one name alone under their own", () => {
    const rows = byMember(
      [
        stint("Tricky", "1987", "1995", ["vocals"], "Adrian Thaws"),
        stint("Tricky", "1995", "1996", ["vocals"], "Adrian Thaws"),
      ],
      NOW,
    );
    expect(rows.map((r) => r.label)).toEqual(["Tricky"]);
    expect(rows[0].lanes).toHaveLength(1);
  });

  it("keeps a person's persona rows together, where they first joined", () => {
    const rows = byMember(
      [
        stint("Ada Lane", "2008", "2010", ["lead vocals"], "Sister One"),
        stint("Dee Moss", "2009", null, ["bass"]),
        stint("Ada Lane", "2010", null, ["lead vocals"], "Sister Two"),
      ],
      NOW,
    );
    expect(rows.map((r) => r.label)).toEqual(["Sister One", "Sister Two", "Dee Moss"]);
  });

  it("puts two players of an instrument who hand over in a year on one lane, where a month either gives", () => {
    const lanes = (a: string, b: string) => {
      const [drums] = byInstrument(
        [stint("Kit One", "2008", a, ["drums"]), stint("Kit Two", b, null, ["drums"])],
        NOW,
      );
      return drums.lanes.map((ln) => ln.map((s) => [s.b, s.e]));
    };
    expect(lanes("2013", "2013")).toEqual([
      [
        [2008, 2013.5],
        [2013.5, NOW],
      ],
    ]);
    // the month the one leaving gives
    const left = 2013 + 2 / 12 + 1 / 24;
    expect(lanes("2013-03", "2013")).toEqual([
      [
        [2008, left],
        [left, NOW],
      ],
    ]);
    // the month the one joining gives
    const joined = 2013 + 8 / 12;
    expect(lanes("2013", "2013-09")).toEqual([
      [
        [2008, joined],
        [joined, NOW],
      ],
    ]);
    // months both give that overlap: they played together, two lanes
    expect(lanes("2013-09", "2013-03")).toHaveLength(2);
  });

  it("reads a bass guitar as a bass alone, and a guitar beside it as a guitar", () => {
    expect(rolesOf(stint("Ira Quill", "2008", null, ["bass guitar"]))).toEqual(["bass"]);
    expect(rolesOf(stint("Ira Quill", "2008", null, ["electric bass guitar"]))).toEqual(["bass"]);
    expect(rolesOf(stint("Ira Quill", "2008", null, ["bass guitar", "guitar"]))).toEqual([
      "bass",
      "gtr",
    ]);
    expect(rolesOf(stint("Ada Lane", "2008", null, ["guitar"]))).toEqual(["gtr"]);
  });

  it("names a persona's person in its bar's tip", () => {
    expect(memberTip(singer[1], NOW, "Papa Emeritus II")).toBe(
      "Papa Emeritus II (Tobias Forge) · lead vocals · 2012–2015",
    );
    expect(memberTip(singer[5], NOW)).toBe("Tobias Forge · lead vocals · 2020–today");
  });
});
