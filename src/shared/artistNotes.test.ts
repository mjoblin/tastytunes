import { describe, expect, it } from "vitest";
import type { ArtistFacts, ArtistInfo, MbArtistFacts } from "./model";
import { artistNotes, statedYear } from "./artistNotes";

const wdBlur: ArtistFacts = {
  kind: "group",
  formed: { year: 1988, month: null, day: null },
  dissolved: null,
  formedIn: { id: "Q84", name: "London" },
  members: ["Damon Albarn", "Graham Coxon", "Alex James", "Dave Rowntree"].map((name, i) => ({
    id: `Q${i + 1}`,
    name,
  })),
  born: null,
  died: null,
  birthplace: null,
  website: "https://www.blur.co.uk/",
  bandcamp: null,
  logo: "Blur-logo.svg",
};
const mbBlur: MbArtistFacts = {
  kind: "group",
  begin: "1990",
  end: null,
  beginArea: "London",
  members: ["Damon Albarn", "Graham Coxon", "Alex James", "Dave Rowntree"],
  website: "http://www.blur.co.uk/",
  bandcamp: null,
};
const SUMMARY = "Blur are an English rock band formed in London in 1988.";
const info = (more: Partial<ArtistInfo>): ArtistInfo => ({
  name: "Blur",
  summary: SUMMARY,
  wikipediaUrl: null,
  musicbrainzUrl: null,
  ...more,
});

describe("an artist's facts", () => {
  it("take Wikidata's where it has them, and MusicBrainz's links first", () => {
    const n = artistNotes(info({ wikidataFacts: wdBlur, musicbrainzFacts: mbBlur }));
    expect(n).toMatchObject({ kind: "group", formed: 1988, formedIn: "London" });
    expect(n.members).toHaveLength(4);
    expect(n.website).toBe("http://www.blur.co.uk/");
  });

  it("never state a year the summary states otherwise: MusicBrainz's 1990 against its 1988", () => {
    expect(artistNotes(info({ wikidataFacts: null, musicbrainzFacts: mbBlur })).formed).toBeNull();
    // with no summary to contradict, MusicBrainz's year stands, and its place and members
    const bare = artistNotes(
      info({ summary: null, wikidataFacts: null, musicbrainzFacts: mbBlur }),
    );
    expect(bare).toMatchObject({ formed: 1990, formedIn: "London", members: mbBlur.members });
  });

  it("read a person's years from the summary's opening parenthesis", () => {
    const summary = "David Robert Jones (8 January 1947 – 10 January 2016), known as David Bowie.";
    expect(statedYear(summary, "born")).toBe(1947);
    expect(statedYear(summary, "died")).toBe(2016);
    expect(statedYear("Damon Albarn (born 23 March 1968) is an English musician.", "born")).toBe(
      1968,
    );
    const mb: MbArtistFacts = {
      ...mbBlur,
      kind: "person",
      begin: "1947-01-08",
      end: "2016-01-10",
      beginArea: "Brixton",
      members: [],
    };
    const n = artistNotes(info({ name: "David Bowie", summary, musicbrainzFacts: mb }));
    expect(n).toMatchObject({ kind: "person", born: 1947, died: 2016, birthplace: "Brixton" });
    expect(n.formed).toBeNull();
  });

  it("are nothing where neither source knows them", () => {
    const n = artistNotes(info({ wikidataFacts: null, musicbrainzFacts: null }));
    expect(n).toEqual({
      kind: null,
      formed: null,
      dissolved: null,
      formedIn: null,
      members: [],
      born: null,
      died: null,
      birthplace: null,
      website: null,
      bandcamp: null,
    });
  });

  it("take a link from Wikidata when MusicBrainz has none", () => {
    const n = artistNotes(
      info({
        wikidataFacts: { ...wdBlur, bandcamp: "https://blur.bandcamp.com" },
        musicbrainzFacts: { ...mbBlur, website: null },
      }),
    );
    expect([n.website, n.bandcamp]).toEqual([
      "https://www.blur.co.uk/",
      "https://blur.bandcamp.com",
    ]);
  });
});
