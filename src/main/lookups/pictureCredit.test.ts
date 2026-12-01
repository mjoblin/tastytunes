import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { creditIn, pictureCredit } from "./pictureCredit";

// A picture's credit: the author and license from the file's metadata on Commons, the author's
// link set as plain words; nothing for a file that names neither, or a picture from elsewhere.
const answer = (meta: Record<string, { value: string }>) => ({
  query: { pages: { "1": { imageinfo: [{ extmetadata: meta }] } } },
});

describe("pictureCredit", () => {
  it("reads the author as words and the license's short name", () => {
    expect(
      creditIn(
        answer({
          Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:X">Jane &amp; Co</a>' },
          LicenseShortName: { value: "CC BY-SA 4.0" },
        }),
      ),
    ).toEqual({ author: "Jane & Co", license: "CC BY-SA 4.0" });
  });

  it("reads a real Commons answer, and is nothing with half a credit", () => {
    // the lead photo of Blur's Wikipedia article, as Commons answers for it (asked 2026-11-30)
    const real = JSON.parse(
      readFileSync(
        join(__dirname, "__fixtures__", "commons-extmetadata-blur-wembley.json"),
        "utf8",
      ),
    ) as { query: { pages: Record<string, { imageinfo: Array<{ extmetadata: object }> }> } };
    expect(creditIn(real)).toEqual({ author: "Raph_PH", license: "CC BY 2.0" });
    const meta = Object.values(real.query.pages)[0].imageinfo[0].extmetadata as Record<
      string,
      { value: string }
    >;
    // the license alone, or the author alone, is not a credit to show a photo large with
    expect(creditIn(answer({ LicenseShortName: meta.LicenseShortName }))).toBeNull();
    expect(creditIn(answer({ Artist: meta.Artist }))).toBeNull();
  });

  it("is nothing for a file that names neither, or a picture from elsewhere", async () => {
    expect(creditIn(answer({}))).toBeNull();
    expect(creditIn(null)).toBeNull();
    expect(await pictureCredit("https://example.com/photo.jpg")).toBeNull();
  });
});
