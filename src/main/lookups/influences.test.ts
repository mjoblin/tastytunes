import { describe, expect, it } from "vitest";
import { followersIn, peopleIn, picturesByMbidIn } from "./influences";

// Who names an artist as an influence, from Wikidata's query service's answer (its bindings, an
// item and its label each), each once, a row whose label is only its id left unnamed.
describe("who names an artist as an influence", () => {
  it("are the answer's items, each once, unnamed where the label is only the id", () => {
    const body = {
      results: {
        bindings: [
          {
            item: { value: "http://www.wikidata.org/entity/Q1" },
            itemLabel: { value: "Band One" },
          },
          { item: { value: "http://www.wikidata.org/entity/Q2" }, itemLabel: { value: "Q2" } },
          {
            item: { value: "http://www.wikidata.org/entity/Q1" },
            itemLabel: { value: "Band One" },
          },
          { item: { value: "not an entity" } },
        ],
      },
    };
    expect(followersIn(body)).toEqual([
      { id: "Q1", name: "Band One" },
      { id: "Q2", name: null },
    ]);
    expect(followersIn(null)).toEqual([]);
  });
});

// The related artists' ids and picture files, from the query service's answer for several entries
// at once (a row per id and picture pair, an entry with neither absent); the files are given
// Commons' own thumbnail addresses after (commons.test).
describe("who the related artists are", () => {
  it("gives each entry its first MusicBrainz id and picture file", () => {
    const body = {
      results: {
        bindings: [
          {
            item: { value: "http://www.wikidata.org/entity/Q11" },
            mbid: { value: "8BFAC288-CCC5-448D-9573-C33EA2AA5C30" },
            img: { value: "http://commons.wikimedia.org/wiki/Special:FilePath/Stage%20photo.jpg" },
          },
          {
            item: { value: "http://www.wikidata.org/entity/Q11" },
            mbid: { value: "00000000-0000-0000-0000-000000000000" },
          },
          { item: { value: "http://www.wikidata.org/entity/Q12" }, mbid: { value: "not-an-id" } },
        ],
      },
    };
    const got = peopleIn(body);
    expect(got.get("Q11")).toEqual({
      mbid: "8bfac288-ccc5-448d-9573-c33ea2aa5c30",
      file: "Stage photo.jpg",
    });
    expect(got.get("Q12")).toEqual({ mbid: null, file: null });
    expect(got.has("Q13")).toBe(false);
    expect(peopleIn({}).size).toBe(0);
  });
});

// The similar artists' picture files, by their MusicBrainz ids, from one query of the service.
describe("pictures for artists known by their MusicBrainz ids", () => {
  it("gives each id its first picture file, an id with none null", () => {
    const body = {
      results: {
        bindings: [
          {
            mbid: { value: "5b11f4ce-a62d-471e-81fc-a69a8278c7da" },
            img: { value: "http://commons.wikimedia.org/wiki/Special:FilePath/Band%201991.jpg" },
          },
          { mbid: { value: "8bfac288-ccc5-448d-9573-c33ea2aa5c30" } },
        ],
      },
    };
    const got = picturesByMbidIn(body);
    expect(got.get("5b11f4ce-a62d-471e-81fc-a69a8278c7da")).toBe("Band 1991.jpg");
    expect(got.get("8bfac288-ccc5-448d-9573-c33ea2aa5c30")).toBeNull();
  });
});
