import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { creditIn, pictureCredit } from "./pictureCredit";

// A picture's credit: the author and license from the file's metadata on Commons, the author's
// link set as plain words; nothing for a file that names neither, or a picture from elsewhere.
const answer = (meta: Record<string, { value: string }>) => ({
  query: { pages: { "1": { imageinfo: [{ extmetadata: meta }] } } },
});

afterEach(() => vi.unstubAllGlobals());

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

  it("is asked for a photo at each address Wikimedia hands out", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", (url: string | URL) => {
      asked.push(String(url));
      const meta = { Artist: { value: "Jane" }, LicenseShortName: { value: "CC BY 4.0" } };
      return Promise.resolve(new Response(JSON.stringify(answer(meta)), { status: 200 }));
    });
    for (const [host, file] of [
      ["upload", "One"],
      ["thumb", "Two"],
    ]) {
      const url = `https://${host}.wikimedia.org/wikipedia/commons/thumb/5/5a/${file}.jpg/330px-${file}.jpg?utm_source=en.wikipedia.org`;
      expect(await pictureCredit(url), host).toEqual({ author: "Jane", license: "CC BY 4.0" });
    }
    expect(asked).toHaveLength(2);
    expect(asked[1]).toContain(encodeURIComponent("File:Two.jpg"));
  });

  it("is nothing for a file that names neither, or a picture from elsewhere", async () => {
    expect(creditIn(answer({}))).toBeNull();
    expect(creditIn(null)).toBeNull();
    expect(await pictureCredit("https://example.com/photo.jpg")).toBeNull();
  });
});
