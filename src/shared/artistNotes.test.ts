import { describe, expect, it } from "vitest";
import type { ArtistFacts, ArtistInfo, MbArtistFacts } from "./model";
import { artistNotes, statedPlace, statedYear } from "./artistNotes";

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

  it("never state a year the summary states otherwise: its own 1988, not MusicBrainz's 1990", () => {
    expect(artistNotes(info({ wikidataFacts: null, musicbrainzFacts: mbBlur })).formed).toBe(1988);
    // with no summary to contradict, MusicBrainz's year stands, and its place and members
    const bare = artistNotes(
      info({ summary: null, wikidataFacts: null, musicbrainzFacts: mbBlur }),
    );
    expect(bare).toMatchObject({ formed: 1990, formedIn: "London", members: mbBlur.members });
  });

  it("have the year a band ended only from a source: the one its summary states may be the first of two", () => {
    const summary = "A band formed in 1980. They split up in 1988 and came back in 2004.";
    const ended = (end: string | null) =>
      artistNotes(info({ summary, wikidataFacts: null, musicbrainzFacts: { ...mbBlur, end } }));
    expect(ended(null)).toMatchObject({ formed: 1980, dissolved: null });
    expect(ended("2012").dissolved).toBeNull();
    expect(ended("1988-05").dissolved).toBe(1988);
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

  it("take MusicBrainz's current members first, and Wikidata's when it has none", () => {
    const wd = { ...wdBlur, members: [{ id: "Q9", name: "A Former Member" }, ...wdBlur.members] };
    const n = artistNotes(
      info({
        wikidataFacts: wd,
        musicbrainzFacts: { ...mbBlur, members: ["Damon Albarn", "Graham Coxon"] },
      }),
    );
    expect(n.members).toEqual(["Damon Albarn", "Graham Coxon"]);
    const m = artistNotes(
      info({ wikidataFacts: wd, musicbrainzFacts: { ...mbBlur, members: [] } }),
    );
    expect(m.members[0]).toBe("A Former Member");
  });

  it("take MusicBrainz's years and place only when it says the same kind", () => {
    // Wikidata says person, MusicBrainz says Group: its start is no birth
    const n = artistNotes(
      info({
        summary: null,
        wikidataFacts: { ...wdBlur, kind: "person", formed: null, formedIn: null, members: [] },
        musicbrainzFacts: mbBlur,
      }),
    );
    expect(n).toMatchObject({ kind: "person", born: null, birthplace: null });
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
      ended: null,
      website: null,
      bandcamp: null,
    });
  });

  it("say a band or a person is over by either source, with the year where one is known", () => {
    const over = (wikidataFacts: object, musicbrainzFacts: object) =>
      artistNotes(
        info({
          summary: null,
          wikidataFacts: { ...wdBlur, ...wikidataFacts },
          musicbrainzFacts: { ...mbBlur, ...musicbrainzFacts },
        }),
      ).ended;
    expect(over({}, {})).toBeNull();
    expect(over({ dissolved: { year: 2003, month: null, day: null } }, {})).toEqual({ year: 2003 });
    expect(over({}, { end: "2004-05" })).toEqual({ year: 2004 });
    // MusicBrainz can say so without a date
    expect(over({}, { ended: true })).toEqual({ year: null });
    expect(
      over({ kind: "person", died: { year: 2016, month: 1, day: 10 } }, { kind: "person" }),
    ).toEqual({ year: 2016 });
    // another kind of artist's end is not theirs
    expect(over({}, { kind: "person", end: "1999", ended: true })).toBeNull();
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

describe("an artist's place", () => {
  it("is read from the summary's words for where a group formed or a person was born", () => {
    expect(statedPlace(SUMMARY, "formedIn")).toBe("London");
    expect(statedPlace("A band formed in New York City by two brothers.", "formedIn")).toBe(
      "New York City",
    );
    expect(statedPlace("She was born in Brixton, London, in 1947.", "birthplace")).toBe("Brixton");
    expect(statedPlace("An English rock band.", "formedIn")).toBeNull();
    expect(statedPlace(null, "birthplace")).toBeNull();
  });

  it("is never one the summary names otherwise: the next source's is tried, and with none, its own", () => {
    const colchester = "Blur are an English rock band formed in Colchester in 1988.";
    // Wikidata's London against the summary's Colchester: MusicBrainz's Colchester stands
    const mbColchester = { ...mbBlur, begin: "1988", beginArea: "Colchester" };
    expect(
      artistNotes(
        info({ summary: colchester, wikidataFacts: wdBlur, musicbrainzFacts: mbColchester }),
      ).formedIn,
    ).toBe("Colchester");
    // both name somewhere else: the summary's
    expect(
      artistNotes(info({ summary: colchester, wikidataFacts: wdBlur, musicbrainzFacts: mbBlur }))
        .formedIn,
    ).toBe("Colchester");
    // a coarser place than the summary's town is not shown as if it were it
    const person = {
      ...wdBlur,
      kind: "person" as const,
      formed: null,
      formedIn: null,
      members: [],
    };
    const born = info({
      summary: "She was born in Brixton, London, in 1947.",
      wikidataFacts: { ...person, birthplace: null },
      musicbrainzFacts: { ...mbBlur, kind: "person", begin: "1947", beginArea: "England" },
    });
    expect(artistNotes(born).birthplace).toBe("Brixton");
  });

  it("takes a longer or shorter name of the same place, and any source when the summary names none", () => {
    const nyc = info({
      summary: "A band formed in New York in 1975.",
      wikidataFacts: { ...wdBlur, formedIn: { id: "Q60", name: "New York City" } },
    });
    expect(artistNotes(nyc).formedIn).toBe("New York City");
    const none = info({ summary: "An English rock band.", wikidataFacts: wdBlur });
    expect(artistNotes(none).formedIn).toBe("London");
  });

  it("read a group's end, and what a person's opening parenthesis can and can't say", () => {
    expect(statedYear("They disbanded in 1994.", "dissolved")).toBe(1994);
    expect(statedYear("They split up in early 2003.", "dissolved")).toBe(2003);
    expect(statedYear(null, "formed")).toBeNull();
    // one year with no "born" beside it is no birth, and never a death
    expect(statedYear("Ann (active 1980) is a singer.", "born")).toBeNull();
    expect(statedYear("Ann (born in 1980) is a singer.", "died")).toBeNull();
    // two years with nothing between them are no life
    expect(statedYear("Ann (1980, 1990) is a singer.", "born")).toBeNull();
    // a group's years aren't read from a parenthesis
    expect(statedYear("Blur (1988 – 2003) are a band.", "formed")).toBeNull();
  });

  it("take a place the summary names the start of, and none it contradicts", () => {
    const place = (summary: string | null, beginArea: string) =>
      artistNotes(info({ summary, musicbrainzFacts: { ...mbBlur, beginArea } })).formedIn;
    expect(place("A band formed in New York in 1974.", "New York City")).toBe("New York City");
    expect(place("A band formed in New York City in 1974.", "New York")).toBe("New York");
    expect(place("A band formed in Abingdon, Oxfordshire, in 1985.", "Abingdon-on-Thames")).toBe(
      "Abingdon-on-Thames",
    );
    expect(place("A band formed in York in 1974.", "Yorkton")).toBe("York");
    expect(place("A band formed in Leeds.", "London")).toBe("Leeds");
    expect(place(null, "London")).toBe("London");
  });

  it("pass over a source the summary contradicts for the other", () => {
    const wd = { ...wdBlur, formed: { year: 1990, month: null, day: null } };
    const mb = { ...mbBlur, begin: "1988" };
    expect(artistNotes(info({ wikidataFacts: wd, musicbrainzFacts: mb })).formed).toBe(1988);
  });

  it("are a person's when Wikidata has only a birth, with no kind given", () => {
    const wd = {
      ...wdBlur,
      kind: null,
      formed: null,
      formedIn: null,
      members: [],
      born: { year: 1968, month: 3, day: 23 },
      birthplace: { id: "Q1", name: "Whitechapel" },
    };
    const n = artistNotes(info({ summary: null, wikidataFacts: wd, musicbrainzFacts: null }));
    expect(n).toMatchObject({ kind: "person", born: 1968, birthplace: "Whitechapel" });
    const placed = artistNotes(info({ summary: null, wikidataFacts: { ...wd, born: null } }));
    expect(placed.kind).toBe("person");
  });

  it("leave out a member with no name", () => {
    const wd = { ...wdBlur, members: [{ id: "Q1", name: null }, ...wdBlur.members] } as never;
    expect(artistNotes(info({ wikidataFacts: wd })).members).toHaveLength(4);
  });

  it("read a place at the head of a sentence as they do inside one", () => {
    const formed = (t: string) => statedPlace(t, "formedIn");
    expect(formed("Blur are a band. Formed in Leeds in 1977, they are loud.")).toBe("Leeds");
    expect(formed("Founded by two brothers in Hull, they are loud.")).toBe("Hull");
    expect(formed("Formed in 1992, they are big in Japan.")).toBeNull();
    const born = (t: string) => statedPlace(t, "birthplace");
    expect(born("Ann is a singer. Born in Longview, Texas, she sings.")).toBe("Longview");
    expect(born("Born and raised in Cleveland, Ann sings.")).toBe("Cleveland");
    expect(born("Born Ann Mary Lee on 8 January 1947 in Brixton, she sings.")).toBe("Brixton");
    // a record's title is no birth
    expect(born("Her album Born to Sing was made in New York.")).toBeNull();
    const mb = { ...mbBlur, beginArea: "London" };
    const summary = "Blur are a band. Formed in Leeds in 1977, they are loud.";
    expect(artistNotes(info({ summary, musicbrainzFacts: mb })).formedIn).toBe("Leeds");
  });

  it("never take a month for a place", () => {
    const formed = (t: string) => statedPlace(t, "formedIn");
    expect(formed("They are a band formed in June 1994 by two brothers.")).toBeNull();
    expect(formed("They are a band formed in June 1994 in Hull.")).toBe("Hull");
    expect(formed("They are a band formed in Wellington in May 1996 by Ann.")).toBe("Wellington");
    expect(statedPlace("Ann was born in March 1968 in Hull.", "birthplace")).toBe("Hull");
    const summary = "Blur are a band formed in June 1994 by two brothers.";
    const mb = { ...mbBlur, begin: "1994" };
    expect(artistNotes(info({ summary, musicbrainzFacts: mb })).formedIn).toBe("London");
  });
});
