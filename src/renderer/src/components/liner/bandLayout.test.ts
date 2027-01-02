import { describe, expect, it } from "vitest";
import { FACT_SEP, type BandMember } from "@shared/model";
import { rolesOf } from "@shared/bandRoles";
import { byInstrument, byMember, chartYears, memberTip, undrawn, yearTicks } from "./bandLayout";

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

// Arctic Monkeys as MusicBrainz lists them: an instrument's own dates, so a person is several
// stints at once (in the lineup's order, by when each began)
const monkeys = [
  stint("Alex Turner", "2002", "2006", ["percussion"]),
  stint("Alex Turner", "2002", null, ["guitar", "lead vocals"]),
  stint("Andy Nicholson", "2002", "2006-05", ["background vocals", "bass guitar"]),
  stint("Jamie Cook", "2002", "2007", ["background vocals"]),
  stint("Jamie Cook", "2002", null, ["guitar"]),
  stint("Matt Helders", "2002", null, ["background vocals", "drums (drum set)", "percussion"]),
  stint("Alex Turner", "2006", "2009", ["keyboard"]),
  stint("Nick O'Malley", "2006-05", null, ["background vocals", "bass guitar"]),
  stint("Alex Turner", "2017", null, ["keyboard"]),
  stint("Jamie Cook", "2017", null, ["keyboard", "lap steel guitar"]),
];

/** A line of facts as it is written, the plain dots here standing for the separator. */
const facts = (line: string): string => line.replaceAll(" · ", FACT_SEP);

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
    expect(rolesOf(stint("Ira Quill", "2008", null, ["double bass"]))).toEqual(["bass"]);
    // a bass drum is a drum, and a bass clarinet no bass
    expect(rolesOf(stint("Ira Quill", "2008", null, ["bass drum"]))).toEqual(["drm"]);
    expect(rolesOf(stint("Ira Quill", "2008", null, ["bass clarinet"]))).toEqual(["other"]);
    expect(rolesOf(stint("Ira Quill", "2008", null, ["bass guitar", "guitar"]))).toEqual([
      "bass",
      "gtr",
    ]);
    expect(rolesOf(stint("Ada Lane", "2008", null, ["guitar"]))).toEqual(["gtr"]);
  });

  it("names a persona's person in its bar's tip", () => {
    expect(memberTip([singer[1]], NOW, "Papa Emeritus II")).toBe(
      facts("Papa Emeritus II (Tobias Forge) · lead vocals · 2012–2015"),
    );
    expect(memberTip([singer[5]], NOW)).toBe(facts("Tobias Forge · lead vocals · 2020–today"));
  });

  it("draws a person as one bar in each stretch's main instrument, the others stripes only where they played them", () => {
    const rows = byMember(monkeys, NOW);
    expect(rows.map((r) => r.label)).toEqual([
      "Alex Turner",
      "Andy Nicholson",
      "Jamie Cook",
      "Matt Helders",
      "Nick O'Malley",
    ]);
    const [alex, , jamie] = rows;
    // one lane each, one bar: no second row for their own instruments
    expect(alex.lanes).toHaveLength(1);
    expect(alex.lanes[0].map((bar) => [bar.key, bar.b, bar.e])).toEqual([["voc", 2002, NOW]]);
    // percussion to 2006, guitar throughout, keyboard 2006 to 2009 and from 2017, each at its
    // own height (the percussion's end and the keyboard's start meeting mid-2006)
    expect(alex.lanes[0][0].stripes.map((st) => [st.key, st.slot, st.b, st.e])).toEqual([
      ["drm", 0, 2002, 2006.5],
      ["gtr", 1, 2002, NOW],
      ["key", 2, 2006.5, 2009.5],
      ["key", 2, 2017, NOW],
    ]);
    // background vocals aren't a stripe; the lap steel is his guitar, the keyboard a stripe
    expect(jamie.lanes[0].map((bar) => [bar.key, bar.b, bar.e])).toEqual([["gtr", 2002, NOW]]);
    expect(jamie.lanes[0][0].stripes.map((st) => [st.key, st.b, st.e])).toEqual([
      ["key", 2017, NOW],
    ]);
  });

  it("makes a person a player only of their main instrument by instrument, and meets a hand-off in a month", () => {
    const rows = byInstrument(monkeys, NOW);
    const names = (label: string) =>
      rows.find((r) => r.label === label)?.lanes.map((ln) => ln.map((bar) => bar.name));
    expect(rows.map((r) => r.label)).toEqual(["Vocals", "Drums", "Bass", "Guitar"]);
    expect(names("Vocals")).toEqual([["Alex Turner"]]);
    expect(names("Drums")).toEqual([["Matt Helders"]]);
    expect(names("Guitar")).toEqual([["Jamie Cook"]]);
    // one bassist leaving in May 2006 and the next joining that May: one lane, meeting mid-May
    expect(names("Bass")).toEqual([["Andy Nicholson", "Nick O'Malley"]]);
    const [andy, nick] = rows.find((r) => r.label === "Bass")?.lanes[0] ?? [];
    expect(andy.e).toBe(nick.b);
    expect(andy.e).toBeCloseTo(2006 + 4 / 12 + 1 / 24, 10);
  });

  it("draws a touring player hatched after the band, and a drummer leaving on a day met by the next joining the day after", () => {
    // Iron Maiden as MusicBrainz lists them: one drummer's membership ending on a day and the
    // next a member from the day after, the keyboardist on tour a supporting musician
    const maiden = [
      stint("Clive Burr", "1979-12-26", "1982-12", ["drums (drum set)"]),
      stint("Nicko McBrain", "1982-12-01", "2024-12-07", ["drums (drum set)", "percussion"]),
      stint("Simon Dawson", "2024-12-08", null, ["drums (drum set)"]),
      {
        ...stint("Michael Kenney", "1988", null, ["keyboard"]),
        additional: true,
        supporting: true,
      },
    ];
    const members = byMember(maiden, NOW);
    expect(members.map((r) => [r.label, r.additional])).toEqual([
      ["Clive Burr", false],
      ["Nicko McBrain", false],
      ["Simon Dawson", false],
      ["Michael Kenney", true],
    ]);
    expect(members[3].lanes[0][0].tip).toBe(
      facts("Michael Kenney · touring · keyboard · 1988–today"),
    );
    const rows = byInstrument(maiden, NOW);
    const drums = rows.find((r) => r.label === "Drums");
    // three drummers in turn on one lane: a month's end met by a day in it, a day by the next
    expect(drums?.lanes.map((ln) => ln.map((bar) => bar.name))).toEqual([
      ["Clive Burr", "Nicko McBrain", "Simon Dawson"],
    ]);
    expect(rows.find((r) => r.label === "Keyboards")?.additional).toBe(true);
  });

  it("tells a stint within one year as that year", () => {
    const back = [
      stint("Ira Quill", "1985", "1994", ["drums"]),
      stint("Ira Quill", "2001-03", "2001-06", ["drums"]),
    ];
    expect(memberTip(back, NOW)).toBe(facts("Ira Quill · drums · 1985–1994, 2001"));
  });

  it("tells each group of instruments' own years in a tip where they differ", () => {
    expect(
      memberTip(
        monkeys.filter((m) => m.name === "Alex Turner"),
        NOW,
      ),
    ).toBe(
      facts(
        "Alex Turner · lead vocals, guitar 2002–today · percussion 2002–2006 · keyboard 2006–2009, 2017–today",
      ),
    );
  });
});

describe("a member no one dates", () => {
  const none = (name: string, over: Partial<BandMember> = {}): BandMember => ({
    ...stint(name, "", null, []),
    begin: null,
    ...over,
  });
  const band = [
    stint("Ann", "1990", null, ["guitar"]),
    // out and back: the first stint without a beginning, the person drawn by the second
    none("Ann", { end: "1988", ended: true }),
    none("Bo", { roles: ["guitar", "drums (drum set)"] }),
    none("Cy", { end: "1994", ended: true }),
    { ...none("Di", { ended: true }), begin: "1992" },
    { ...stint("Ed", "1995", "1996", []), additional: true },
    none("Fay", { additional: true, supporting: true }),
  ];

  it("has a row all the same, its years in words, the band's before the additional members'", () => {
    const rows = byMember(band, NOW);
    expect(rows.map((r) => [r.label, r.lanes.flat().length, r.undated?.said ?? null])).toEqual([
      ["Ann", 1, null],
      ["Bo", 0, "years unknown"],
      ["Cy", 0, "until 1994"],
      ["Di", 0, "from 1992"],
      ["Ed", 1, null],
      ["Fay", 0, "touring, years unknown"],
    ]);
    expect(rows[1].m?.id).toBe("id-Bo");
    expect(rows[1].undated?.tip).toBe(facts("Bo · drums, guitar · years unknown"));
    expect(rows[5].undated?.tip).toBe(facts("Fay · touring · years unknown"));
  });

  it("is on no instrument's row, and is one name where several people share it", () => {
    expect(byInstrument(band, NOW).flatMap((r) => r.lanes.flat().map((b) => b.name))).toEqual([
      "Ann",
      "Ed",
    ]);
    const ghouls = [none("Nameless Ghoul", { id: "g1" }), none("Nameless Ghoul", { id: "g2" })];
    expect(undrawn([...band, ...ghouls]).map((m) => m.name)).toEqual([
      "Bo",
      "Cy",
      "Di",
      "Fay",
      "Nameless Ghoul",
    ]);
  });
});

describe("the years the chart covers", () => {
  const undated = (name: string): BandMember => ({ ...stint(name, "", null, []), begin: null });
  const years = (over: Partial<Parameters<typeof chartYears>[0]>) =>
    chartYears({ lineup: [], albums: [2015, 2018, 2023], ended: null, now: NOW, ...over });

  it("run to today for anyone not known to be over, whoever has no dates", () => {
    expect(years({})).toEqual({ from: 2015, to: NOW });
    expect(years({ lineup: [undated("A"), undated("B")] })).toEqual({ from: 2015, to: NOW });
    // everyone with dates has left, and someone with none is still in it
    expect(years({ lineup: [stint("A", "2014", "2016", []), undated("B")] })).toEqual({
      from: 2014,
      to: NOW,
    });
  });

  it("stop with the last of what is drawn, or the year they ended, once they are over", () => {
    expect(years({ ended: { year: null } })).toEqual({ from: 2015, to: 2024.5 });
    expect(years({ albums: [1971, 1974], ended: { year: 1980 } })).toEqual({
      from: 1971,
      to: 1981,
    });
    // an album after a person's death
    expect(years({ albums: [1971, 1997], ended: { year: 1980 } })?.to).toBe(1998.5);
    // a band whose members have all left is over, whatever else is said
    const left = [stint("A", "1970", "1975", []), { ...undated("B"), ended: true }];
    expect(years({ lineup: left, albums: [1971, 1974] })).toEqual({ from: 1970, to: 1976 });
    // never past today
    expect(years({ albums: [2020, 2026], ended: { year: 2026 } })?.to).toBe(NOW);
  });

  it("hold a bar that runs to today and an album still to come", () => {
    const lineup = [stint("A", "2001", null, [])];
    expect(years({ lineup, ended: { year: 2010 } })).toEqual({ from: 2001, to: NOW });
    expect(years({ albums: [2015, 2028] })?.to).toBe(2028);
  });

  it("are none with no stint dated and fewer than two albums", () => {
    expect(years({ albums: [2015] })).toBeNull();
    expect(years({ albums: [], lineup: [undated("A")] })).toBeNull();
    expect(years({ albums: [], lineup: [stint("A", "2001", null, [])] })).not.toBeNull();
  });
});

describe("the years named along the bottom", () => {
  const named = (from: number, to: number, width: number): number[] =>
    yearTicks(from, to, width).flatMap((t) => (t.labeled ? [t.year] : []));

  it("are as many as there is room for", () => {
    expect(named(2015, 2024.5, 600)).toEqual([
      2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024,
    ]);
    expect(named(2015, 2024.5, 300)).toEqual([2016, 2018, 2020, 2022, 2024]);
    expect(named(2015, 2024.5, 150)).toEqual([2015, 2020]);
    expect(named(1976, 2027, 600)).toEqual([
      1980, 1985, 1990, 1995, 2000, 2005, 2010, 2015, 2020, 2025,
    ]);
    expect(named(1976, 2027, 250)).toEqual([1980, 1990, 2000, 2010, 2020]);
  });

  it("never stand closer than a label and its gap, and every year has its mark", () => {
    for (const span of [1, 3, 8, 9, 15, 28, 41, 66, 90])
      for (const width of [220, 400, 640, 980]) {
        const years = named(1950, 1950 + span, width);
        for (let i = 1; i < years.length; i++)
          expect(((years[i] - years[i - 1]) / span) * width).toBeGreaterThanOrEqual(44);
        expect(yearTicks(1950, 1950 + span, width)).toHaveLength(span + 1);
      }
  });
});
