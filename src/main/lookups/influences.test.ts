import { describe, expect, it } from "vitest";
import { followersIn } from "./influences";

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
