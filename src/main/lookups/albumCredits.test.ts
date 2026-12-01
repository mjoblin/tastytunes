import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { creditGrid } from "./albumCredits";
import type { MbReleaseAnswer } from "./releaseMatch";

// Who played on which track, from a matched release's kept answer: MusicBrainz's answer for
// Blur's The Best Of (its recordings credited player by player, instrument by instrument).
const bestOf = JSON.parse(
  readFileSync(
    join(__dirname, "__fixtures__", "musicbrainz-release-blur-the-best-of.json"),
    "utf8",
  ),
) as MbReleaseAnswer;

describe("who played on which track", () => {
  const grid = creditGrid(bestOf, "Blur");

  it("has the release's tracks across, numbered and titled in running order", () => {
    expect(grid?.tracks).toHaveLength(18);
    expect(grid?.tracks[0]).toEqual({ number: "1", title: "Beetlebum" });
  });

  it("has a row a person a kind of credit, players first, each with what they did on each track", () => {
    const damon = grid?.people.find((p) => p.name === "Damon Albarn" && p.kind === "performers");
    expect(damon).toBeDefined();
    const first = damon?.on.find((c) => c.track === 0);
    expect(first?.roles.some((r) => /guitar/i.test(r))).toBe(true);
    expect(first?.roles.some((r) => /organ|keyboard|piano/i.test(r))).toBe(true);
    const kinds = grid?.people.map((p) => p.kind) ?? [];
    expect(kinds.indexOf("performers")).toBe(0);
    expect(kinds.lastIndexOf("performers")).toBeLessThan(
      Math.max(kinds.indexOf("writing"), kinds.indexOf("production")),
    );
    expect(grid?.people.some((p) => p.name === "John Smith" && p.kind === "production")).toBe(true);
  });

  it("leaves out the album's own artist, a row for its credit line", () => {
    expect(grid?.people.some((p) => p.name === "Blur")).toBe(false);
  });

  it("puts the release's own credits on every track, and is nothing when no recording names anyone", () => {
    const track = (n: number, relations: unknown[] = []) => ({
      position: n,
      number: String(n),
      title: `Song ${n}`,
      recording: { id: `r${n}`, relations },
    });
    const player = {
      type: "instrument",
      attributes: ["bass guitar"],
      artist: { id: "p1", name: "Bassist" },
    };
    const producer = { type: "producer", artist: { id: "p2", name: "The Producer" } };
    const answer = {
      id: "rel",
      relations: [producer],
      media: [{ position: 1, tracks: [track(1, [player]), track(2), track(3, [player])] }],
    } as unknown as MbReleaseAnswer;
    const g = creditGrid(answer, "Band");
    expect(g?.people.find((p) => p.name === "Bassist")?.on.map((c) => c.track)).toEqual([0, 2]);
    expect(g?.people.find((p) => p.name === "The Producer")?.on.map((c) => c.track)).toEqual([
      0, 1, 2,
    ]);
    const bare = {
      ...answer,
      media: [{ position: 1, tracks: [track(1), track(2)] }],
    } as unknown as MbReleaseAnswer;
    expect(creditGrid(bare, "Band")).toBeNull();
  });
});
