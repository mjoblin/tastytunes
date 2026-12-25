import { describe, expect, it } from "vitest";
import { FACT_SEP } from "@shared/model";
import { linkLine, ownerOf } from "./connectionLine";

const row = (people: Array<{ name: string; role: string | null }>, artist = "Morrissey") => ({
  artist,
  people,
  albums: [],
});

/** A line of facts as it is written, the plain dots here standing for the separator. */
const facts = (line: string): string => line.replaceAll(" · ", FACT_SEP);

describe("a Connections card's line", () => {
  it("names a person on both artists' records with their role", () => {
    expect(linkLine(row([{ name: "Stephen Street", role: "Producer" }]), "Blur")).toBe(
      "Through Stephen Street, producer",
    );
  });

  it("joins two such people, and never more", () => {
    expect(
      linkLine(
        row([
          { name: "Stephen Street", role: "Producer" },
          { name: "John Smith", role: "Engineer" },
          { name: "Third Person", role: "Mixer" },
        ]),
        "Blur",
      ),
    ).toBe("Through Stephen Street, producer, and John Smith, engineer");
  });

  it("says a person on this artist's albums with records of their own is on its albums", () => {
    expect(linkLine(row([{ name: "Graham Coxon", role: null }]), "Blur")).toBe("On Blur's albums");
    // in main's order (creditIndex workedWith): everyone shared first, the own link last
    expect(
      linkLine(
        row(
          [
            { name: "Stephen Street", role: "Producer" },
            { name: "John Smith", role: "Engineer" },
            { name: "Graham Coxon", role: null },
          ],
          "Graham Coxon",
        ),
        "Blur",
      ),
    ).toBe(facts("On Blur's albums · Through Stephen Street, producer"));
  });

  it("never names the card's own artist as the link to them", () => {
    expect(
      linkLine(
        row(
          [
            { name: "Graham Coxon", role: "Guitar" },
            { name: "Stephen Street", role: "Producer" },
            { name: "Graham Coxon", role: null },
          ],
          "Graham Coxon",
        ),
        "Blur",
      ),
    ).toBe(facts("On Blur's albums · Through Stephen Street, producer"));
    expect(linkLine(row([{ name: "Graham Coxon", role: "Guitar" }], "Graham Coxon"), "Blur")).toBe(
      "",
    );
  });

  it("makes an owner of a name ending in s with an apostrophe alone", () => {
    expect(ownerOf("The Smiths")).toBe("The Smiths'");
    expect(ownerOf("Radiohead")).toBe("Radiohead's");
  });
});
