import { describe, expect, it } from "vitest";
import { artSrc, drawSrc } from "./artSrc";

const own = "/art/0123456789abcdef01234567";

describe("the picture a draw asks for", () => {
  it("asks the display server for a small copy at a list's sizes, the picture as it is past them", () => {
    // a page's row (52 CSS px) and a card (up to 240)
    expect(artSrc(own, 52)).toBe(`${own}?size=thumb`);
    expect(artSrc(own, 160)).toBe(`${own}?size=thumb`);
    expect(artSrc(own, 240)).toBe(`${own}?size=card`);
    // the cover, drawn large
    expect(artSrc(own, 241)).toBe(own);
    expect(artSrc(own, 1200)).toBe(own);
  });

  it("draws every other server's picture through the window's thumbnail cache at the same tiers", () => {
    const url = "http://192.168.1.5:9000/art/1.jpg";
    const u = encodeURIComponent(url);
    expect(artSrc(url, 52)).toBe(`tt-art://thumb/thumb/${u}?u=${u}`);
    expect(artSrc(url, 240, "k")).toBe(`tt-art://thumb/card/k?u=${u}`);
    // drawn larger: as it is, through main all the same
    expect(artSrc(url, 241)).toBe(`tt-art://whole/?u=${u}`);
  });

  it("asks main for every address on a network, one that a server sizes itself too", () => {
    const sized = "http://192.168.1.5:26125/aa/12/cover.jpg";
    expect(artSrc(sized, 240)).toBe(`tt-art://whole/?u=${encodeURIComponent(`${sized}?size=480`)}`);
    expect(drawSrc("HTTPS://example.com/a b.jpg")).toBe(
      "tt-art://whole/?u=HTTPS%3A%2F%2Fexample.com%2Fa%20b.jpg",
    );
    // once, however many hands it passes through
    expect(drawSrc(drawSrc(sized))).toBe(drawSrc(sized));
    for (const own of ["data:image/png;base64,AA", "blob:x", "tt-art://picked/a.jpg", "/art/1"])
      expect(drawSrc(own)).toBe(own);
    expect(drawSrc(null)).toBeNull();
  });

  it("passes what is already local, and nothing for no picture", () => {
    expect(artSrc("data:image/png;base64,AA", 52)).toBe("data:image/png;base64,AA");
    expect(artSrc("tt-art://picked/a.jpg", 52)).toBe("tt-art://picked/a.jpg");
    expect(artSrc(null, 52)).toBeNull();
  });
});
