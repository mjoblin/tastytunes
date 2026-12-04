import { describe, expect, it } from "vitest";
import type { ReleaseScan } from "@shared/model";
import { beyondTheFront } from "./scanTypes";

const scan = (...types: string[]): ReleaseScan => ({
  types,
  comment: null,
  url: "https://x/1.jpg",
});

describe("a booklet beyond the front cover", () => {
  it("is none for no scans or the front alone", () => {
    expect(beyondTheFront(null)).toBe(false);
    expect(beyondTheFront([])).toBe(false);
    expect(beyondTheFront([scan("Front")])).toBe(false);
  });

  it("is there for a back, booklet pages, a disc, or a scan not typed", () => {
    expect(beyondTheFront([scan("Front"), scan("Back")])).toBe(true);
    expect(beyondTheFront([scan("Booklet")])).toBe(true);
    expect(beyondTheFront([scan("Front", "Booklet")])).toBe(true);
    expect(beyondTheFront([scan()])).toBe(true);
  });
});
