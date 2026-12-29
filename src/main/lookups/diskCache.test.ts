import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiskCache, lookupCacheStats, registerCache } from "./diskCache";

const fileOf = (name: string): string => join(app.getPath("userData"), "cache", `${name}.json`);

describe("a disk cache's reads", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("never write the file on their own, and the quit's flush keeps their bump", () => {
    const cache = new DiskCache<string>("readsdontwrite", 10);
    cache.set("a", "one");
    cache.flush();
    const file = fileOf("readsdontwrite");
    expect(existsSync(file)).toBe(true);
    const before = (
      JSON.parse(readFileSync(file, "utf8")) as { entries: [string, { at: number }][] }
    ).entries[0][1].at;
    rmSync(file);

    vi.setSystemTime(Date.now() + 60_000);
    expect(cache.get("a")).toBe("one");
    vi.advanceTimersByTime(10_000);
    // a read alone wrote nothing
    expect(existsSync(file)).toBe(false);

    cache.flush();
    const after = (
      JSON.parse(readFileSync(file, "utf8")) as { entries: [string, { at: number }][] }
    ).entries[0][1].at;
    expect(after).toBeGreaterThan(before);
  });

  it("let a later write carry the bump", () => {
    const cache = new DiskCache<string>("bumpcarried", 10);
    cache.set("a", "one");
    cache.flush();
    vi.setSystemTime(Date.now() + 60_000);
    const readAt = Date.now();
    cache.get("a");
    cache.set("b", "two");
    vi.advanceTimersByTime(10_000);
    const entries = new Map(
      (
        JSON.parse(readFileSync(fileOf("bumpcarried"), "utf8")) as {
          entries: [string, { at: number }][];
        }
      ).entries,
    );
    expect(entries.get("a")?.at).toBe(readAt);
    expect(entries.has("b")).toBe(true);
  });

  it("flush nothing when nothing changed", () => {
    const cache = new DiskCache<string>("nothingchanged", 10);
    cache.set("a", "one");
    cache.flush();
    rmSync(fileOf("nothingchanged"));
    cache.flush();
    expect(existsSync(fileOf("nothingchanged"))).toBe(false);
  });
});

describe("a disk cache's own version", () => {
  it("sets aside a file saved under another version, once, and keeps its own", () => {
    const old = new DiskCache<string | null>("versioned", 10);
    old.set("blur|song 2", null);
    old.flush();
    const raised = new DiskCache<string | null>("versioned", 10, 2);
    // the old file's settled none is gone: nothing is known, so the track is asked again
    expect(raised.has("blur|song 2")).toBe(false);
    raised.set("blur|song 2", "found");
    raised.flush();
    expect(
      (JSON.parse(readFileSync(fileOf("versioned"), "utf8")) as { version: number }).version,
    ).toBe(2);
    const again = new DiskCache<string | null>("versioned", 10, 2);
    expect(again.get("blur|song 2")).toBe("found");
    rmSync(fileOf("versioned"), { force: true });
  });
});

describe("what a disk cache keeps", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const later = (): unknown => vi.setSystemTime(Date.now() + 1000);

  it("over its size, lets go of what was looked at longest ago", () => {
    const cache = new DiskCache<number>("capped", 2);
    for (const [i, k] of ["a", "b"].entries()) {
      cache.set(k, i);
      later();
    }
    cache.get("a");
    later();
    cache.set("c", 3);
    expect(cache.keys().sort()).toEqual(["a", "c"]);
  });

  it("tells a none kept from nothing known, and says when the none was kept", () => {
    const cache = new DiskCache<number>("misses", 10);
    const now = Date.now();
    cache.set("none", null);
    cache.set("one", 1);
    expect([cache.get("none"), cache.get("one"), cache.get("other")]).toEqual([null, 1, undefined]);
    later();
    cache.get("none");
    expect([cache.missAt("none"), cache.missAt("one"), cache.missAt("other")]).toEqual([
      now,
      undefined,
      undefined,
    ]);
    expect(cache.snapshot()).toEqual([["one", 1]]);
    cache.delete("none");
    expect(cache.has("none")).toBe(false);
  });

  it("writes once a while after the first of several, and a delete as a set", () => {
    const cache = new DiskCache<number>("written", 10);
    const file = fileOf("written");
    const kept = (): string[] =>
      (JSON.parse(readFileSync(file, "utf8")) as { entries: [string][] }).entries.map((e) => e[0]);
    cache.set("a", 1);
    vi.advanceTimersByTime(1500);
    cache.set("b", 2);
    expect(existsSync(file)).toBe(false);
    vi.advanceTimersByTime(500);
    expect(kept()).toEqual(["a", "b"]);
    cache.delete("a");
    vi.advanceTimersByTime(2000);
    expect(kept()).toEqual(["b"]);
    // one that wasn't there writes nothing
    rmSync(file);
    cache.delete("gone");
    vi.advanceTimersByTime(5000);
    expect(existsSync(file)).toBe(false);
  });

  it("cleared, is empty here and on disk, and a write that was waiting never comes", () => {
    const cache = new DiskCache<number>("cleared", 10);
    cache.set("a", 1);
    cache.flush();
    expect(cache.stats().entries).toBe(1);
    expect(cache.stats().bytes).toBeGreaterThan(0);
    cache.set("b", 2);
    cache.clear();
    vi.advanceTimersByTime(5000);
    expect(existsSync(fileOf("cleared"))).toBe(false);
    expect(cache.stats()).toEqual({ entries: 0, bytes: 0 });
  });

  it("starts empty over a file that isn't one", () => {
    const file = fileOf("torn");
    writeFileSync(file, "{torn");
    expect(new DiskCache("torn", 10).keys()).toEqual([]);
    writeFileSync(file, JSON.stringify({ version: 1, entries: "none" }));
    expect(new DiskCache("torn", 10).keys()).toEqual([]);
  });

  it("counts every cache in the one row, those of another kind too", () => {
    const before = lookupCacheStats();
    registerCache({
      stats: () => ({ entries: 5, bytes: 50 }),
      clear: () => {},
      flush: () => {},
    });
    const after = lookupCacheStats();
    expect([after.entries - before.entries, after.bytes - before.bytes]).toEqual([5, 50]);
  });
});
