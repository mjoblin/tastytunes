import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  albumTally,
  DEFAULT_SETTINGS,
  type ListeningPlayEvent,
  type MediaIndexPools,
  type MediaNode,
  peersByPlayKey,
} from "@shared/model";
import type { ToolContext } from "./toolkit";

const events = vi.hoisted(() => [] as unknown[]);
const groups = vi.hoisted(() => [] as unknown[]);
vi.mock("../../data/persist", () => ({ getSettings: () => DEFAULT_SETTINGS }));
vi.mock("../../data/listeningRecord", () => ({
  listeningRecord: { readAll: () => Promise.resolve({ events, unreadable: 0, later: 0 }) },
}));
vi.mock("../../media/mediaIndex", () => ({
  pools: () => groups,
  poolsKept: () => groups,
  revalidate: () => Promise.resolve(false),
  serverKnown: () => null,
}));

const { historyTools } = await import("./historyTools");
const { playStatsFromRecord } = await import("../../data/playStats");

const track = (
  id: string,
  title: string,
  artist: string,
  album: string,
  more: Partial<MediaNode> = {},
): MediaNode => ({
  id,
  title,
  artist,
  album,
  parentId: null,
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  year: null,
  trackNumber: null,
  durationSecs: 200,
  serverUdn: "uuid:nas",
  ...more,
});
const album = (id: string, title: string, artist: string): MediaNode =>
  track(id, title, artist, title, {
    album: null,
    isContainer: true,
    upnpClass: "object.container.album.musicAlbum",
  });
const DAY = 86_400_000;
const start = Date.now() - 5 * DAY;
let at = start;
const play = (title: string, artist: string, on: string): ListeningPlayEvent => ({
  v: 1,
  kind: "play",
  at: (at += 300_000),
  tzOffsetMin: 0,
  title,
  artist,
  album: on,
  playedSeconds: 200,
  duration: 200,
  codec: null,
  sampleRate: null,
  bitDepth: null,
  lossless: null,
  source: null,
  sourceId: null,
});

const soundtrack = album("a1", "Harbour Nights", "Various Artists");
const pool = {
  udn: "uuid:nas",
  serverName: "NAS",
  artists: [],
  albums: [
    soundtrack,
    album("a2", "Greatest Hits", "The Lanterns"),
    album("a3", "Greatest Hits", "Dusk Parade"),
  ],
  tracks: [
    track("t1", "Low Tide", "June Vale", "Harbour Nights"),
    track("t2", "Atlas", "Northern Line", "Harbour Nights"),
    track("t3", "Signal", "The Lanterns", "Greatest Hits"),
    track("t4", "Harbour Lights", "Dusk Parade", "Greatest Hits"),
    track("s1", "Paper Moon", "Dusk Parade", "Paper Moon"),
    track("l1", "Paper Moon", "Dusk Parade", "Live in Leeds"),
  ],
} as unknown as MediaIndexPools;

beforeEach(() => {
  at = start;
  groups.splice(0, groups.length, pool);
  events.splice(0);
});

const ctx = {
  dm: { snapshot: () => ({ devices: [], playState: null }) },
} as unknown as ToolContext;
const ask = async <T>(tool: string, args: Record<string, unknown>): Promise<T> => {
  const got = await historyTools(ctx)[tool].handler(args);
  return JSON.parse((got.content[0] as { text: string }).text) as T;
};
type Stats = { plays: number; distinct_tracks_played?: number; plays_on_other_albums?: number };
type Top = { results: { album: string; artist: string; plays: number; object_id?: string }[] };

describe("history_stats", () => {
  it("counts a compilation's plays by its ids, as the Albums list does, and by its names", async () => {
    events.push(
      play("Low Tide", "June Vale", "Harbour Nights"),
      play("Atlas", "Northern Line", "Harbour Nights"),
    );
    const stats = await playStatsFromRecord();
    expect(albumTally(soundtrack, pool, stats, peersByPlayKey([pool])).plays).toBe(2);
    const whole = { plays: 2, distinct_tracks_played: 2 };
    expect(await ask("history_stats", { server_udn: "uuid:nas", object_id: "a1" })).toMatchObject(
      whole,
    );
    expect(
      await ask("history_stats", { album: "Harbour Nights", artist: "Various Artists" }),
    ).toMatchObject(whole);
    expect(
      await ask("history_stats", { album: "Harbour Nights", artist: "June Vale" }),
    ).toMatchObject({ plays: 1 });
  });

  it("says no plays for a live version whose studio version was played", async () => {
    events.push(
      play("Paper Moon", "Dusk Parade", "Paper Moon"),
      play("Paper Moon", "Dusk Parade", "Paper Moon"),
    );
    expect(await ask("history_stats", { server_udn: "uuid:nas", object_id: "l1" })).toMatchObject({
      track: { album: "Live in Leeds" },
      plays: 0,
      last_played: null,
    });
    const named = { title: "paper moon", artist: "Dusk Parade" };
    expect(await ask<Stats>("history_stats", { ...named, album: "Live in Leeds" })).toMatchObject({
      plays: 0,
      plays_on_other_albums: 2,
    });
    // no album named: every version of the song, as asked
    expect((await ask<Stats>("history_stats", named)).plays).toBe(2);
  });
});

describe("history_top by albums", () => {
  it("ranks a compilation once, whoever its tracks are by, with its ids", async () => {
    events.push(
      play("Low Tide", "June Vale", "Harbour Nights"),
      play("Atlas", "Northern Line", "Harbour Nights"),
    );
    const { results } = await ask<Top>("history_top", { by: "albums" });
    expect(results).toMatchObject([
      { album: "Harbour Nights", artist: "Various Artists", plays: 2, object_id: "a1" },
    ]);
  });

  it("keeps two artists' albums of one title apart", async () => {
    events.push(
      play("Signal", "The Lanterns", "Greatest Hits"),
      play("Harbour Lights", "Dusk Parade", "Greatest Hits"),
    );
    const { results } = await ask<Top>("history_top", { by: "albums" });
    expect(results.map((r) => r.object_id).sort()).toEqual(["a2", "a3"]);
  });
});
