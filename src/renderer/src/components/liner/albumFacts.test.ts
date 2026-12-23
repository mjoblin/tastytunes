import { describe, expect, it } from "vitest";
import type { AlbumInfo } from "@shared/model";
import { showsAlbumFacts } from "./albumFacts";

const on = (iso: string) => new Date(`${iso}T12:00:00`);
const info = (released: { year: number; month: number; day: number } | null) =>
  ({
    year: "2000",
    wikidataFacts: released ? { released } : null,
  }) as unknown as Pick<AlbumInfo, "year" | "wikidataFacts">;

describe("the Album tab's facts line", () => {
  it("says each thing once: an album the library lacks has it, a library copy only on its day", () => {
    expect(showsAlbumFacts(false, info(null))).toBe(true);
    expect(showsAlbumFacts(true, info({ year: 2000, month: 3, day: 20 }), on("2026-06-01"))).toBe(
      false,
    );
    expect(showsAlbumFacts(true, info({ year: 2000, month: 3, day: 20 }), on("2026-03-20"))).toBe(
      true,
    );
    expect(showsAlbumFacts(true, info(null), on("2026-03-20"))).toBe(false);
  });
});
