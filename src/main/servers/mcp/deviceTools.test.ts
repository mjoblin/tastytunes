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
