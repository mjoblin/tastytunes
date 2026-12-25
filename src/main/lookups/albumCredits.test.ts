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
  const grid = creditGrid(bestOf);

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

  it("leaves out a band credited as the album's artist, its members kept", () => {
    expect(grid?.people.some((p) => p.name === "Blur")).toBe(false);
    expect(grid?.people.some((p) => p.name === "Graham Coxon")).toBe(true);
  });

  it("has only a copy's own disc of a set: its tracks across, and who is on them", () => {
    const on = (name: string) => [
      { type: "instrument", attributes: ["guitar"], artist: { id: `id-${name}`, name } },
    ];
    const track = (position: number, title: string, name: string) => ({
      position,
      number: String(position),
      title,
      recording: { id: title, relations: on(name) },
    });
    const set = {
      id: "set",
      relations: [{ type: "producer", artist: { id: "id-p", name: "Pat Producer" } }],
      media: [
        { position: 1, tracks: [track(1, "One", "Ann"), track(2, "Two", "Ann")] },
        { position: 2, tracks: [track(1, "Three", "Bo")] },
      ],
    } as unknown as MbReleaseAnswer;
    expect(creditGrid(set)?.tracks).toHaveLength(3);
    const second = creditGrid(set, 2);
    expect(second?.tracks).toEqual([{ number: "1", title: "Three" }]);
    expect(second?.people.map((p) => [p.name, p.on.map((c) => c.track)])).toEqual([
      ["Bo", [0]],
      ["Pat Producer", [0]],
    ]);
  });

  it("keeps a solo artist's own credits on their own album", () => {
    // Jeff Buckley's Grace as MusicBrainz answers it (asked 2026-11-30): a person, not a band
    const grace = JSON.parse(
      readFileSync(
        join(__dirname, "__fixtures__", "musicbrainz-release-jeff-buckley-grace.json"),
        "utf8",
      ),
    ) as MbReleaseAnswer;
    const g = creditGrid(grace);
    const jeff = g?.people.filter((p) => p.name === "Jeff Buckley").map((p) => p.kind);
    expect(jeff).toEqual(expect.arrayContaining(["performers", "writing"]));
    // "Grace" was co-written: its writers are both of them, not the co-writer alone
    const grace2 = g?.people.filter((p) => p.kind === "writing" && p.on.some((c) => c.track === 1));
    expect(grace2?.map((p) => p.name)).toEqual(
      expect.arrayContaining(["Gary Lucas", "Jeff Buckley"]),
    );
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
    const g = creditGrid(answer);
    expect(g?.people.find((p) => p.name === "Bassist")?.on.map((c) => c.track)).toEqual([0, 2]);
    expect(g?.people.find((p) => p.name === "The Producer")?.on.map((c) => c.track)).toEqual([
      0, 1, 2,
    ]);
    const bare = {
      ...answer,
      media: [{ position: 1, tracks: [track(1), track(2)] }],
    } as unknown as MbReleaseAnswer;
    expect(creditGrid(bare)).toBeNull();
  });
});
