import { describe, expect, it } from "vitest";
import type { MediaNode } from "@shared/model";
import { inListingOrder } from "./listingOrder";

const n = (title: string, over: Partial<MediaNode> = {}): MediaNode =>
  ({ id: title, title, ...over }) as MediaNode;
const list = [
  n("Cedar", { artist: "The Mock Artists", year: "2001" }),
  n("Amber", { year: "2020" }),
  n("Birch", { artist: "Lone Cassette" }),
];
const titles = (l: MediaNode[]): string => l.map((x) => x.title[0]).join("");

describe("a listing's order", () => {
  it.each([
    ["server", "CAB"],
    ["title", "ABC"],
    // (by the name without its article, one with no artist last)
    ["artist", "BCA"],
    // (newest first, one with no year last)
    ["year", "ACB"],
  ] as const)("by %s", (sort, want) => {
    expect(titles(inListingOrder(list, sort, false))).toBe(want);
    expect(titles(inListingOrder(list, sort, true))).toBe([...want].reverse().join(""));
  });

  it("leaves the listing itself as the server gave it", () => {
    inListingOrder(list, "title", true);
    expect(titles(list)).toBe("CAB");
  });
});
