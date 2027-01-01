import { describe, expect, it } from "vitest";
import {
  foldFields,
  matchesQuery,
  matchesWords,
  mediaType,
  nameKey,
  plainKey,
  queryWords,
  searchFold,
  tooShort,
} from "./keys";

describe("nameKey", () => {
  it("finds a name the same however it is cased, padded or composed", () => {
    const composed = "Beyoncé";
    const decomposed = "Beyoncé";
    expect(composed).not.toBe(decomposed);
    expect(nameKey(decomposed)).toBe(nameKey(composed));
    expect(nameKey("  BEYONCÉ ")).toBe("beyoncé");
    expect(nameKey("Sigur Rós")).toBe(nameKey("sigur rós"));
  });

  it("composes what lowercasing decomposes", () => {
    expect(nameKey("İstanbul")).toBe("i̇stanbul".normalize("NFC"));
    expect(nameKey("İstanbul")).toBe(nameKey(nameKey("İstanbul")));
  });

  it("gives a key kept before 0.15.0 the same answer as its name", () => {
    for (const name of ["Björk", "Björk ", "  Mötley Crüe", "Sigur Rós", "İzel"]) {
      const kept = name.trim().toLowerCase();
      expect(nameKey(kept)).toBe(nameKey(name));
    }
  });

  it("takes nothing as the empty key", () => {
    expect(nameKey(null)).toBe("");
    expect(nameKey(undefined)).toBe("");
    expect(nameKey("   ")).toBe("");
  });
});

describe("mediaType", () => {
  it("is a Content-Type's own part, lowercased", () => {
    expect(mediaType("Image/JPEG; charset=binary")).toBe("image/jpeg");
    expect(mediaType(" application/json ")).toBe("application/json");
    expect(mediaType(null)).toBe("");
  });
});

describe("searchFold and the one text match", () => {
  it("folds accents, the letters that carry none, and punctuation", () => {
    expect(searchFold("Motörhead")).toBe("motorhead");
    expect(searchFold("RÜFÜS")).toBe("rufus");
    expect(searchFold("Sigur Rós")).toBe("sigur ros");
    expect(searchFold("Mø")).toBe("mo");
    expect(searchFold("Straße")).toBe("strasse");
    expect(searchFold("AC/DC")).toBe("acdc");
    expect(searchFold("Hip-Hop")).toBe("hiphop");
    expect(searchFold("Don't")).toBe("dont");
    expect(searchFold("Beyoncé")).toBe("beyonce");
  });

  it("finds a name however its accents and punctuation are typed", () => {
    expect(matchesQuery("motorhead", ["Motörhead"])).toBe(true);
    expect(matchesQuery("Motörhead", ["Motorhead"])).toBe(true);
    expect(matchesQuery("rufus", ["RÜFÜS DU SOL"])).toBe(true);
    expect(matchesQuery("acdc", ["AC/DC"])).toBe(true);
    expect(matchesQuery("ac/dc back", ["AC/DC", "Back in Black"])).toBe(true);
    expect(matchesQuery("hip hop", ["Hip-Hop"])).toBe(true);
    expect(matchesQuery("maiden beast", ["Iron Maiden", "The Number of the Beast"])).toBe(true);
    expect(matchesQuery("maiden piece", ["Iron Maiden", "The Number of the Beast"])).toBe(false);
  });

  it("keeps a word that is all punctuation as typed", () => {
    expect(queryWords("!!! strange")).toEqual([
      { typed: "!!!", folded: "" },
      { typed: "strange", folded: "strange" },
    ]);
    expect(matchesQuery("!!!", ["!!!", "Strange Weather, Isn't It?"])).toBe(true);
    expect(matchesQuery("!!!", ["Strange Weather"])).toBe(false);
  });

  it("keeps the marks that are part of a letter, and reads full-width letters as plain ones", () => {
    expect(searchFold("Ελλάδα")).toBe("ελλαδα");
    // a vowel sign in Hindi, a voicing mark in Japanese: another word without it
    expect(matchesQuery("की", ["का"])).toBe(false);
    expect(matchesQuery("が", ["か"])).toBe(false);
    expect(matchesQuery("がっこう", ["がっこう"])).toBe(true);
    expect(matchesQuery("abba", ["ＡＢＢＡ"])).toBe(true);
    expect(matchesQuery("ガンバ", ["ｶﾞﾝﾊﾞ"])).toBe(true);
  });

  it("passes over a sign standing between words", () => {
    expect(matchesQuery("florence + the machine", ["Florence and the Machine"])).toBe(true);
    expect(matchesQuery("simon & garfunkel", ["Simon and Garfunkel"])).toBe(true);
    expect(matchesQuery("+/-", ["+/-"])).toBe(true);
  });

  it("is too short at one plain letter or figure, never at a name of one character", () => {
    for (const q of ["", " ", "a", "7", "!"]) expect(tooShort(q), q).toBe(true);
    for (const q of ["ab", "嵐", "é"]) expect(tooShort(q), q).toBe(false);
  });

  it("matches everything on an empty query, as the filters always have", () => {
    expect(queryWords("   ")).toEqual([]);
    expect(matchesQuery("", ["anything"])).toBe(true);
  });
});

describe("a record folded once and searched many times", () => {
  it("answers as folding at every search does, the typed form included", () => {
    const fields = ["Ace of Spades", "Motörhead", null, "Kilmister"];
    const folded = foldFields(fields);
    for (const q of ["motorhead", "ace spades", "kilmister", "!!!", "beatles", "Motör"])
      expect(matchesWords(queryWords(q), fields, folded)).toBe(matchesQuery(q, fields));
  });
});

describe("plainKey: a name from outside against the library's", () => {
  it("reads MusicBrainz's typography as a file's", () => {
    for (const [theirs, ours] of [
      ["Guns N\u2019 Roses", "Guns N' Roses"],
      ["a\u2010ha", "a-ha"],
      ["JAY\u2010Z", "Jay-Z"],
      ["Undone \u2013 The Sweater Song", "Undone - The Sweater Song"],
      ["\u201CHeroes\u201D", '"Heroes"'],
      ["Israel Kamakawiwo\u02BBole", "Israel Kamakawiwo'ole"],
      ["Wait for It\u2026", "Wait for It..."],
      ["Sigur\u00A0R\u00F3s", "sigur r\u00F3s"],
    ])
      expect(plainKey(theirs)).toBe(plainKey(ours));
  });
  it("leaves names that differ by more apart, and a stored name's key as it was", () => {
    expect(plainKey("Wham!")).not.toBe(plainKey("Wham"));
    expect(plainKey("Cant Stop")).not.toBe(plainKey("Can't Stop"));
    expect(nameKey("Guns N\u2019 Roses")).toBe("guns n\u2019 roses");
    expect(plainKey(null)).toBe("");
  });
});
