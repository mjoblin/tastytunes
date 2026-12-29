import { describe, expect, it } from "vitest";
import { letterOf, letterStartsOf, titleLetterOf } from "./letters";

describe("a name's letter", () => {
  it("files The Cure under C, and anything not a letter under #", () => {
    expect(letterOf("The Cure")).toBe("C");
    expect(letterOf("ABBA")).toBe("A");
    expect(letterOf("2 Many DJs")).toBe("#");
  });

  it("files an accented letter under the plain one, and another alphabet's under #", () => {
    for (const [name, letter] of [
      ["Ólafur Arnalds", "O"],
      ["Édith Piaf", "E"],
      ["E\u0301dith Piaf", "E"],
      ["Ænima", "A"],
      ["Кино", "#"],
      ["嵐", "#"],
      ["", "#"],
    ])
      expect(letterOf(name), name).toBe(letter);
  });

  it("files a title under its own first letter, as titles are ordered", () => {
    expect(titleLetterOf("The Wall")).toBe("T");
    expect(titleLetterOf("99 Luftballons")).toBe("#");
  });
});

describe("the A-Z rail's letters", () => {
  it("start each at its first name, a leading The passed over, numbers and signs under #", () => {
    const names = ["2 Many DJs", "ABBA", "Air", "The Cure", "Daft Punk"];
    expect([...letterStartsOf(names)]).toEqual([
      ["#", 0],
      ["A", 1],
      ["C", 3],
      ["D", 4],
    ]);
    expect(letterStartsOf([]).size).toBe(0);
  });
});
