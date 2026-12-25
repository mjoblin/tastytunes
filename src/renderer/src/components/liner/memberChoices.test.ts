import { describe, expect, it } from "vitest";
import type { BandMember, MemberBands } from "@shared/model";
import { bandsOfMember, memberChoices } from "./memberChoices";

// Whose other bands the section can show alone, and what it shows for the one chosen.
const stint = (name: string, begin: string | null, end: string | null, over = {}): BandMember => ({
  name,
  id: null,
  begin,
  end,
  ended: end != null,
  roles: [],
  additional: false,
  supporting: false,
  credit: null,
  ...over,
});
const band = (name: string, ...members: string[]): MemberBands["bands"][number] => ({
  name,
  inLibrary: false,
  members,
});
const NOW = 2026;

describe("a band's members, to show one's other bands alone", () => {
  it("are those with other bands, whoever was in it longest first, each with how many", () => {
    const lineup = [
      stint("Aaron", "1987", "1987"),
      stint("Krist", "1987", "1994-04-05"),
      stint("Dave", "1990-09-24", "1994-04-05"),
      stint("Nobody", "1987", "1994-04-05"),
    ];
    const bands = [band("One", "Dave"), band("Two", "Krist", "Dave", "Dave"), band("Six", "Aaron")];
    expect(memberChoices(bands, lineup, NOW)).toEqual([
      { name: "Krist", bands: 1 },
      { name: "Dave", bands: 2 },
      { name: "Aaron", bands: 1 },
    ]);
  });

  it("count years once however many stints cover them, up to today for one still in it", () => {
    const lineup = [
      // four years on two instruments at once, not eight
      stint("Two hats", "2000", "2004", { roles: ["guitar"] }),
      stint("Two hats", "2000", "2004", { roles: ["piano"] }),
      stint("Came back", "1990", "1993"),
      stint("Came back", "2001", "2005"),
      stint("Still here", "2010", null),
      stint("Toured", "1980", "2020", { additional: true }),
    ];
    const bands = [band("One", "Two hats", "Came back", "Still here", "Toured")];
    expect(memberChoices(bands, lineup, NOW).map((c) => c.name)).toEqual([
      "Still here",
      "Came back",
      "Two hats",
      "Toured",
    ]);
  });

  it("keep the lineup's order where no dates tell them apart", () => {
    const lineup = [
      stint("Second", null, null),
      stint("First", null, null),
      stint("Gone", null, null, { ended: true }),
    ];
    const bands = [band("One", "First", "Gone", "Second")];
    expect(memberChoices(bands, lineup, NOW).map((c) => c.name)).toEqual([
      "Second",
      "First",
      "Gone",
    ]);
  });

  it("show everyone's bands with whose, or one's with who else was in it", () => {
    const bands = [band("One", "Dave"), band("Two", "Krist", "Dave", "Dave"), band("Six", "Aaron")];
    expect(bandsOfMember(bands, null).map((b) => [b.name, b.line])).toEqual([
      ["One", "Dave"],
      ["Two", "Krist and Dave"],
      ["Six", "Aaron"],
    ]);
    expect(bandsOfMember(bands, "Dave").map((b) => [b.name, b.line])).toEqual([
      ["One", undefined],
      ["Two", "with Krist"],
    ]);
  });
});
