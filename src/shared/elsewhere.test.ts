import { describe, expect, it } from "vitest";
import { radioLine } from "./elsewhere";

describe("a station that sends the artist apart from the song", () => {
  it("has the artist put before the song, one named after the artist too", () => {
    expect(radioLine("It Wasn't Me", "Shaggy", "Paradise")).toBe("Shaggy - It Wasn't Me");
    expect(radioLine("Talk Talk", "Talk Talk", "Paradise")).toBe("Talk Talk - Talk Talk");
    expect(radioLine("Hey Bo Diddley", "Bo Diddley", "Paradise")).toBe(
      "Bo Diddley - Hey Bo Diddley",
    );
  });

  it("keeps a title that already names the artist, or whose artist is the station", () => {
    for (const title of ["Shaggy - It Wasn't Me", "It Wasn't Me by Shaggy", "Shaggy-It Wasn't Me"])
      expect(radioLine(title, "Shaggy", "Paradise")).toBe(title);
    expect(radioLine("Morning Show", "Paradise", "Paradise")).toBe("Morning Show");
    expect(radioLine("Morning Show", null, "Paradise")).toBe("Morning Show");
  });
});
