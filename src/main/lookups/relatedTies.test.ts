import { describe, expect, it } from "vitest";
import { plainKey } from "@shared/keys";
import { relatedTies } from "./relatedTies";

describe("related artists against the library", () => {
  const library = new Map(
    ["Glass Orchard", "Low Harbour", "The Lanterns", "Salt N' Ember"].map((n) => [plainKey(n), n]),
  );
  const spelled = (name: string): string | null => library.get(plainKey(name)) ?? null;
  const ids: Record<string, string> = { "Glass Orchard": "id-1", "Low Harbour": "id-2" };
  const byId = (mbid: string | null | undefined): string | null =>
    Object.keys(ids).find((name) => ids[name] === mbid) ?? null;
  const said = (list: Array<{ name: string; mbid?: string | null }>): string[] =>
    relatedTies(list, spelled, byId, (name) => ids[name]).map(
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

  it("knows one by its id under a name the library doesn't have, or has for someone else", () => {
    expect(said([{ name: "The Orchard", mbid: "id-1" }])).toEqual(["Glass Orchard library"]);
    expect(said([{ name: "Low Harbour", mbid: "id-1" }])).toEqual(["Glass Orchard library"]);
    expect(said([{ name: "The Orchard", mbid: null }])).toEqual(["The Orchard"]);
  });

  it("knows one MusicBrainz spells with a curly apostrophe, and names them as the library does", () => {
    expect(said([{ name: "Salt N\u2019 Ember", mbid: "id-5" }])).toEqual(["Salt N' Ember library"]);
    // a namesake keeps the name it came with: it isn't the library's
    expect(said([{ name: "GLASS ORCHARD", mbid: "id-9" }])).toEqual(["GLASS ORCHARD namesake"]);
  });
});
