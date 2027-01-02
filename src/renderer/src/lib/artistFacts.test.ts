import { describe, expect, it } from "vitest";
import type { ArtistNotes } from "@shared/artistNotes";
import { FACT_SEP } from "@shared/model";
import { artistFactLines, siteAddress } from "./artistFacts";

const none: ArtistNotes = {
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
};

describe("the artist's facts as words", () => {
  it("say a band's start, place and members", () => {
    expect(
      artistFactLines({
        ...none,
        kind: "group",
        formed: 1988,
        formedIn: "London",
        members: ["Damon Albarn", "Graham Coxon", "Alex James", "Dave Rowntree"],
      }),
    ).toMatchObject({
      life: "Formed 1988 in London",
      members: `Damon Albarn${FACT_SEP}Graham Coxon${FACT_SEP}Alex James${FACT_SEP}Dave Rowntree`,
    });
  });

  it("leave out what isn't known, and say an ending", () => {
    expect(artistFactLines({ ...none, kind: "group", formedIn: "Manchester" }).life).toBe(
      "Formed in Manchester",
    );
    expect(artistFactLines({ ...none, kind: "group", formed: 1976, dissolved: 1980 }).life).toBe(
      "Formed 1976, disbanded 1980",
    );
    expect(
      artistFactLines({ ...none, kind: "person", born: 1947, birthplace: "Brixton", died: 2016 })
        .life,
    ).toBe("Born 1947 in Brixton, died 2016");
    expect(artistFactLines({ ...none, kind: "person", birthplace: "London" }).life).toBe(
      "Born in London",
    );
  });

  it("count the members past eight", () => {
    const members = Array.from({ length: 11 }, (_, i) => `M${i + 1}`);
    expect(artistFactLines({ ...none, kind: "group", members }).members).toMatch(
      new RegExp(`M8${FACT_SEP}and 3 more$`),
    );
  });

  it("say nothing at all with nothing known: no line, never unknown", () => {
    expect(artistFactLines(none)).toMatchObject({ life: null, members: null, named: [] });
    expect(artistFactLines({ ...none, kind: "group" })).toMatchObject({
      life: null,
      members: null,
    });
  });
});

describe("the website's label", () => {
  it("is its address, without the scheme or a leading www", () => {
    expect(siteAddress("http://www.blur.co.uk/")).toBe("blur.co.uk");
    expect(siteAddress("https://Radiohead.com/news?x=1")).toBe("radiohead.com");
    expect(siteAddress("https://music.example.org")).toBe("music.example.org");
  });
});
