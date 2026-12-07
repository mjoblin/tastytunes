import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { getPath: () => "/tmp/tastytunes-test", isPackaged: false } }));

// Commons' answer for several files at a card's size: each page's thumbnail, found back by the
// file name asked through the answer's normalized titles (a lower-case first letter, underscores).
describe("Commons files at a card's size", () => {
  it("gives each file asked its thumbnail address, through the normalized titles", async () => {
    const { thumbsIn } = await import("./commons");
    const body = {
      query: {
        normalized: [{ from: "File:stage_photo.jpg", to: "File:Stage photo.jpg" }],
        pages: {
          "11": {
            title: "File:Stage photo.jpg",
            imageinfo: [
              {
                url: "https://upload.example/a/ab/Stage_photo.jpg",
                thumburl: "https://upload.example/thumb/a/ab/Stage_photo.jpg/320px-Stage_photo.jpg",
              },
            ],
          },
          "-1": { title: "File:Gone.jpg", missing: "" },
        },
      },
    };
    const got = thumbsIn(body, ["stage_photo.jpg", "Gone.jpg"]);
    expect(got.get("stage_photo.jpg")).toBe(
      "https://upload.example/thumb/a/ab/Stage_photo.jpg/320px-Stage_photo.jpg",
    );
    expect(got.has("Gone.jpg")).toBe(false);
    expect(thumbsIn({}, ["x.jpg"]).size).toBe(0);
  });
});
