import { describe, expect, it } from "vitest";
import { editionless, isVersionNote, withoutClosingNote } from "./versionNotes";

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

  it("keeps brackets that are not an edition, and edition words inside a title", () => {
    expect(editionless("Song (feat. Guest)")).toBe("song (feat. guest)");
    expect(editionless("Song (Take 2)")).toBe("song (take 2)");
    expect(editionless("Live and Let Die")).toBe("live and let die");
  });

  it("keeps what follows a dash when it is the title's own", () => {
    expect(editionless("Song - Live and Local")).toBe("song - live and local");
    expect(editionless("Suite - Part 2 - Remastered")).toBe("suite - part 2");
    expect(editionless("Live - Song")).toBe("live - song");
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
