import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type MediaIndexPools, playKey } from "@shared/model";
import type { ZoneNowPlaying, ZonePlayState } from "@shared/smoip";

const h = vi.hoisted(() => ({
  lookup: true,
  archive: vi.fn<(artist: string, album: string) => Promise<string | null>>(),
  settled: vi.fn<(artist: string, album: string) => boolean>(),
  pools: [] as unknown[],
}));
vi.mock("../media/mediaIndex", () => ({ pools: () => h.pools }));
vi.mock("./coverArt", () => ({ fetchCoverArt: h.archive, coverArtSettled: h.settled }));
vi.mock("../data/persist", async (original) => ({
  ...(await original<typeof import("../data/persist")>()),
  getSettings: () => ({ albumArtLookup: h.lookup }),
}));

const { COVER_RETRY_MS, passingCover, playingPassing, setPassingCoverNotifier } =
  await import("./passingCover");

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
  h.pools = [];
  h.archive.mockReset();
  h.archive.mockResolvedValue(ARCHIVE);
  h.settled.mockReset();
  h.settled.mockReturnValue(true);
});

describe("passingCover: a passing play's cover when the streamer won't hand it over", () => {
  it("answers the play's own copy first, and asks the archive nothing", async () => {
    const now = playing({ title: "Kept Song", artist: "Cover Band", album: "Kept Record" });
    expect(await passingCover(playKey("Kept Song", "Cover Band", "Kept Record"), () => now)).toBe(
      OWN,
    );
    expect(h.archive).not.toHaveBeenCalled();
  });

  it("answers a copy kept for another track of the album when the play has none", async () => {
    const now = playing({ title: "Third Song", artist: "Cover Band", album: "Shared Record" });
    expect(
      await passingCover(playKey("Third Song", "Cover Band", "Shared Record"), () => now),
    ).toBe(KIN);
    expect(h.archive).not.toHaveBeenCalled();
  });

  it("asks the archive for the playing play's album last, by the names the streamer sent", async () => {
    const now = playing({ title: "Courthouse", artist: "Fike Band", album: "Sunburn" });
    expect(await passingCover(playKey("Courthouse", "Fike Band", "Sunburn"), () => now)).toBe(
      ARCHIVE,
    );
    expect(h.archive).toHaveBeenCalledExactlyOnceWith("Fike Band", "Sunburn");
  });

  it("asks nothing outside with Missing album art off, for a play that isn't playing, or for one with no album", async () => {
    const now = playing({ title: "Courthouse", artist: "Fike Band", album: "Sunburn" });
    h.lookup = false;
    expect(await passingCover(playKey("Courthouse", "Fike Band", "Sunburn"), () => now)).toBeNull();
    h.lookup = true;
    expect(
      await passingCover(playKey("Earlier Song", "Fike Band", "Sunburn"), () => now),
    ).toBeNull();
    const albumless = playing({ title: "Loose Song", artist: "Fike Band" });
    expect(
      await passingCover(playKey("Loose Song", "Fike Band", null), () => albumless),
    ).toBeNull();
    expect(h.archive).not.toHaveBeenCalled();
  });

  it("asks the archive again while the play plays when an ask reached no verdict, and tells every surface what it finds", async () => {
    vi.useFakeTimers();
    try {
      let frames = playing({ title: "Courthouse", artist: "Fike Band", album: "Busy Record" });
      const key = playKey("Courthouse", "Fike Band", "Busy Record");
      const told: string[] = [];
      setPassingCoverNotifier((k) => told.push(k));
      // MusicBrainz busy: no cover, and no verdict
      h.archive.mockResolvedValue(null);
      h.settled.mockReturnValue(false);
      expect(await passingCover(key, () => frames)).toBeNull();
      // a second surface asking the same play starts no second round
      expect(await passingCover(key, () => frames)).toBeNull();
      expect(h.archive).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(COVER_RETRY_MS[0]);
      expect(h.archive).toHaveBeenCalledTimes(3);
      expect(told).toEqual([]);
      // the next ask finds it: every surface is told
      h.archive.mockResolvedValue(ARCHIVE);
      await vi.advanceTimersByTimeAsync(COVER_RETRY_MS[1]);
      expect(h.archive).toHaveBeenCalledTimes(4);
      expect(told).toEqual([key]);
      // nothing more is asked
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(h.archive).toHaveBeenCalledTimes(4);
      // a play that moved on before its ask again is asked nothing more
      frames = playing({ title: "Next Song", artist: "Fike Band", album: "Busy Record" });
      h.archive.mockResolvedValue(null);
      const next = playKey("Next Song", "Fike Band", "Busy Record");
      expect(await passingCover(next, () => frames)).toBeNull();
      frames = playing({ title: "Third Song", artist: "Other Band", album: "Other Record" });
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(h.archive).toHaveBeenCalledTimes(5);
      expect(told).toEqual([key]);
    } finally {
      setPassingCoverNotifier(() => {});
      vi.useRealTimers();
    }
  });

  it("asks nothing again after a verdict, past its asks, or with Missing album art turned off", async () => {
    vi.useFakeTimers();
    try {
      const frames = playing({ title: "Courthouse", artist: "Fike Band", album: "Quiet Record" });
      const key = playKey("Courthouse", "Fike Band", "Quiet Record");
      h.archive.mockResolvedValue(null);
      // a definitive none (MusicBrainz knows no such album, the archive has no cover)
      h.settled.mockReturnValue(true);
      expect(await passingCover(key, () => frames)).toBeNull();
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(h.archive).toHaveBeenCalledTimes(1);
      // no verdict on any ask: asked again once a wait, then left
      h.settled.mockReturnValue(false);
      expect(await passingCover(key, () => frames)).toBeNull();
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(h.archive).toHaveBeenCalledTimes(2 + COVER_RETRY_MS.length);
      // the switch turned off before the ask again: nothing goes out
      expect(await passingCover(key, () => frames)).toBeNull();
      h.lookup = false;
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(h.archive).toHaveBeenCalledTimes(3 + COVER_RETRY_MS.length);
    } finally {
      vi.useRealTimers();
    }
  });

  it("finds a library album with no picture the cover the Library shows for it, by the album's own artist", async () => {
    const album = (udn: string, artUrl: string | null): MediaIndexPools =>
      ({
        udn,
        artists: [],
        tracks: [],
        albums: [
          { id: "a1", title: "Harbor Sessions", artist: "Various Artists", artUrl, serverUdn: udn },
        ],
      }) as unknown as MediaIndexPools;
    h.pools = [album("nas", null)];
    const now = playing(
      { title: "Low Water", artist: "Isola", album: "Harbor Sessions", art_url: null },
      "MEDIA_PLAYER",
    );
    const key = playKey("Low Water", "Isola", "Harbor Sessions");
    expect(await passingCover(key, () => now)).toBe(ARCHIVE);
    expect(h.archive).toHaveBeenCalledExactlyOnceWith("Various Artists", "Harbor Sessions");
    // another library with a picture of the album answers first, nothing asked outside
    const cover = "http://192.168.1.9:9000/art/7.jpg";
    h.pools = [album("nas", null), album("other", cover)];
    expect(await passingCover(key, () => now)).toBe(cover);
    // never the address that just failed, nor another on its server
    const dead = playing(
      { title: "Low Water", artist: "Isola", album: "Harbor Sessions", art_url: cover },
      "MEDIA_PLAYER",
    );
    expect(await passingCover(key, () => dead)).toBe(ARCHIVE);
    // and with the online lookups off, only what the libraries hold
    h.lookup = false;
    expect(await passingCover(key, () => dead)).toBeNull();
    expect(await passingCover(key, () => now)).toBe(cover);
  });

  it("is nothing for the radio, whose song covers are found another way", async () => {
    const station = playing({ title: "Low Water", class: "md.radio", station: "Mock FM" }, "IR");
    expect(await passingCover(playKey("Low Water", null, null), () => station)).toBeNull();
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
