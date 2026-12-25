import { describe, expect, it } from "vitest";
import { relatedTies } from "./relatedTies";

describe("related artists against the library", () => {
  const library = new Set(["glass orchard", "low harbour", "the lanterns"]);
  const ids: Record<string, string> = { "Glass Orchard": "id-1", "Low Harbour": "id-2" };
  const said = (list: Array<{ name: string; mbid?: string | null }>): string[] =>
    relatedTies(list, library, (name) => ids[name]).map(
      (t) => `${t.name}${t.inLibrary ? " library" : ""}${t.namesake ? " namesake" : ""}`,
    );

  it("has the library's first, each part in the order given", () => {
    expect(
      said([{ name: "Kestrel Bay" }, { name: "Low Harbour" }, { name: "The Lanterns" }]),
    ).toEqual(["Low Harbour library", "The Lanterns library", "Kestrel Bay"]);
  });

  it("takes another act by the name of one in the library for a namesake, once both ids are known", () => {
    expect(said([{ name: "Glass Orchard", mbid: "id-9" }])).toEqual(["Glass Orchard namesake"]);
    expect(said([{ name: "Glass Orchard", mbid: "id-1" }])).toEqual(["Glass Orchard library"]);
    // one of the two ids unknown: the name is all there is to go by
    expect(said([{ name: "Glass Orchard", mbid: null }])).toEqual(["Glass Orchard library"]);
    expect(said([{ name: "The Lanterns", mbid: "id-3" }])).toEqual(["The Lanterns library"]);
    expect(said([{ name: "Kestrel Bay", mbid: "id-4" }])).toEqual(["Kestrel Bay"]);
  });
});
