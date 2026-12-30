import { rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtistInfo } from "@shared/model";

// An artist asked for by their MusicBrainz id (a name in credits or a lineup): no search by the
// name, and their name the one MusicBrainz gives the id, never the asker's spelling, kept so.
type Lane = "urgent" | "background";
let fetchArtistInfo: (
  artist: string,
  force?: boolean,
  lane?: Lane,
  mbid?: string | null,
) => Promise<ArtistInfo | null | undefined>;
let asked: string[] = [];
const ID = "1e2d3c4b-0000-4000-8000-000000000001";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  for (const f of ["artist.json", "wikidataNames.json"])
    rmSync(join(app.getPath("userData"), "cache", f), { force: true });
  asked = [];
  vi.stubGlobal("fetch", (url: string | URL) => {
    const u = String(url);
    asked.push(u);
    const body = u.includes(`/ws/2/artist/${ID}`)
      ? { id: ID, name: "Their Own Name", type: "Person", relations: [] }
      : {};
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status: u.includes(`/ws/2/artist/${ID}`) ? 200 : 404,
        headers: { "content-type": "application/json" },
      }),
    );
  });
  vi.resetModules();
  ({ fetchArtistInfo } = await import("./artistInfo"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function byId(name: string): Promise<ArtistInfo | null | undefined> {
  const got = fetchArtistInfo(name, false, "urgent", ID);
  await vi.runAllTimersAsync();
  return got;
}

describe("an artist by their MusicBrainz id", () => {
  it("is named as MusicBrainz names the id, never by the asker's spelling, and kept so", async () => {
    const first = await byId("A Credit's Spelling");
    expect(first?.name).toBe("Their Own Name");
    expect(first?.musicbrainzUrl).toBe(`https://musicbrainz.org/artist/${ID}`);
    expect(asked.some((u) => u.includes("/ws/2/artist?query="))).toBe(false);
    // asked again with other words, the kept answer under the id: their own name still
    const again = await byId("anything a screen sent");
    expect(again?.name).toBe("Their Own Name");
  });
});
