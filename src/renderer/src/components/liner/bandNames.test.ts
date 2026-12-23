import { describe, expect, it } from "vitest";
import type { BandMember } from "@shared/model";
import { fitName, initialsOf, sharedSurnames, surnameOf } from "./bandNames";

// A band chart bar's name: as much as the bar holds, never cut. Widths stand in for a measure at
// 6 px a character, so a room of 60 holds ten characters.
const measure = (text: string): number => text.length * 6;
const none = new Set<string>();

const member = (name: string): BandMember => ({
  name,
  id: null,
  begin: "1990",
  end: null,
  ended: false,
  roles: ["drums"],
  additional: false,
});

describe("a bar's name", () => {
  it("is whole where it fits, then the surname, then the initials, then nothing", () => {
    expect(fitName("Dave Grohl", 60, measure, none)).toBe("Dave Grohl");
    expect(fitName("Aaron Burckhard", 60, measure, none)).toBe("Burckhard");
    expect(fitName("Aaron Burckhard", 30, measure, none)).toBe("AB");
    expect(fitName("Aaron Burckhard", 6, measure, none)).toBe("");
  });

  it("tells apart two people who share a surname by an initial", () => {
    const shared = sharedSurnames([member("Liam Gallagher"), member("Noel Gallagher")]);
    expect(shared).toEqual(new Set(["gallagher"]));
    expect(fitName("Liam Gallagher", 72, measure, shared)).toBe("L. Gallagher");
    // one person in two stints shares it with no one
    expect(sharedSurnames([member("Dale Crover"), member("Dale Crover")]).size).toBe(0);
  });

  it("keeps a particle and a suffix with the surname, and has none for one name alone", () => {
    expect(surnameOf("Eddie Van Halen")).toBe("Van Halen");
    expect(surnameOf("Zack de la Rocha")).toBe("de la Rocha");
    expect(surnameOf("Harry Connick Jr.")).toBe("Connick Jr.");
    // a persona's numeral, Roman or not, stays with the name before it
    expect(surnameOf("Papa Emeritus III")).toBe("Emeritus III");
    expect(surnameOf("Papa Emeritus 0")).toBe("Emeritus 0");
    expect(surnameOf("Kenny G")).toBe("G");
    expect(surnameOf("Bono")).toBeNull();
  });

  it("leaves a lower-case particle out of the initials, three at most", () => {
    expect(initialsOf("Aaron Burckhard")).toBe("AB");
    expect(initialsOf("Zack de la Rocha")).toBe("ZR");
    expect(initialsOf("Eddie Van Halen")).toBe("EVH");
    expect(initialsOf("Jean-Michel Jarre")).toBe("JMJ");
  });
});
