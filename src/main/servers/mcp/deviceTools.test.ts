import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "@shared/model";
import type { ToolContext } from "./toolkit";

vi.mock("../../data/persist", () => ({ getSettings: () => DEFAULT_SETTINGS }));
vi.mock("../../media/mediaIndex", () => ({
  pools: () => [],
  poolsKept: () => [],
  revalidate: () => Promise.resolve(false),
  serverKnown: () => null,
}));

const { litFromCache } = await import("../../device/streamerCache");
const { deviceTools } = await import("./deviceTools");

const answer = (got: { content: unknown[] }): string => (got.content[0] as { text: string }).text;

describe("list_presets", () => {
  // An album's preset (3) plays after a station's (1): the streamer leaves the station's flag on
  // and reads the album's as false
  const art = "http://10.0.0.2:26125/n/1.jpg";
  const md = { title: "Plainsong", artist: "The Cure", album: "Disintegration", art_url: art };
  const cache = {
    zoneState: { source: "MEDIA_PLAYER" },
    nowPlaying: { source: { id: "MEDIA_PLAYER" } },
    playState: { state: "play", queue_id: 1, metadata: md },
    queue: {
      play_id: 1,
      items: [
        { id: 1, position: 0, metadata: md },
        { id: 2, position: 1, metadata: md },
      ],
    },
    presets: {
      presets: [
        {
          id: 1,
          name: "KEXP",
          class: "stream.radio",
          type: "Radio",
          airable_radio_id: 77,
          is_playing: true,
        },
        {
          id: 3,
          name: "Disintegration",
          class: "stream.media.upnp",
          type: "UPnP",
          art_url: art,
          is_playing: false,
        },
      ],
    },
    systemInfo: { udn: "uuid:evo" },
    systemPower: { power: "ON" },
  };
  const playing = async (window: boolean): Promise<number[]> => {
    const ctx = {
      dm: {
        litPresetsNow: () =>
          litFromCache(cache as never, { lastRecalled: 3, dead: [], waking: false }, {}),
      },
      target: () => Promise.resolve({ window, snapshot: () => cache }),
    } as unknown as ToolContext;
    const got = await deviceTools(ctx).list_presets.handler({});
    const rows = JSON.parse(answer(got)) as { id: number; is_playing: boolean }[];
    return rows.filter((r) => r.is_playing).map((r) => r.id);
  };

  it("says the preset the window lights, whatever the streamer's own flags say", async () => {
    expect(await playing(true)).toEqual([3]);
  });

  it("reads another streamer's presets by the same rule", async () => {
    expect(await playing(false)).toEqual([3]);
  });
});
