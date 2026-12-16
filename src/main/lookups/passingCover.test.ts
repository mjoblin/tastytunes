import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { playKey } from "@shared/model";
import type { ZoneNowPlaying, ZonePlayState } from "@shared/smoip";

const h = vi.hoisted(() => ({
  lookup: true,
  archive: vi.fn<(artist: string, album: string) => Promise<string | null>>(),
}));
vi.mock("./coverArt", () => ({ fetchCoverArt: h.archive }));
vi.mock("../data/persist", async (original) => ({
  ...(await original<typeof import("../data/persist")>()),
  getSettings: () => ({ albumArtLookup: h.lookup }),
}));

const { passingCover, playingPassing } = await import("./passingCover");

const OWN = "data:image/jpeg;base64,T1dO";
const KIN = "data:image/jpeg;base64,S0lO";
const ARCHIVE = "data:image/jpeg;base64,QVJDSElWRQ==";
const ART = "http://192.168.1.45:80/album-art-8f41?id=5:375";

const playing = (
  md: Record<string, unknown>,
  source = "AIRPLAY",
): { playState: ZonePlayState; nowPlaying: ZoneNowPlaying } => ({
  playState: {
    state: "play",
    metadata: { class: "md.track", source, art_url: ART, ...md },
  } as unknown as ZonePlayState,
  nowPlaying: { source: { id: source }, display: {} } as unknown as ZoneNowPlaying,
});

beforeAll(() => {
  const cache = join(app.getPath("userData"), "cache");
  mkdirSync(cache, { recursive: true });
  writeFileSync(
    join(cache, "recentcover.json"),
    JSON.stringify({
      version: 1,
      entries: [
        [playKey("Kept Song", "Cover Band", "Kept Record"), { v: OWN, at: 2 }],
        [playKey("Sister Song", "Cover Band", "Shared Record"), { v: KIN, at: 1 }],
      ],
    }),
  );
});

beforeEach(() => {
  h.lookup = true;
  h.archive.mockReset();
  h.archive.mockResolvedValue(ARCHIVE);
});

describe("passingCover: a passing play's cover when the streamer won't hand it over", () => {
  it("answers the play's own copy first, and asks the archive nothing", async () => {
    const now = playing({ title: "Kept Song", artist: "Cover Band", album: "Kept Record" });
    expect(await passingCover(playKey("Kept Song", "Cover Band", "Kept Record"), now)).toBe(OWN);
    expect(h.archive).not.toHaveBeenCalled();
  });

  it("answers a copy kept for another track of the album when the play has none", async () => {
    const now = playing({ title: "Third Song", artist: "Cover Band", album: "Shared Record" });
    expect(await passingCover(playKey("Third Song", "Cover Band", "Shared Record"), now)).toBe(KIN);
    expect(h.archive).not.toHaveBeenCalled();
  });

  it("asks the archive for the playing play's album last, by the names the streamer sent", async () => {
    const now = playing({ title: "Courthouse", artist: "Fike Band", album: "Sunburn" });
    expect(await passingCover(playKey("Courthouse", "Fike Band", "Sunburn"), now)).toBe(ARCHIVE);
    expect(h.archive).toHaveBeenCalledExactlyOnceWith("Fike Band", "Sunburn");
  });

  it("asks nothing outside with Missing album art off, for a play that isn't playing, or for one with no album", async () => {
    const now = playing({ title: "Courthouse", artist: "Fike Band", album: "Sunburn" });
    h.lookup = false;
    expect(await passingCover(playKey("Courthouse", "Fike Band", "Sunburn"), now)).toBeNull();
    h.lookup = true;
    expect(await passingCover(playKey("Earlier Song", "Fike Band", "Sunburn"), now)).toBeNull();
    const albumless = playing({ title: "Loose Song", artist: "Fike Band" });
    expect(await passingCover(playKey("Loose Song", "Fike Band", null), albumless)).toBeNull();
    expect(h.archive).not.toHaveBeenCalled();
  });

  it("is no passing play's for the library or the radio", () => {
    const md = { title: "Courthouse", artist: "Fike Band", album: "Sunburn" };
    expect(playingPassing(playing(md))?.key).toBe(playKey("Courthouse", "Fike Band", "Sunburn"));
    expect(playingPassing(playing(md, "MEDIA_PLAYER"))).toBeNull();
    expect(playingPassing(playing({ ...md, class: "md.station", station: "Mock FM" }))).toBeNull();
  });

  it("reads now_playing's lines where play_state names nothing", () => {
    const now = {
      playState: { state: "play", metadata: null } as unknown as ZonePlayState,
      nowPlaying: {
        source: { id: "AIRPLAY" },
        display: { line1: "Courthouse", line2: "Fike Band", line3: "Sunburn" },
      } as unknown as ZoneNowPlaying,
    };
    expect(playingPassing(now)).toEqual({
      key: playKey("Courthouse", "Fike Band", "Sunburn"),
      artist: "Fike Band",
      album: "Sunburn",
    });
  });
});
