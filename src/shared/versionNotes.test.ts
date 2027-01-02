import { describe, expect, it } from "vitest";
import { editionless, filedTitle, isVersionNote, withoutClosingNote } from "./versionNotes";

describe("a version's note, the whole of it", () => {
  it("is what a service writes after a song's dash", () => {
    for (const note of [
      "Remastered 2011",
      "2011 Remaster",
      "Digitally Remastered",
      "Radio Edit",
      "Single Version",
      "Live at Wembley",
      "Live",
      "Live 1998",
      "Acoustic",
      "Mono",
      "2009 Stereo Mix",
    ])
      expect(isVersionNote(note), note).toBe(true);
  });

  it("is never a line that only opens or ends like one", () => {
    for (const line of [
      "Live and Local",
      "Today's Best Mix",
      "All the Hits",
      "Live, Loud and Local",
      "Part 2",
      "",
    ])
      expect(isVersionNote(line), line).toBe(false);
  });
});

describe("editionless: a title as a heard-elsewhere line meets the library", () => {
  it("drops edition suffixes in brackets and after a dash, and lowercases", () => {
    const cases: [string, string][] = [
      ["Song (Remastered 2015)", "song"],
      ["Song [Deluxe Edition]", "song"],
      ["Song (Live at the Hall)", "song"],
      ["Song (Mono Version)", "song"],
      ["Song - Live", "song"],
      ["Song - 2011 Remaster", "song"],
      ["Song - Remastered 2009", "song"],
      ["Song - Radio Edit", "song"],
      ["  Two   Spaces  ", "two spaces"],
    ];
    for (const [title, key] of cases) expect(editionless(title), title).toBe(key);
  });

  it("keeps a version that is another recording", () => {
    for (const title of ["Song (Spanish Version)", "Song [Piano Version]", "Song (June's Version)"])
      expect(editionless(title), title).toBe(title.toLowerCase());
    for (const title of [
      "Song (LP Version)",
      "Song (Full Length Version)",
      "Song (Acoustic Version)",
    ])
      expect(editionless(title), title).toBe("song");
  });

  it("is one key with a name's stops or without, and never an empty one", () => {
    expect(editionless("Is It Far?")).toBe(editionless("Is It Far"));
    expect(editionless("Mr. Lantern, Hello!")).toBe("mr lantern hello");
    expect(editionless("!!!")).toBe("!!!");
  });

  it("drops the guests, whom a service names in the title and a file often doesn't", () => {
    expect(editionless("Song (feat. Guest & Other)")).toBe("song");
    expect(editionless("Song - feat. Guest")).toBe("song");
  });

  it("is one key for a name's accents written whole or apart", () => {
    expect(editionless("Jóga".normalize("NFD"))).toBe(editionless("Jóga".normalize("NFC")));
  });

  it("never empties a title that is all note", () => {
    expect(editionless("(Live)")).toBe("(live)");
  });

  it("keeps brackets that are not an edition, and edition words inside a title", () => {
    expect(editionless("Song (Take 2)")).toBe("song (take 2)");
    expect(editionless("Live and Let Die")).toBe("live and let die");
  });

  it("keeps what follows a dash when it is the title's own", () => {
    expect(editionless("Song - Live and Local")).toBe("song - live and local");
    expect(editionless("Suite - Part 2 - Remastered")).toBe("suite - part 2");
    expect(editionless("Live - Song")).toBe("live - song");
  });
});

describe("a song by the name it is filed under", () => {
  it("loses the notes that leave it the same performance, after a dash or in brackets", () => {
    for (const title of [
      "Song - Remastered 2009",
      "Song - 2009 Remaster",
      "Song (Remastered 2009)",
      "Song - 2020 Digital Master",
      "Song - Single Version; 2017 Remaster",
      "Song - Mono / Remastered",
      "Song - Radio Edit",
      'Song - 12" Version',
      "Song - Bonus Track",
      'Song - From "The Film"',
      "Song (feat. Guest & Other)",
      "Song (feat. Guest) - Radio Edit",
    ])
      expect(filedTitle(title), title).toBe("Song");
    expect(filedTitle("Running (A Deal) - 2018 Remaster")).toBe("Running (A Deal)");
  });

  it("keeps another recording's note, and a name's own dash or brackets", () => {
    for (const title of [
      "Song - Live at the Hall",
      "Song (Live)",
      "Song - Acoustic",
      "Song - Somebody's Remix",
      "Song - Demo",
      "Suite - Part 2",
      "Black / White",
      "(Remastered)",
      "Remastered",
    ])
      expect(filedTitle(title), title).toBe(title);
  });
});

describe("a song without its closing note, whatever it says", () => {
  it("sets a closing version's note aside, and keeps one that opens the title", () => {
    expect(withoutClosingNote("Love Story (Taylor's Version)")).toBe("Love Story");
    expect(withoutClosingNote("Something Better [Cydelix Remix]")).toBe("Something Better");
    expect(withoutClosingNote("(You Drive Me) Crazy")).toBe("(You Drive Me) Crazy");
    expect(withoutClosingNote("Smooth")).toBe("Smooth");
  });
});
