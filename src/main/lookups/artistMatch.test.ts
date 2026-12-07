import { describe, expect, it } from "vitest";
import { bestOther, isNamed, knownAs, namesAnother, type MbArtistHit } from "./artistMatch";

// MusicBrainz's real answers, in its order and its shapes (the parts read), for the names that
// taught the rule: a lookup takes the first hit known by the asked name (named so, or an alias the
// same), else the first known by it in the alias search, else the best-scored hit that isn't
// another act named for them, a person's fuller name standing.

describe("which artist a name means", () => {
  it("takes the first hit known by the name, an alias as good as the name (Bach, Mozart)", () => {
    const bach: MbArtistHit[] = [
      {
        id: "jsb",
        name: "Johann Sebastian Bach",
        score: 100,
        type: "Person",
        aliases: [{ name: "Bach" }, { name: "J. S. Bach" }],
      },
      { id: "cpe", name: "Carl Philipp Emanuel Bach", score: 76, type: "Person" },
      { id: "dirk", name: "Dirk Bach", score: 72, type: "Person" },
      { id: "act", name: "Bach", score: 58, type: "Group" },
    ];
    expect(knownAs(bach, "Bach")?.id).toBe("jsb");
    // known through an alias, not named so: the asker's spelling is kept for him
    expect(isNamed(bach[0], "Bach")).toBe(false);
    const mozart: MbArtistHit[] = [
      {
        id: "wam",
        name: "Wolfgang Amadeus Mozart",
        score: 100,
        type: "Person",
        aliases: [{ name: "Mozart" }],
      },
      { id: "lm", name: "Leopold Mozart", score: 72, type: "Person" },
      { id: "fx", name: "Franz Xaver Wolfgang Mozart", score: 64, type: "Person" },
      { id: "moz", name: "moZart", score: 60, type: "Person" },
    ];
    expect(knownAs(mozart, "Mozart")?.id).toBe("wam");
  });

  it("finds a band named by a common word under the acts that only carry it (Girls)", () => {
    const girls: MbArtistHit[] = [
      { id: "spice", name: "Spice Girls", score: 100, type: "Group" },
      { id: "aloud", name: "Girls Aloud", score: 99, type: "Group" },
      { id: "indigo", name: "Indigo Girls", score: 99, type: "Group" },
      { id: "snsd", name: "Girls’ Generation", score: 96, type: "Group" },
      { id: "sgirls", name: "SUPER☆GiRLS", score: 95, type: "Group" },
      { id: "girls", name: "Girls", score: 84, type: "Group" },
    ];
    expect(knownAs(girls, "Girls")?.id).toBe("girls");
    // and where the band weren't on the page, no act carrying the word would stand for it
    expect(bestOther(girls.slice(0, 5), "Girls", 75)).toBeNull();
    expect(namesAnother("SUPER☆GiRLS", "Girls")).toBe(true);
  });

  it("finds an artist filed under a newer name by the alias search alone (Kanye West)", () => {
    const byName: MbArtistHit[] = [
      { id: "tribute", name: "Kanye West Tribute Band", score: 100, type: "Group" },
      { id: "miku", name: "Kanye West & Hatsune Miku", score: 93 },
    ];
    const byAlias: MbArtistHit[] = [
      {
        id: "ye",
        name: "Ye",
        score: 100,
        type: "Person",
        aliases: [{ name: "Kanye West" }, { name: "Ye" }],
      },
    ];
    expect(knownAs(byName, "Kanye West")).toBeNull();
    expect(knownAs(byAlias, "Kanye West")?.id).toBe("ye");
    expect(bestOther(byName, "Kanye West", 75)).toBeNull();
  });

  it("lets a person's fuller name stand where no alias says the surname (Clapton)", () => {
    const clapton: MbArtistHit[] = [
      { id: "eric", name: "Eric Clapton", score: 100, type: "Person" },
      { id: "richard", name: "Richard Clapton", score: 75, type: "Person" },
      { id: "kibonge", name: "Clapton Kibonge", score: 61, type: "Person" },
    ];
    expect(knownAs(clapton, "Clapton")).toBeNull();
    expect(bestOther(clapton, "Clapton", 75)?.id).toBe("eric");
    // the words before, a person's; a group's, or words after, are another act named for them
    expect(namesAnother("Eric Clapton", "Clapton", true)).toBe(false);
    expect(namesAnother("Spice Girls", "Girls", false)).toBe(true);
    expect(namesAnother("John Coltrane Quartet", "John Coltrane", false)).toBe(true);
    expect(namesAnother("Kanye West Tribute Band", "Kanye West", false)).toBe(true);
  });

  it("reads names as a search does, and keeps the old edges", () => {
    expect(knownAs([{ id: "m", name: "Motörhead", score: 98 }], "motorhead")?.id).toBe("m");
    expect(knownAs([{ id: "a", name: "AC/DC", score: 100 }], "ACDC")?.id).toBe("a");
    expect(namesAnother("The Beatles", "Beatles")).toBe(false);
    expect(namesAnother("Kanye West", "Kanye West")).toBe(false);
    expect(namesAnother("Prince and the Revolution", "Prince & the Revolution")).toBe(false);
    expect(namesAnother("!!! Tribute", "!!!")).toBe(false);
    expect(
      bestOther([{ id: "b", name: "The Beatles", score: 100, type: "Group" }], "Beatles", 75)?.id,
    ).toBe("b");
    expect(bestOther([{ id: "low", name: "Someone", score: 60 }], "Someone Else", 75)).toBeNull();
  });
});
