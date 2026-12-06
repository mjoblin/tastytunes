import { describe, expect, it } from "vitest";
import { bestOther, knownAs, namedSo, namesAnother, type MbArtistHit } from "./artistMatch";

// MusicBrainz's answers for "Kanye West" (the shapes as it returned them): the name search finds
// only acts carrying the name; the alias search finds the artist, filed under his newer name
const byName: MbArtistHit[] = [
  { id: "tribute", name: "Kanye West Tribute Band", score: 100 },
  { id: "miku", name: "Kanye West & Hatsune Miku", score: 93 },
];
const byAlias: MbArtistHit[] = [
  {
    id: "ye",
    name: "Ye",
    score: 100,
    aliases: [{ name: "Kanye West" }, { name: "Ye" }, { name: "KanYeWest" }],
  },
];

describe("which artist a name means", () => {
  it("never takes another act carrying the name, and finds the artist by the name they're known by", () => {
    expect(namedSo(byName, "Kanye West")).toBeNull();
    expect(bestOther(byName, "Kanye West", 75)).toBeNull();
    expect(knownAs(byAlias, "Kanye West")?.id).toBe("ye");
  });

  it("takes the artist named as asked, accents, case and punctuation aside", () => {
    const hits: MbArtistHit[] = [
      { id: "tribute", name: "Motörhead Tribute", score: 100 },
      { id: "m", name: "Motörhead", score: 98 },
    ];
    expect(namedSo(hits, "motorhead")?.id).toBe("m");
    expect(namedSo([{ id: "a", name: "AC/DC", score: 100 }], "ACDC")?.id).toBe("a");
  });

  it("tells another act named for an artist from the artist, a leading The aside", () => {
    expect(namesAnother("Kanye West Tribute Band", "Kanye West")).toBe(true);
    expect(namesAnother("Kanye West & Hatsune Miku", "Kanye West")).toBe(true);
    expect(namesAnother("The Beatles", "Beatles")).toBe(false);
    expect(namesAnother("Kanye West", "Kanye West")).toBe(false);
    expect(namesAnother("Prince and the Revolution", "Prince & the Revolution")).toBe(false);
    // a name that folds to nothing ("!!!") is never judged
    expect(namesAnother("!!! Tribute", "!!!")).toBe(false);
  });

  it("still takes the best-scored hit where none is named as asked, as before", () => {
    const hits: MbArtistHit[] = [{ id: "b", name: "The Beatles", score: 100 }];
    expect(namedSo(hits, "Beatles")).toBeNull();
    expect(bestOther(hits, "Beatles", 75)?.id).toBe("b");
    expect(bestOther([{ id: "low", name: "Someone", score: 60 }], "Someone Else", 75)).toBeNull();
  });
});
