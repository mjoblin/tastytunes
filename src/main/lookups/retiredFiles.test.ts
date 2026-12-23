import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { removeRetiredFiles } from "./retiredFiles";

const cacheOf = (...files: string[]): string => {
  const dir = mkdtempSync(join(tmpdir(), "tt-retired-"));
  for (const f of files) writeFileSync(join(dir, f), "{}");
  return dir;
};

describe("the files caches have moved from", () => {
  it("go once what replaced them is there", () => {
    const dir = cacheOf("analysis.json", "analysis-index.json", "lyrics.json", "lyrics2.json");
    expect(removeRetiredFiles(dir)).toEqual(["analysis.json", "lyrics.json"]);
    expect(readdirSync(dir).sort()).toEqual(["analysis-index.json", "lyrics2.json"]);
    expect(removeRetiredFiles(dir)).toEqual([]);
  });

  it("stay for a cache not moved yet, and nothing else is touched", () => {
    const dir = cacheOf("coverart.json", "track.json", "radiocover-index.json");
    expect(removeRetiredFiles(dir)).toEqual([]);
    expect(readdirSync(dir)).toHaveLength(3);
    expect(removeRetiredFiles(join(dir, "none"))).toEqual([]);
  });
});
