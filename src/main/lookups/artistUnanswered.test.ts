import { rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtistInfo } from "@shared/model";

// MusicBrainz busy (a 503) while an artist is asked about: said as unanswered, or as what came
// marked incomplete, and neither kept, so the next look asks again; a settled none stays null.
type Got = ArtistInfo | null | undefined;
let artists: typeof import("./artistInfo");
const ID = "1e2d3c4b-0000-4000-8000-000000000002";
let refuse: (url: string) => boolean = () => false;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  for (const f of ["artist.json", "wikidataNames.json"])
    rmSync(join(app.getPath("userData"), "cache", f), { force: true });
  vi.stubGlobal("fetch", (url: string | URL) => {
    const u = String(url);
    const body = u.includes(`/ws/2/artist/${ID}`)
      ? { id: ID, name: "Busy Band", type: "Group", relations: [] }
      : u.includes("Busy%20Band")
        ? { artists: [{ id: ID, name: "Busy Band", score: 100 }] }
        : { artists: [] };
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status: refuse(u) ? 503 : 200,
        headers: { "content-type": "application/json" },
      }),
    );
  });
  vi.resetModules();
  artists = await import("./artistInfo");
});

afterEach(() => {
  refuse = () => false;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function ask(name: string, mbid: string | null = null): Promise<Got> {
  const got = mbid
    ? artists.fetchArtistInfo(name, false, "urgent", mbid)
    : artists.fetchArtistInfoForCredit(name);
  await vi.runAllTimersAsync();
  return got;
}

describe("an artist MusicBrainz didn't answer about", () => {
  it("is undefined when the search went unanswered, never the null of nobody on record", async () => {
    refuse = (u) => u.includes("/ws/2/");
    expect(await ask("Busy Band")).toBeUndefined();
    expect(artists.knowsArtist("Busy Band")).toBe(false);
    refuse = () => false;
    expect(await ask("Busy Band")).toMatchObject({ name: "Busy Band" });
    expect(await ask("Nobody At All")).toBeNull();
    expect(artists.knowsArtist("Nobody At All")).toBe(true);
  });

  it("is marked incomplete when only their details did, and asked again whole", async () => {
    refuse = (u) => u.includes(`/ws/2/artist/${ID}`);
    for (const id of [null, ID]) {
      const part = await ask("Busy Band", id);
      expect(part).toMatchObject({ name: "Busy Band", incomplete: true });
    }
    refuse = () => false;
    const whole = await ask("Busy Band");
    expect(whole?.musicbrainzFacts?.kind).toBe("group");
    expect(whole?.incomplete).toBeUndefined();
  });

  it("is undefined when the search by other names is what went unanswered", async () => {
    refuse = (u) => u.includes("query=alias");
    expect(await ask("Nobody Yet")).toBeUndefined();
  });
});
