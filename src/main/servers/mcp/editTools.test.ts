import { describe, expect, it, vi } from "vitest";
import { type AppSettings, DEFAULT_SETTINGS, type MediaNode, presetVolumeKey } from "@shared/model";
import type { ResumeOffer, Target, ToolContext } from "./toolkit";

// resume_album over a stand-in context: the window's streamer disconnected, another streamer
// reached by the device argument, and the media server's browse and the index's revalidation
// recording which streamer they went through.
const through = vi.hoisted(() => ({
  browsed: [] as string[],
  revalidated: [] as string[],
  presets: [] as unknown[],
}));
// the index as it is, and as it is once its server's ids are found to have moved
const index = vi.hoisted(() => ({ now: [] as unknown[], moved: null as unknown[] | null }));
const tracks = vi.hoisted(() => [] as MediaNode[]);
const settings = vi.hoisted((): { kept: Partial<AppSettings> } => ({ kept: {} }));
vi.mock("../../data/persist", () => ({
  getSettings: () => ({ ...DEFAULT_SETTINGS, ...settings.kept }),
}));
vi.mock("../../media/upnpBrowser", async (importActual) => ({
  ...(await importActual<typeof import("../../media/upnpBrowser")>()),
  listContainer: (host: string) => {
    through.browsed.push(host);
    return Promise.resolve(tracks);
  },
  presetSave: (...args: unknown[]) => Promise.resolve(void through.presets.push(args)),
}));
vi.mock("../../media/mediaIndex", () => ({
  pools: () => index.now,
  poolsKept: () => index.now,
  revalidate: (host: string) => {
    through.revalidated.push(host);
    if (!index.moved) return Promise.resolve(false);
    index.now = index.moved;
    return Promise.resolve(true);
  },
  serverKnown: () => null,
}));
vi.mock("../../media/resolveContent", () => ({ indexFinder: () => () => null }));

const { editTools } = await import("./editTools");

const node = (over: Partial<MediaNode>): MediaNode => ({
  id: "x",
  parentId: null,
  title: "x",
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: "The Cure",
  album: "Disintegration",
  year: null,
  trackNumber: null,
  durationSecs: 300,
  ...over,
});
tracks.push(
  node({ id: "t1", title: "Plainsong", trackNumber: 1 }),
  node({ id: "t2", title: "Pictures of You", trackNumber: 2 }),
  node({ id: "t3", title: "Closedown", trackNumber: 3 }),
);
const album = node({
  id: "album-1",
  title: "Disintegration",
  isContainer: true,
  upnpClass: "object.container.album.musicAlbum",
  serverUdn: "uuid:nas",
});
// the run stopped after a listen of track 2, so it resumes from track 3
const offer = {
  run: {
    album: "Disintegration",
    artist: "The Cure",
    plays: [],
    last: { title: "Pictures of You" },
    lastListened: true,
  },
  node: album,
  target: tracks[2],
  position: 3,
  total: 3,
} as unknown as ResumeOffer;

function kitchen() {
  return {
    window: false,
    host: "10.0.0.9",
    name: "Kitchen",
    ensureAwake: vi.fn(async () => {}),
    queueAdd: vi.fn(async () => {}),
  };
}

function context(other: ReturnType<typeof kitchen>): ToolContext {
  const disconnected = new Error("Not connected to a streamer.");
  return {
    dm: {} as ToolContext["dm"],
    connected: () => {
      throw disconnected;
    },
    target: (device) =>
      device === "Kitchen"
        ? Promise.resolve(other as unknown as Target)
        : Promise.reject(disconnected),
    kickIndex: () => "",
    resumeOffer: () => Promise.resolve(offer),
    mutateSchedules: () => {},
    saveSettings: () => DEFAULT_SETTINGS,
    sendCommand: () => {},
    displayModeOn: () => false,
    windowOpen: () => false,
  };
}

describe("resume_album on another streamer", () => {
  it("browses and resumes through the streamer named, with the window's disconnected", async () => {
    const other = kitchen();
    const r = await editTools(context(other))["resume_album"].handler({ device: "Kitchen" });
    expect(r.isError).toBeUndefined();
    expect(r.content[0]).toEqual({
      type: "text",
      text: 'Resuming "Disintegration" from track 3, "Closedown".',
    });
    expect(other.ensureAwake).toHaveBeenCalled();
    expect(through.revalidated).toEqual(["10.0.0.9"]);
    expect(through.browsed).toEqual(["10.0.0.9"]);
    expect(other.queueAdd).toHaveBeenCalledWith("uuid:nas", "album-1", "PLAY_FROM_HERE", "t3", {
      confirmLarge: false,
    });
  });
});

/** The device manager's part of a save: the write it is given, made. */
const savesPresets = { savePreset: (_: number, write: () => Promise<unknown>) => write() };

describe("save_media_to_preset", () => {
  it("leaves nothing of the preset it saves over, when the item names no artist", async () => {
    const at = (slot: number): string => presetVolumeKey("uuid:evo", slot);
    settings.kept = {
      presetArtists: { [at(4)]: "The Cure", [at(5)]: "Dusk Parade" },
      queueSignatures: { [at(4)]: "2:older" },
    };
    const saved = vi.fn();
    const ctx = {
      ...context(kitchen()),
      connected: () => ({
        connection: { phase: "connected", host: "10.0.0.8" },
        systemInfo: { udn: "uuid:evo" },
        presets: { presets: [{ id: 4, name: "Disintegration" }] },
      }),
      saveSettings: saved,
      dm: savesPresets,
    } as unknown as ToolContext;
    const r = await editTools(ctx).save_media_to_preset.handler({
      preset_id: 4,
      server_udn: "uuid:nas",
      object_id: "folder-1",
      overwrite: true,
    });
    expect(r.isError).toBeUndefined();
    expect(saved).toHaveBeenCalledWith({
      presetArtists: { [at(5)]: "Dusk Parade" },
      queueSignatures: {},
    });
  });
});

describe("repair_preset", () => {
  it("saves the album under the id its server gives it now", async () => {
    const art = "http://10.0.0.8/art/1.jpg";
    const pool = (id: string): unknown => ({
      udn: "uuid:nas",
      albums: [{ ...album, id, artUrl: art }],
      artists: [],
      tracks: [],
    });
    through.presets.length = 0;
    index.now = [pool("26:1")];
    index.moved = [pool("28:1")];
    const ctx = {
      ...context(kitchen()),
      connected: () => ({
        connection: { phase: "connected", host: "10.0.0.8" },
        presets: { presets: [{ id: 7, name: "Disintegration", art_url: art }] },
      }),
      dm: savesPresets,
    } as unknown as ToolContext;
    const r = await editTools(ctx).repair_preset.handler({ preset_id: 7 });
    expect(r.isError).toBeUndefined();
    expect(through.presets).toEqual([["10.0.0.8", "uuid:nas", "28:1", 7]]);
  });
});

describe("create_schedule on a streamer whose amplifier sets the volume", () => {
  it("says the volume asked for won't apply", async () => {
    const note = async (zoneState: unknown, volume_percent?: number): Promise<string> => {
      const ctx = {
        ...context(kitchen()),
        dm: { snapshot: () => ({ systemPower: { power: "ON" }, zoneState }) },
      } as unknown as ToolContext;
      const r = await editTools(ctx).create_schedule.handler({
        time: "07:00",
        days: [1],
        action: "wake",
        volume_percent,
      });
      expect(r.isError).toBeUndefined();
      return (r.content[0] as { text: string }).text;
    };
    expect(await note({ pre_amp_mode: false }, 30)).toContain("volume_percent won't apply");
    expect(await note({ pre_amp_mode: false })).not.toContain("won't apply");
    expect(await note({ pre_amp_mode: true, pre_amp_state: "on" }, 30)).not.toContain(
      "won't apply",
    );
  });
});
