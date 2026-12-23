import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extrasOf, logosOf, mbidOf, photosOf } from "./fanart";

describe("fanart.tv's artist photos", () => {
  it("are looked up by the MusicBrainz id at the end of the artist's MusicBrainz page", () => {
    expect(mbidOf("https://musicbrainz.org/artist/a74b1b7f-71a5-4011-9441-d0b5e4122711")).toBe(
      "a74b1b7f-71a5-4011-9441-d0b5e4122711",
    );
    expect(mbidOf("https://musicbrainz.org/artist/a74b1b7f-71a5-4011-9441-d0b5e4122711?x=1")).toBe(
      "a74b1b7f-71a5-4011-9441-d0b5e4122711",
    );
    expect(mbidOf("https://musicbrainz.org/release/abc")).toBeNull();
    expect(mbidOf(null)).toBeNull();
  });

  it("are the artist's square photos, most liked first, each once, web addresses only", () => {
    const body = {
      name: "Band",
      artistthumb: [
        { url: "https://assets.fanart.tv/fanart/a.jpg", likes: "1" },
        { url: "https://assets.fanart.tv/fanart/b.jpg", likes: "7" },
        { url: "https://assets.fanart.tv/fanart/a.jpg", likes: "0" },
        { url: "javascript:alert(1)", likes: "9" },
      ],
      artistbackground: [{ url: "https://assets.fanart.tv/fanart/wide.jpg", likes: "50" }],
    };
    expect(photosOf(body)).toEqual([
      "https://assets.fanart.tv/fanart/b.jpg",
      "https://assets.fanart.tv/fanart/a.jpg",
    ]);
    expect(photosOf({ albums: {} })).toEqual([]);
    expect(photosOf(null)).toEqual([]);
  });
});

describe("fanart.tv's artist logos", () => {
  it("are the HD ones first, then the standard, each in the reader's language first and most liked first, each once", () => {
    const body = {
      hdmusiclogo: [
        { url: "https://assets.fanart.tv/fanart/hd-ja.png", likes: "9", lang: "ja" },
        { url: "https://assets.fanart.tv/fanart/hd-a.png", likes: "1", lang: "en" },
        { url: "https://assets.fanart.tv/fanart/hd-b.png", likes: "4", lang: "00" },
      ],
      musiclogo: [
        { url: "https://assets.fanart.tv/fanart/std.png", likes: "20" },
        { url: "https://assets.fanart.tv/fanart/hd-a.png", likes: "0" },
        { url: "data:image/png;base64,AAAA", likes: "99" },
      ],
      artistthumb: [{ url: "https://assets.fanart.tv/fanart/photo.jpg", likes: "50" }],
    };
    expect(logosOf(body)).toEqual([
      "https://assets.fanart.tv/fanart/hd-b.png",
      "https://assets.fanart.tv/fanart/hd-a.png",
      "https://assets.fanart.tv/fanart/hd-ja.png",
      "https://assets.fanart.tv/fanart/std.png",
    ]);
    expect(logosOf({ artistthumb: [] })).toEqual([]);
    expect(logosOf(null)).toEqual([]);
  });
});

describe("what a fanart.tv key adds: backdrops and disc art", () => {
  // fanart.tv's answer for Weezer (asked 2026-11-30 with the owner's own key; no key in it): 19
  // backdrops, and disc art for 15 of its 73 albums by release group
  const weezer = JSON.parse(
    readFileSync(join(__dirname, "__fixtures__", "fanart-artist-weezer.json"), "utf8"),
  ) as unknown;

  it("keeps the backdrops most liked first, a copyright named only when fanart.tv knows it", () => {
    const { backdrops } = extrasOf(weezer);
    expect(backdrops).toHaveLength(19);
    expect(backdrops.every((b) => b.url.startsWith("https://assets.fanart.tv/"))).toBe(true);
    expect(backdrops.some((b) => b.credit === "Unknown")).toBe(false);
    const likes = (u: string): number =>
      Number(
        (
          weezer as { artistbackground: Array<{ url: string; likes: string }> }
        ).artistbackground.find((b) => b.url === u)?.likes ?? 0,
      );
    expect(likes(backdrops[0].url)).toBeGreaterThanOrEqual(likes(backdrops[1].url));
  });

  it("keeps each album's disc art by its release group, disc 1 most liked first", () => {
    const { discs } = extrasOf(weezer);
    expect(Object.keys(discs)).toHaveLength(15);
    // Pinkerton's, of its two
    expect(discs["385f30e2-0483-355d-aded-23e66aa20f87"]?.[0]).toBe(
      "https://assets.fanart.tv/fanart/pinkerton-4e7db962a5697.png",
    );
    // the Blue Album has none there
    expect(discs["c7b245c9-8099-32ea-af95-893acedde2cf"]).toBeUndefined();
  });
});
