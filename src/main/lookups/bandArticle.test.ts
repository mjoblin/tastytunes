import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { memberListIn, membersIn, rolesIn, yearsIn, type ArticleMember } from "./bandArticle";

// A band's members as its Wikipedia article lists them: the members sections of three articles and
// one separate list (from Wikipedia, 2026-12-30, CC BY-SA 4.0), as a bulleted list and as a table.
const section = (band: string): string =>
  readFileSync(join(__dirname, "__fixtures__", "wikipedia", `${band}.wikitext`), "utf8");
const said = (m: ArticleMember): string =>
  `${m.name}: ${m.roles.join(", ")}: ${m.stints.map((s) => `${s.begin}-${s.end ?? ""}`).join(" ")}`;
const listed = (text: string): string[] => membersIn(text).map(said);

describe("a band's members in its article", () => {
  it("reads a table: a cell spanning rows, years and instruments as lists, touring years apart", () => {
    const people = membersIn(section("crowded-house"));
    expect(people.map(said)).toEqual([
      "Neil Finn: lead vocals, guitar, keyboards, percussion, bass: 1985-1996 2006-2011 2016-2016 2020-",
      "Nick Seymour: bass, background vocals, keyboards: 1985-1996 2006-2011 2016-2016 2020-",
      "Mitchell Froom: keyboards: 2020-",
      "Liam Finn: guitar, drums, background vocals: 2020-",
      "Elroy Finn: drums, background vocals, guitar, keyboards: 2020-",
      "Paul Hester: drums, percussion, keyboards, background vocals: 1985-1994 1996-1996",
      "Craig Hooper: guitar, background vocals: 1985-1985",
      "Tim Finn: lead vocals, keyboards, guitar: 1990-1991",
      "Mark Hart: keyboards, guitar, lap steel guitar, background vocals: 1992-1996 2007-2011 2016-2016",
      "Peter Jones: drums: 1994-1996",
      "Matt Sherrod: drums, percussion, background vocals: 2007-2011 2016-2016",
    ]);
    expect(people.map((m) => m.current)).toEqual([
      ...Array<boolean>(5).fill(true),
      ...Array<boolean>(6).fill(false),
    ]);
    expect(people.find((m) => m.name === "Peter Jones")?.article).toBe("Peter Jones (drummer)");
    expect(people.find((m) => m.name === "Elroy Finn")?.article).toBeNull();
  });

  it("reads a bulleted list, without the touring players under a heading of their own", () => {
    const people = membersIn(section("james"));
    expect(people).toHaveLength(13);
    expect(people.map(said)).toContain(
      "Larry Gott: lead guitar, acoustic guitar, keyboards, flute, background vocals: 1985-1995 2001-2001 2007-2015",
    );
    // on tour in 2018, a member since 2021
    expect(people.map(said)).toContain(
      "Deborah Knox-Hewson: drums, percussion, background vocals: 2021-",
    );
    expect(people.map((m) => m.name)).not.toContain("Ron Yeadon");
  });

  it("has everyone's other names: a stage name, the title of their own article", () => {
    const people = membersIn(section("fat-freddys-drop"));
    const also = (name: string) => people.find((m) => m.name === name)?.aliases;
    expect(also("Joe Lindsay")).toEqual(["Hopepa"]);
    expect(also("Chris Faiumu")).toEqual(["DJ Mu", "DJ Fitchie"]);
    expect(
      membersIn('==Members==\n* [[Black Francis|Charles "Black Francis" Thompson]] – vocals')[0],
    ).toMatchObject({
      name: "Charles Thompson",
      article: "Black Francis",
      aliases: ["Black Francis"],
    });
  });

  it("finds the separate list an article leaves its members to, and reads it the same", () => {
    expect(memberListIn(section("the-cure"))).toBe("List of the Cure band members");
    expect(memberListIn(section("james"))).toBeNull();
    expect(memberListIn("{{main|List of bands with members in Kiss}}")).toBeNull();
    const people = membersIn(section("list-of-the-cure-band-members"));
    expect(people).toHaveLength(13);
    expect(people.map(said)).toContain("Michael Dempsey: bass, background vocals: 1976-1979");
    // its table of the band's lineups, year by year, is no list of people
    expect(people.every((m) => m.name.split(" ").length <= 3)).toBe(true);
  });

  it("reads only a list that is of the band's members", () => {
    const under = (...headings: string[]): string[] =>
      listed(`${headings.join("\n")}\n* Ann Lee – guitar (1990–1995)`);
    const ann = ["Ann Lee: guitar: 1990-1995"];
    expect(under("==Members==")).toEqual(ann);
    expect(under("==Band members==", "===Former members===")).toEqual(ann);
    expect(under("==Personnel==", "'''Current members'''")).toEqual(ann);
    expect(under("==Line-up==", ";Past members")).toEqual(ann);
    expect(under("==Members==", "===Guitarists===")).toEqual(ann);
    for (const heading of [
      "===Touring members===",
      "===Session and live musicians===",
      "'''Former touring'''",
      ";Additional musicians",
      "===Long-term Queen + vocalists===",
      "===Members of early antecedents===",
      "===The Empire Horns===",
      "===Timeline===",
    ])
      expect(under("==Members==", heading)).toEqual([]);
    expect(under("==History==", "===1983–1990: Line-up changes and decline===")).toEqual([]);
    expect(under("==Touring band==", "===Current members===")).toEqual([]);
    expect(under("==Discography==")).toEqual([]);
  });

  it("says who is in it now and who was, by the nearest heading that says", () => {
    const list =
      "==Members==\n* Al\n===Current===\n* Bo\n'''Former'''\n* Cy\n===Past members===\n* Di\n==Final line-up==\n* Ed";
    expect(membersIn(list).map((m) => [m.name, m.current])).toEqual([
      ["Al", null],
      ["Bo", true],
      ["Cy", false],
      ["Di", false],
      ["Ed", null],
    ]);
  });

  it("reads each instrument's own years, and someone listed twice once", () => {
    const [ann] = membersIn(
      "==Members==\n* Ann Lee – vocals (1990–present); bass (1994–2001)\n* Ann Lee – harp (1985)",
    );
    expect(ann.stints).toEqual([
      { begin: "1985", end: "1985", roles: ["harp"] },
      { begin: "1990", end: null, roles: ["lead vocals"] },
      { begin: "1994", end: "2001", roles: ["bass"] },
    ]);
    // a producer's years are no player's
    expect(
      listed("==Members==\n* Bo – bass {{small|(1989–1997)}}, production {{small|(1989–2007)}}"),
    ).toEqual(["Bo: bass: 1989-1997"]);
    // one group of years it can't read: none, or they would seem to have left
    expect(listed("==Members==\n* Cy – harp (1989–1997), bass (from 1999, on and off)")).toEqual([
      "Cy: harp, bass: ",
    ]);
    // what they play in the name's own parentheses
    expect(listed("==Members==\n* Di ([[lead vocals]], [[guitar]])")).toEqual([
      "Di: lead vocals, guitar: ",
    ]);
  });

  it("reads years as they are written, and none of a list it can't be sure of", () => {
    const y = (s: string): string | null =>
      yearsIn(s)
        ?.map((s) => `${s.begin}-${s.end ?? ""}`)
        .join(" ") ?? null;
    expect(y("1981-1999, 2005")).toBe("1981-1999 2005-2005");
    expect(y("2005–06, 2010–")).toBe("2005-2006 2010-");
    expect(y("late 1984 – January 1990, March 2001–present")).toBe("1984-1990 2001-");
    expect(y("1970–1991; his death")).toBe("1970-1991");
    expect(y("1961–1998; died 1998")).toBe("1961-1998");
    expect(y("1985–present: touring hiatuses 2013–2015")).toBe("1985-");
    expect(y("2018–present (not touring since 2023)")).toBe("2018-");
    expect(y("2020–present (touring member 2007–2008)")).toBe("2020-");
    expect(y("1962–1963, guest 1971, 1995, 2008")).toBe("1962-1963");
    expect(y("2018 touring, 2021–present")).toBe("2021-");
    expect(y("1987–1989 (touring), 1995–2005")).toBe("1995-2005");
    expect(y("1990–1985")).toBeNull();
    expect(y("1990 or thereabouts")).toBeNull();
    expect(y("early days")).toBe("");
  });

  it("names instruments as MusicBrainz does, a voice as lead or background", () => {
    expect(rolesIn("lead and backing vocals, guitars")).toEqual(["lead vocals", "guitar"]);
    expect(rolesIn("vocals, lead and rhythm guitars")).toEqual([
      "lead vocals",
      "lead guitar",
      "rhythm guitar",
    ]);
    expect(rolesIn("drums, occasional backing vocals, percussion")).toEqual([
      "drums",
      "background vocals",
      "percussion",
    ]);
    expect(rolesIn("bassist, leader, programming, vocal arrangements, raps")).toEqual([
      "bass",
      "rap",
    ]);
    // no one named the lead: the first with a voice at all
    const band = "==Members==\n* Meg – drums\n* Jack – guitar, vocals\n* Bo – bass, vocals";
    expect(membersIn(band).map((m) => m.roles)).toEqual([
      ["drums"],
      ["guitar", "lead vocals"],
      ["bass", "background vocals"],
    ]);
  });
});
