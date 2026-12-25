import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeAll, describe, expect, it } from "vitest";
import type { RecentTrack } from "@shared/model";
import type { ZoneNowPlaying, ZonePlayState } from "@shared/smoip";
import { decorateRecents, passingCovers } from "./recentArt";

// a dead streamer address: the capture is the only picture these plays have
const DEAD = "http://127.0.0.1:9/album-art-dead?id=1:0";
const play = (title: string, album: string, sourceId: string): RecentTrack => ({
  at: 1,
  title,
  artist: "Mock Band",
  album,
  station: null,
  artUrl: DEAD,
  source: sourceId,
  sourceId,
  queueId: null,
  isRadio: false,
  radioId: null,
  session: `src:${sourceId}`,
  streamer: null,
});

beforeAll(() => {
  const cache = join(app.getPath("userData"), "cache");
  mkdirSync(cache, { recursive: true });
  writeFileSync(
    join(cache, "recentart.json"),
    JSON.stringify({
      version: 1,
      entries: [
        ["first song|mock band|mock record", { v: "data:image/jpeg;base64,QUxCVU0=", at: 1 }],
      ],
    }),
  );
});

describe("decorateRecents: a track's cover is its album's", () => {
  it("shows a play the capture missed its album's captured cover, one with no copy none (the streamer's address is whatever plays now), and a library play its own", () => {
    const [missed, other, library] = decorateRecents([
      play("Second Song", "Mock Record", "AIRPLAY"),
      play("Other Song", "Other Record", "AIRPLAY"),
      play("Second Song", "Mock Record", "MEDIA_PLAYER"),
    ]);
    expect(missed.artUrl?.slice(0, 22)).toBe("data:image/jpeg;base64");
    expect(other.artUrl).toBeNull();
    expect(library.artUrl?.startsWith("http://127.0.0.1:9/")).toBe(true);
  });
});

describe("passingCovers: the covers held the moment they arrive", () => {
  const host = "192.168.1.45";
  const art = "http://192.168.1.45:80/album-art-8f41?id=5:323";
  const frame = (md: Record<string, unknown>): ZonePlayState =>
    ({
      state: "play",
      metadata: { class: "md.track", title: "Song", art_url: art, ...md },
    }) as unknown as ZonePlayState;
  it("holds an AirPlay cover on the streamer's own art server", () => {
    expect(passingCovers(frame({ source: "AIRPLAY" }), null, host)).toEqual([art]);
  });
  it("holds now_playing's own address beside play_state's, once each", () => {
    const later = art.replace("5:323", "5:324");
    const np = {
      source: { id: "AIRPLAY" },
      display: { line1: "Song", art_url: later },
    } as unknown as ZoneNowPlaying;
    expect(passingCovers(frame({ source: "AIRPLAY" }), np, host)).toEqual([art, later]);
    expect(
      passingCovers(
        frame({ source: "AIRPLAY" }),
        { ...np, display: { line1: "Song", art_url: art } } as unknown as ZoneNowPlaying,
        host,
      ),
    ).toEqual([art]);
  });
  it("holds nothing for the library, the radio, an untitled play, or a picture from elsewhere", () => {
    expect(passingCovers(frame({ source: "MEDIA_PLAYER" }), null, host)).toEqual([]);
    expect(passingCovers(frame({ source: "AIRABLE", class: "stream.radio" }), null, host)).toEqual(
      [],
    );
    expect(passingCovers(frame({ source: "AIRPLAY", title: null }), null, host)).toEqual([]);
    expect(
      passingCovers(
        frame({ source: "SPOTIFY", art_url: "https://i.scdn.co/image/ab67" }),
        null,
        host,
      ),
    ).toEqual([]);
    expect(passingCovers(frame({ source: "AIRPLAY" }), null, null)).toEqual([]);
  });
});
