import { describe, expect, it } from "vitest";
import { bothInLibrary, creditNames } from "./credits";

describe("the names a credit packs", () => {
  it("are split the ways a credit joins names, in order, whatever their case", () => {
    expect(creditNames("Dusk Parade feat. June Vale")).toEqual(["Dusk Parade", "June Vale"]);
    expect(creditNames("A ft B")).toEqual(["A", "B"]);
    expect(creditNames("A FEAT. B")).toEqual(["A", "B"]);
    expect(creditNames("A featuring B vs. C")).toEqual(["A", "B", "C"]);
    expect(creditNames("A & B, C; D")).toEqual(["A", "B", "C", "D"]);
    expect(creditNames("Keane")).toEqual(["Keane"]);
    expect(creditNames("")).toEqual([]);
  });

  it("split a duo's name too, which is why a lookup tries the whole credit first", () => {
    expect(creditNames("Simon & Garfunkel")).toEqual(["Simon", "Garfunkel"]);
  });

  it("stay whole at a word that may be part of a name, with nothing to say it joins two", () => {
    for (const band of [
      "Florence and the Machine",
      "Man with a Mission",
      "Mike + The Mechanics",
      "Chloe x Halle",
      "Lil Nas X",
      "Brand New",
    ])
      expect(creditNames(band)).toEqual([band]);
    expect(creditNames("Iron and Wine feat. Calexico")).toEqual(["Iron and Wine", "Calexico"]);
  });

  it("split there only where both are artists in the library", () => {
    const has = new Set(["florence", "nick cave", "warren ellis", "a", "b", "c"]);
    const joins = bothInLibrary((n) => has.has(n.toLowerCase()));
    expect(creditNames("Florence and the Machine", joins)).toEqual(["Florence and the Machine"]);
    expect(creditNames("Nick Cave and Warren Ellis", joins)).toEqual(["Nick Cave", "Warren Ellis"]);
    // the right side is asked about whole, so a chain of three splits once its last two would
    expect(creditNames("A x B", joins)).toEqual(["A", "B"]);
    expect(creditNames("A with B & C", joins)).toEqual(["A", "B", "C"]);
  });
});
