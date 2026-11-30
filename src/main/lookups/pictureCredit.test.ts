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

  it("is nothing for a file that names neither, or a picture from elsewhere", async () => {
    expect(creditIn(answer({}))).toBeNull();
    expect(creditIn(null)).toBeNull();
    expect(await pictureCredit("https://example.com/photo.jpg")).toBeNull();
  });
});
