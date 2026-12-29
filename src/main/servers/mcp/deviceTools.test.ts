import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "@shared/model";
import { commandFrames } from "../../device/commandFrames";
import type { ToolContext } from "./toolkit";

const app = vi.hoisted(() => ({ limit: null as number | null }));
vi.mock("../../data/persist", () => ({
  getSettings: () => ({ ...DEFAULT_SETTINGS, volumeLimitPercent: app.limit }),
}));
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

describe("list_devices", () => {
  it("tells the streamer connected to by its udn, whatever address was used for it", async () => {
    const device = (udn: string, host: string) => ({ udn, host, friendlyName: "Evo", model: "" });
    const connected = async (host: string, udn: string | null): Promise<string[]> => {
      const snapshot = () => ({
        connection: { phase: "connected", host },
        devices: [device("lounge", "10.0.0.5"), device("bedroom", "10.0.0.6")],
        systemInfo: { udn },
      });
      const ctx = { dm: { snapshot } } as unknown as ToolContext;
      const rows = JSON.parse(answer(await deviceTools(ctx).list_devices.handler({}))) as {
        udn: string;
        connected: boolean;
      }[];
      return rows.filter((r) => r.connected).map((r) => r.udn);
    };
    expect(await connected("evo.local", "uuid:lounge")).toEqual(["lounge"]);
    expect(await connected("10.0.0.6", null)).toEqual(["bedroom"]);
  });
});

describe("the volume tools", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    app.limit = null;
  });

  /** A streamer whose zone is `zone`: it takes a level after `slow` ms, up to its own `limit`. */
  const streamer = (zone: Record<string, unknown>, limit = 100, slow = 100) => {
    const sent: unknown[] = [];
    const snapshot = (): Record<string, unknown> => ({
      connection: { phase: "connected", host: "10.0.0.9" },
      playState: { state: "play" },
      zoneState: { ...zone },
      zoneAudio: { volume_limit_percent: limit },
    });
    const command = (cmd: Parameters<typeof commandFrames>[0]): Promise<void> => {
      const state = { ...snapshot(), volumeLimitPercent: app.limit };
      for (const { params } of commandFrames(cmd, state as never) ?? []) {
        sent.push(params);
        const step = Number(params.volume_step_change ?? 0);
        const level = Number(params.volume_percent ?? Number(zone.volume_percent) + step);
        if (zone.pre_amp_state === "on")
          setTimeout(() => (zone.volume_percent = Math.max(0, Math.min(limit, level))), slow);
      }
      return Promise.resolve();
    };
    const target = { window: true, name: "CXN", snapshot, command };
    const ctx = { target: () => Promise.resolve(target) } as unknown as ToolContext;
    const ask = async (tool: string, a: Record<string, unknown>): Promise<string> => {
      const got = deviceTools(ctx)[tool].handler(a);
      await vi.advanceTimersByTimeAsync(4000);
      const text = answer(await got);
      return text.startsWith("{") ? (JSON.parse(text) as { done: string }).done : text;
    };
    return { sent, ask };
  };
  const preAmp = (volume_percent: number): Record<string, unknown> => ({
    pre_amp_mode: true,
    pre_amp_state: "on",
    volume_percent,
  });

  it("say what the streamer took, and what held it there", async () => {
    app.limit = 60;
    const { ask } = streamer(preAmp(30));
    expect(await ask("set_volume", { volume_percent: 40 })).toBe("Volume set to 40%.");
    expect(await ask("set_volume", { volume_percent: 80 })).toBe(
      "Volume set to 60% (the app's volume limit).",
    );
    const own = streamer(preAmp(30), 50);
    expect(await own.ask("set_volume", { volume_percent: 55 })).toBe(
      "Volume set to 50% (the streamer's own volume limit).",
    );
    const near = streamer(preAmp(48), 50);
    expect(await near.ask("change_volume", { steps: -3 })).toBe("Volume down 3 steps, now 45%.");
    expect(await near.ask("change_volume", { steps: 10 })).toBe(
      "Volume up 10 steps, now 50% (the streamer's own volume limit).",
    );
  });

  it("say the volume stays where the steps can't take it, and send nothing", async () => {
    app.limit = 40;
    const top = streamer(preAmp(40));
    expect(await top.ask("change_volume", { steps: 3 })).toBe(
      "The volume stays at 40%, the app's volume limit.",
    );
    const bottom = streamer(preAmp(0));
    expect(await bottom.ask("change_volume", { steps: -1 })).toBe("The volume stays at 0%.");
    expect([...top.sent, ...bottom.sent]).toEqual([]);
  });

  it("say when the streamer hasn't confirmed the level", async () => {
    const { ask } = streamer(preAmp(30), 100, 3000);
    expect(await ask("change_volume", { steps: 2 })).toBe(
      "Volume up 2 steps. The streamer hasn't confirmed that yet: call get_status to check.",
    );
  });

  it("refuse where the streamer has no volume, and take steps alone on a Control Bus", async () => {
    const off = streamer({ pre_amp_mode: false, pre_amp_state: "off", cbus: "off" });
    const why = "This streamer's pre-amp is off, so its volume is set on the amplifier.";
    expect(await off.ask("set_volume", { volume_percent: 30 })).toBe(why);
    expect(await off.ask("change_volume", { steps: 1 })).toBe(why);
    expect(off.sent).toEqual([]);
    const bus = streamer({ pre_amp_mode: false, pre_amp_state: "off", cbus: "amplifier" });
    expect(await bus.ask("set_volume", { volume_percent: 30 })).toMatch(/Use change_volume/);
    expect(await bus.ask("change_volume", { steps: 2 })).toBe("Volume up 2 steps.");
    expect(bus.sent).toEqual([{ volume_step_change: 2 }]);
  });
});

describe("recall_preset", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("confirms a preset that is playing already, and not one the streamer ignored", async () => {
    const ask = async (lit: number[]): Promise<string> => {
      const s = {
        playState: { state: "play", queue_id: 1, metadata: { title: "Plainsong" } },
        presets: { presets: [{ id: 3, name: "Disintegration" }] },
      };
      const target = { window: true, snapshot: () => s, command: () => Promise.resolve() };
      const got = deviceTools({
        dm: { litPresetsNow: () => new Set(lit) },
        target: () => Promise.resolve(target),
      } as unknown as ToolContext).recall_preset.handler({ preset_id: 3 });
      await vi.advanceTimersByTimeAsync(4000);
      return (JSON.parse(answer(await got)) as { done: string }).done;
    };
    expect(await ask([3])).toBe("Recalled preset 3 (Disintegration).");
    expect(await ask([])).toMatch(/hasn't confirmed that yet/);
  });
});

describe("a verb to the streamer", () => {
  /** A streamer playing track 1 of 3, which says `then` a moment after it is told something. */
  function player(then: object | null, now: object = {}) {
    let state: Record<string, unknown> = {
      systemPower: { power: "ON" },
      systemInfo: { udn: "u" },
      zoneState: {
        source: "MEDIA_PLAYER",
        mute: false,
        pre_amp_mode: true,
        pre_amp_state: "on",
        volume_percent: 40,
      },
      sources: {
        sources: [
          { id: "MEDIA_PLAYER", name: "Media", ui_selectable: true },
          { id: "IR", name: "Radio", ui_selectable: true },
        ],
      },
      presets: { presets: [{ id: 4, name: "Four" }, { id: 5 }] },
      playState: {
        state: "play",
        position: 60,
        queue_id: 1,
        metadata: { title: "One", duration: 200 },
        mode_repeat: "off",
        mode_shuffle: "off",
      },
      ...now,
    };
    const sent: unknown[] = [];
    const slept: unknown[] = [];
    const target = {
      window: true,
      name: "Lounge",
      host: "h",
      snapshot: () => state,
      command: (cmd: unknown) => {
        sent.push(cmd);
        if (then)
          setTimeout(() => {
            state = { ...state, ...then };
          }, 200);
        return Promise.resolve();
      },
      setSleep: (t: unknown) => void slept.push(t),
    };
    const tools = deviceTools({
      dm: { litPresetsNow: () => new Set([4]), snapshot: () => state },
      target: () => Promise.resolve(target),
    } as unknown as ToolContext);
    const use = async (name: string, args: object = {}) => {
      const done = Promise.resolve(tools[name].handler(args as never));
      done.catch(() => {});
      await vi.advanceTimersByTimeAsync(4000);
      const got = await done;
      const text = answer(got);
      return {
        refused: got.isError === true,
        text,
        ...(text.startsWith("{") ? (JSON.parse(text) as { done: string; confirmed?: false }) : {}),
      };
    };
    return { use, sent, slept };
  }
  const state = (over: object, metadata: object = { title: "One", duration: 200 }) => ({
    playState: { state: "play", queue_id: 1, position: 60, metadata, ...over },
  });
  const zone = (over: object) => ({
    zoneState: {
      source: "MEDIA_PLAYER",
      pre_amp_mode: true,
      pre_amp_state: "on",
      volume_percent: 40,
      ...over,
    },
  });
  beforeEach(() => {
    vi.useFakeTimers();
    app.limit = null;
  });
  afterEach(() => vi.useRealTimers());

  // each with what is sent, what it is told, the state that means it took, and one that doesn't
  const next = state({ queue_id: 2 }, { title: "Two" });
  const VERBS: Array<[string, object, object, string, object, object]> = [
    ["play", {}, { type: "play" }, "Playing.", state({}), state({ state: "pause" })],
    ["pause", {}, { type: "pause" }, "Paused.", state({ state: "pause" }), state({})],
    ["stop", {}, { type: "stop" }, "Stopped.", state({ state: "stop" }), state({ state: "pause" })],
    ["next_track", {}, { type: "nextTrack" }, "Skipped to the next track.", next, state({})],
    [
      "previous_track",
      {},
      { type: "previousTrack" },
      "Went back to the previous track.",
      next,
      state({}),
    ],
    [
      "play_queue_item",
      { id: 2 },
      { type: "playQueueId", queueId: 2 },
      "Playing queue item 2.",
      next,
      state({ state: "buffering", queue_id: 2 }),
    ],
    [
      "set_shuffle",
      { on: true },
      { type: "setShuffle", mode: "all" },
      "Shuffle on.",
      state({ mode_shuffle: "all" }),
      state({ mode_shuffle: "off" }),
    ],
    [
      "set_shuffle",
      { on: false },
      { type: "setShuffle", mode: "off" },
      "Shuffle off.",
      state({ mode_shuffle: "off" }),
      state({ mode_shuffle: "all" }),
    ],
    [
      "set_repeat",
      { mode: "one" },
      { type: "setRepeat", mode: "one" },
      "Repeat one.",
      state({ mode_repeat: "one" }),
      state({ mode_repeat: "off" }),
    ],
    [
      "set_volume",
      { volume_percent: 30 },
      { type: "setVolumePercent", percent: 30 },
      "Volume set to 30%.",
      zone({ volume_percent: 31 }),
      zone({ volume_percent: 33 }),
    ],
    [
      "set_mute",
      { muted: true },
      { type: "setMute", mute: true },
      "Muted.",
      zone({ mute: true }),
      zone({ mute: false }),
    ],
    [
      "set_source",
      { id: "IR" },
      { type: "setSource", sourceId: "IR" },
      "Switched to Radio.",
      zone({ source: "IR" }),
      zone({ source: "AIRPLAY" }),
    ],
    [
      "seek",
      { position_seconds: 90 },
      { type: "seek", positionSecs: 90 },
      "Moved to 90s.",
      state({ position: 91 }),
      state({ position: 60 }),
    ],
    [
      "seek",
      { relative_seconds: -30 },
      { type: "seek", positionSecs: 30 },
      "Moved to 30s.",
      state({ position: 30 }),
      state({ position: 60 }),
    ],
  ];
  // what it was before isn't what is asked for, so the state after is what confirms it
  const before: Record<string, object> = {
    play: state({ state: "pause" }),
    set_shuffle: state({ mode_shuffle: "other" }),
  };
  it.each(VERBS)("%s %j is sent, and done once the streamer says so", async (...row) => {
    const [name, args, cmd, said, took, not] = row;
    const good = player(took, before[name]);
    const yes = await good.use(name, args);
    expect(good.sent).toEqual([cmd]);
    expect([yes.done, yes.confirmed]).toEqual([said, undefined]);
    const no = await player(not, before[name]).use(name, args);
    expect(no.done).toContain("hasn't confirmed that yet");
    expect(no.confirmed).toBe(false);
  });

  it("a preset is recalled by its number, one there is, and said with its name", async () => {
    const p = player(next);
    expect((await p.use("recall_preset", { preset_id: 5 })).done).toBe("Recalled preset 5.");
    expect(p.sent).toEqual([{ type: "recallPreset", presetId: 5 }]);
    expect((await player(next).use("recall_preset", { preset_id: 4 })).done).toBe(
      "Recalled preset 4 (Four).",
    );
    const none = await p.use("recall_preset", { preset_id: 6 });
    expect([none.refused, none.text]).toEqual([true, "No preset 6. Use list_presets."]);
  });

  it("a source is one the streamer has", async () => {
    const p = player(null);
    expect((await p.use("set_source", { id: "TV" })).refused).toBe(true);
    expect(p.sent).toEqual([]);
  });

  it("a seek is to one place, never before the start", async () => {
    const p = player(state({ position: 0 }));
    expect((await p.use("seek", {})).refused).toBe(true);
    expect((await p.use("seek", { position_seconds: 1, relative_seconds: 1 })).refused).toBe(true);
    await p.use("seek", { relative_seconds: -500 });
    expect(p.sent).toEqual([{ type: "seek", positionSecs: 0 }]);
  });

  it("power is on, or the standby the network can wake", async () => {
    const p = player(null);
    await p.use("set_power", { state: "on" });
    await p.use("set_power", { state: "standby" });
    expect(p.sent).toEqual([
      { type: "power", power: "ON" },
      { type: "power", power: "NETWORK" },
    ]);
  });

  it("a sleep timer is some minutes or this track's end, doing what Settings says", async () => {
    const p = player(null);
    const other = DEFAULT_SETTINGS.sleepAction === "pause" ? "standby" : "pause";
    await p.use("set_sleep_timer", { minutes: 15 });
    expect(p.slept[0]).toMatchObject({
      action: DEFAULT_SETTINGS.sleepAction,
      minutes: 15,
      trackKey: null,
    });
    expect((p.slept[0] as { firesAt: number }).firesAt).toBe(Date.now() - 4000 + 15 * 60_000);
    await p.use("set_sleep_timer", { end_of_track: true, action: other });
    expect(p.slept[1]).toMatchObject({ action: other, minutes: null, firesAt: null });
    expect((p.slept[1] as { trackKey: string }).trackKey).toBeTruthy();
    expect((await p.use("set_sleep_timer")).refused).toBe(true);
    const silent = player(null, { playState: null });
    expect((await silent.use("set_sleep_timer", { end_of_track: true })).refused).toBe(true);
    await p.use("cancel_sleep_timer");
    expect(p.slept).toHaveLength(3);
    expect(p.slept[2]).toBeNull();
  });

  it("the queue is read around the playing track, or from where it is asked", async () => {
    const items = Array.from({ length: 80 }, (_, i) => ({
      id: 100 + i,
      position: i,
      metadata: i === 1 ? { name: "A stream" } : { title: `T${i}`, album: "Record", duration: 9 },
    }));
    const p = player(null, { queue: { play_id: 120, total: 80, items } });
    const read = async (args: object) =>
      JSON.parse((await p.use("list_queue", args)).text) as Record<string, unknown> & {
        items: Array<Record<string, unknown>>;
      };
    const around = await read({});
    expect(around).toMatchObject({
      current_id: 120,
      current_position: 20,
      total: 80,
      offset: 15,
      returned: 50,
    });
    expect(around.items[0]).toEqual({
      id: 115,
      position: 15,
      title: "T15",
      artist: null,
      album: "Record",
      duration_seconds: 9,
    });
    const asked = await read({ offset: 0, limit: 2 });
    expect(asked.items.map((i) => i.title)).toEqual(["T0", "A stream"]);
    const none = player(null, { queue: null });
    expect(JSON.parse((await none.use("list_queue")).text)).toMatchObject({
      current_id: null,
      current_position: null,
      total: 0,
      offset: 0,
      returned: 0,
    });
  });

  it("the sources say which is on", async () => {
    const got = JSON.parse((await player(null).use("list_sources")).text) as Array<{
      id: string;
      active: boolean;
    }>;
    expect(got.map((s) => [s.id, s.active])).toEqual([
      ["MEDIA_PLAYER", true],
      ["IR", false],
    ]);
  });
});
