import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AppSettings,
  DEFAULT_SETTINGS,
  type MediaNode,
  presetVolumeKey,
  type Schedule,
} from "@shared/model";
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

describe("an agent's edits", () => {
  const art = "http://10.0.0.8/art/1.jpg";
  /** A streamer with two in its queue and preset 4 taken, 9 just saved to, and what it was told. */
  function edits(over: Record<string, unknown> = {}) {
    const state = {
      connection: { phase: "connected", host: "10.0.0.8" },
      systemInfo: { udn: "uuid:evo" },
      playState: { state: "play", metadata: { title: "One" } },
      queue: {
        total: 2,
        items: [
          { id: 11, position: 0, metadata: { title: "One" } },
          { id: 12, position: 1, metadata: { title: "Two" } },
        ],
      },
      presets: { presets: [{ id: 4, name: "Four", art_url: art }, { id: 6 }], taken: [9] },
      ...over,
    };
    const sent: unknown[] = [];
    let schedules: Schedule[] = [];
    const command = (cmd: { type: string }): Promise<void> => {
      sent.push(cmd);
      if (cmd.type.startsWith("queue")) state.queue = { total: 0, items: [] };
      return Promise.resolve();
    };
    const saved: Array<Partial<AppSettings>> = [];
    const target = { window: true, host: "10.0.0.8", name: "Evo", snapshot: () => state, command };
    const tools = editTools({
      dm: { snapshot: () => state, command, ...savesPresets },
      connected: () => state,
      target: (device?: string) =>
        Promise.resolve(device ? { ...target, name: device, window: false } : target),
      saveSettings: (patch: Partial<AppSettings>) => void saved.push(patch),
      mutateSchedules: (fn: (list: Schedule[]) => Schedule[]) => {
        schedules = fn(schedules);
        settings.kept = { schedules };
      },
    } as unknown as ToolContext);
    const use = async (name: string, args: object = {}): Promise<string> => {
      const r = await Promise.resolve(tools[name].handler(args as never));
      const { text } = r.content[0] as { text: string };
      if (r.isError) throw new Error(text);
      return text;
    };
    return { use, sent, saved, schedules: () => schedules };
  }
  beforeEach(() => {
    settings.kept = {};
    index.now = [];
    index.moved = null;
    through.presets.length = 0;
  });

  it("take one item from the queue, or all of it, by what list_queue says", async () => {
    const one = edits();
    expect(await one.use("remove_queue_item", { id: 12 })).toContain('Removed \\"Two\\"');
    expect(one.sent).toEqual([{ type: "queueDelete", id: 12 }]);
    await expect(one.use("remove_queue_item", { id: 99 })).rejects.toThrow("No queue item 99");
    const all = edits();
    expect(await all.use("clear_queue")).toContain("2 items removed");
    expect(all.sent).toEqual([{ type: "queueClear" }]);
  });

  it("move an item to a place the queue has", async () => {
    const q = edits();
    expect(await q.use("move_queue_item", { id: 12, to_position: 0 })).toBe(
      'Moved "Two" to position 0.',
    );
    expect(q.sent).toEqual([{ type: "queueMove", id: 12, from: 1, to: 0 }]);
    const again = edits();
    await expect(again.use("move_queue_item", { id: 12, to_position: 2 })).rejects.toThrow(
      "below 2",
    );
    await expect(again.use("move_queue_item", { id: 99, to_position: 0 })).rejects.toThrow("99");
    const unplaced = edits({ queue: { total: 1, items: [{ id: 11 }] } });
    await expect(unplaced.use("move_queue_item", { id: 11, to_position: 0 })).rejects.toThrow("11");
    expect([...again.sent, ...unplaced.sent]).toEqual([]);
  });

  it("save over a preset only when told to, one saved a moment ago too", async () => {
    index.now = [{ udn: "s", albums: [], artists: [], tracks: [node({ id: "t1" })] }];
    const media = { server_udn: "s", object_id: "t1" };
    for (const [tool, args] of [
      ["save_queue_as_preset", { name: "Mine" }],
      ["save_playing_to_preset", {}],
      ["save_media_to_preset", media],
    ] as const) {
      const p = edits();
      for (const preset_id of [4, 9])
        for (const overwrite of [undefined, false, "yes"])
          await expect(p.use(tool, { ...args, preset_id, overwrite })).rejects.toThrow(
            "already holds",
          );
      expect([p.sent, through.presets]).toEqual([[], []]);
      await p.use(tool, { ...args, preset_id: 4, overwrite: true });
      await edits().use(tool, { ...args, preset_id: 5 });
      expect(p.sent.length + through.presets.length).toBeGreaterThan(0);
      through.presets.length = 0;
    }
  });

  it("save the queue, or what plays, under the name given", async () => {
    const q = edits();
    await q.use("save_queue_as_preset", { preset_id: 5, name: "Mine" });
    expect(q.sent).toEqual([{ type: "queueSavePreset", slot: 5, name: "Mine" }]);
    await expect(
      edits({ queue: { total: 0, items: [] } }).use("save_queue_as_preset", {
        preset_id: 5,
        name: "Mine",
      }),
    ).rejects.toThrow("empty");
    const p = edits();
    await p.use("save_playing_to_preset", { preset_id: 5 });
    await p.use("save_playing_to_preset", { preset_id: 5, name: "" });
    expect(p.sent).toEqual([
      { type: "zoneSavePreset", slot: 5 },
      { type: "zoneSavePreset", slot: 5 },
    ]);
    const paused = edits({ playState: { state: "pause" } });
    expect(await paused.use("save_playing_to_preset", { preset_id: 5, name: "Mine" })).toContain(
      'as "Mine"',
    );
    expect(paused.sent.at(-1)).toEqual({ type: "presetRename", slot: 5, name: "Mine" });
    const stopped = edits({ playState: { state: "stop" } });
    await expect(stopped.use("save_playing_to_preset", { preset_id: 5 })).rejects.toThrow(
      "Nothing",
    );
  });

  it("save a library item with its artist, named only when a name is given", async () => {
    index.now = [
      { udn: "o", albums: [], artists: [], tracks: [node({ id: "t1", artist: "Not them" })] },
      {
        udn: "s",
        albums: [],
        artists: [],
        tracks: [node({ id: "t0", artist: "Nor them" }), node({ id: "t1", title: "Plainsong" })],
      },
    ];
    const p = edits();
    const media = { preset_id: 5, server_udn: "s", object_id: "t1" };
    expect(await p.use("save_media_to_preset", media)).toContain('Saved "Plainsong" to preset 5');
    expect(await p.use("save_media_to_preset", { ...media, name: "" })).toContain("Plainsong");
    expect(p.sent).toEqual([]);
    expect(p.saved[0]).toMatchObject({
      presetArtists: { [presetVolumeKey("uuid:evo", 5)]: "The Cure" },
    });
    expect(await p.use("save_media_to_preset", { ...media, name: "Mine" })).toContain('"Mine"');
    expect(p.sent).toEqual([{ type: "presetRename", slot: 5, name: "Mine" }]);
  });

  it("mend a preset only where one album in the library has its picture", async () => {
    const pool = (...pictures: Array<string | null>) => [
      {
        udn: "s",
        artists: [],
        tracks: [],
        albums: pictures.map((artUrl, i) => ({ ...album, id: `al${i}`, artUrl, serverUdn: "s" })),
      },
    ];
    const p = edits();
    for (const [slot, pools, why] of [
      [5, pool(art), "is empty"],
      [6, pool(null), "no artwork"],
      [4, pool(null, "http://10.0.0.8/art/2.jpg"), "Nothing in the library"],
      [4, pool(art, art), "matches 2 albums"],
    ] as const) {
      index.now = pools;
      await expect(p.use("repair_preset", { preset_id: slot })).rejects.toThrow(why);
    }
    expect(through.presets).toEqual([]);
    index.now = pool(null, art);
    await p.use("repair_preset", { preset_id: 4 });
    expect(through.presets).toEqual([["10.0.0.8", "s", "al1", 4]]);
  });

  it("make a schedule of what they were given, and nothing they weren't", async () => {
    const s = edits();
    await s.use("create_schedule", {
      time: "07:30",
      days: [5, 1, 5],
      action: "wake",
      preset_id: 4,
      volume_percent: 0,
    });
    await s.use("create_schedule", {
      time: "23:00",
      days: [0],
      action: "standby",
      enabled: false,
      device: "Kitchen",
    });
    expect(s.schedules()).toEqual([
      {
        id: expect.any(String) as string,
        enabled: true,
        time: "07:30",
        days: [1, 5],
        action: "on",
        presetId: 4,
        volumePercent: 0,
      },
      {
        id: expect.any(String) as string,
        enabled: false,
        time: "23:00",
        days: [0],
        action: "standby",
        presetId: null,
        volumePercent: null,
        streamer: { udn: "uuid:evo", name: "Kitchen" },
      },
    ]);
    for (const extra of [{ preset_id: 4 }, { volume_percent: 0 }])
      await expect(
        s.use("create_schedule", { time: "23:00", days: [0], action: "standby", ...extra }),
      ).rejects.toThrow("only apply to wake");
    const unnamed = edits({ systemInfo: null });
    await expect(
      unnamed.use("create_schedule", { time: "23:00", days: [0], action: "wake", device: "K" }),
    ).rejects.toThrow("didn't say who it is");
  });

  it("turn one schedule off, or delete it, and leave the rest", async () => {
    const s = edits();
    for (const time of ["07:00", "08:00", "09:00"])
      await s.use("create_schedule", { time, days: [1], action: "wake" });
    const [, second, third] = s.schedules().map((x) => x.id);
    await s.use("set_schedule_enabled", { id: second, enabled: false });
    expect(s.schedules().map((x) => x.enabled)).toEqual([true, false, true]);
    await s.use("delete_schedule", { id: third });
    expect(s.schedules().map((x) => x.time)).toEqual(["07:00", "08:00"]);
    await expect(s.use("delete_schedule", { id: third })).rejects.toThrow("Use list_schedules");
    await expect(s.use("set_schedule_enabled", { id: "x", enabled: true })).rejects.toThrow("'x'");
  });
});
