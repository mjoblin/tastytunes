import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Each copy's match, kept for good: by its key AND its length, so two albums alike in artist,
// title, track count and format (two self-titled records, a CD and its remaster) each keep their
// own; and an entry a later version wrote, in a shape this one doesn't read, written back as it
// was and left settled.
const file = (): string => join(app.getPath("userData"), "album-matches.json");
const R1 = "11111111-1111-4111-8111-111111111111";
const R2 = "22222222-2222-4222-8222-222222222222";
// Weezer's Blue Album and Green Album as CD rips: one key, ten tracks each, 41 and 28 minutes
const blue = { key: "weezer|weezer|10|44100|16", secs: 2464, tracks: 10 };
const green = { key: "weezer|weezer|10|44100|16", secs: 1683, tracks: 10 };

let store: typeof import("./albumMatches");

beforeEach(async () => {
  rmSync(file(), { force: true });
  vi.resetModules();
  store = await import("./albumMatches");
});

describe("the album matches file", () => {
  it("keeps a match a length under one key, so a choice on one album leaves the other's", () => {
    store.setMatch(blue, { release: R1, how: "tags", at: 1 });
    store.setMatch(green, { release: R2, how: "tracklist", at: 2 });
    expect(store.matchOf(blue)?.release).toBe(R1);
    expect(store.matchOf(green)?.release).toBe(R2);
    store.setMatch(green, { release: R1, how: "chosen", at: 3, chosen: true });
    expect(store.matchOf(blue)).toMatchObject({ release: R1, how: "tags" });
    store.clearMatch(green);
    expect(store.matchOf(green)).toBeUndefined();
    expect(store.matchOf(blue)?.release).toBe(R1);
  });

  it("writes a short list under the key, and reads it back", async () => {
    store.setMatch(blue, { release: R1, how: "tags", at: 1 });
    store.setMatch(green, { release: R2, how: "tags", at: 2 });
    vi.resetModules();
    const again = await import("./albumMatches");
    expect(again.matchOf(blue)?.release).toBe(R1);
    expect(again.matchOf(green)?.release).toBe(R2);
  });

  it("moves every match of a release joined into another to that one, a choice still a choice", () => {
    const other = { key: "blur|parklife|16|44100|16", secs: 3160, tracks: 16 };
    store.setMatch(blue, { release: R1, how: "tags", at: 1, medium: 2 });
    store.setMatch(green, { release: R2, how: "tags", at: 2 });
    store.setMatch(other, { release: R1, how: "chosen", at: 3, chosen: true });
    const R3 = "33333333-3333-4333-8333-333333333333";
    expect(store.moveRelease(R1, R3)).toBe(true);
    expect(store.matchOf(blue)).toEqual({
      release: R3,
      how: "tags",
      at: 1,
      medium: 2,
      secs: blue.secs,
    });
    expect(store.matchOf(green)?.release).toBe(R2);
    expect(store.matchOf(other)).toMatchObject({ release: R3, how: "chosen", chosen: true });
    expect(store.moveRelease(R1, R3)).toBe(false);
  });

  it("reads a match made before lengths were kept as any length's", async () => {
    writeFileSync(file(), JSON.stringify({ [blue.key]: { release: R1, how: "tags", at: 1 } }));
    vi.resetModules();
    const old = await import("./albumMatches");
    expect(old.matchOf(green)?.release).toBe(R1);
  });

  it("leaves a later version's entry settled: kept as it was, never matched or chosen over", async () => {
    const later = { release: R1, how: "fingerprint", at: 1, confidence: 0.97 };
    writeFileSync(file(), JSON.stringify({ [blue.key]: later }));
    vi.resetModules();
    const m = await import("./albumMatches");
    expect(m.heldByLater(blue)).toBe(true);
    expect(m.matchOf(blue)).toBeUndefined();
    expect(m.setMatch(blue, { release: R2, how: "chosen", at: 2, chosen: true })).toBe(false);
    // another copy's match is written, and the later entry with it, as it was
    m.setMatch(
      { key: "other|album|9|44100|16", secs: 2000, tracks: 9 },
      {
        release: R2,
        how: "tags",
        at: 3,
      },
    );
    const saved = JSON.parse(readFileSync(file(), "utf8")) as Record<string, unknown>;
    expect(saved[blue.key]).toEqual(later);
  });
});
