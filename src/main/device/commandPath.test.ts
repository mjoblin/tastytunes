import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StreamerCommand } from "@shared/ipc";

const settings = vi.hoisted(() => ({ volumeLimitPercent: null as number | null }));
vi.mock("../data/persist", () => ({ getSettings: () => settings }));

import {
  type CommandConnection,
  FADE_TAKEOVER,
  openAgain,
  sendCommand,
  writesAnything,
} from "./commandPath";
import type { SmoipSocket } from "./smoipSocket";
import { emptyCache, type PresetVolumeAfterRecall, type StreamerCache } from "./streamerCache";
import type { VolumeFader } from "./volumeFader";

/** A connection of fakes: a socket that records what it sends, a fader that may be mid-fade. */
function connection(
  opts: {
    open?: boolean;
    socket?: boolean;
    asleep?: boolean;
    fading?: boolean;
    back?: boolean;
    quiet?: boolean;
  } = {},
) {
  const sent: Array<{ path: string; params: unknown }> = [];
  let open = opts.open ?? true;
  const socket = {
    host: "streamer.local",
    isOpen: () => open,
    send: (path: string, params: unknown) => sent.push({ path, params }),
  } as unknown as SmoipSocket;
  const cache: StreamerCache = emptyCache();
  cache.systemPower = { power: opts.asleep ? "NETWORK" : "ON" };
  const fader = { interruptible: opts.fading ?? false, cancelFade: vi.fn() };
  const presetLevel = { onCommand: vi.fn() };
  const refusals: string[] = [];
  const conn: CommandConnection = {
    cache: () => cache,
    socket: () => (opts.socket === false ? null : socket),
    fader: fader as unknown as VolumeFader,
    presetLevel: presetLevel as unknown as PresetVolumeAfterRecall,
    ensureAwake: vi.fn(() => {
      cache.systemPower = { power: "ON" };
      return Promise.resolve();
    }),
    socketBack: vi.fn(() => Promise.resolve(opts.back ?? true)),
    refuse: (cmd, why) => {
      refusals.push(`${cmd.type}: ${why}`);
      return opts.quiet ? null : new Error(why);
    },
  };
  return { conn, sent, fader, presetLevel, refusals, socket, close: () => (open = false) };
}

const volume: StreamerCommand = { type: "setVolumePercent", percent: 30 };
const recall: StreamerCommand = { type: "recallPreset", presetId: 3 };

describe("one command path for every connection", () => {
  it("a volume, power or transport command takes over from a running fade; the fade's own write and other verbs don't", async () => {
    const mid = connection({ fading: true });
    await sendCommand(mid.conn, volume);
    expect(mid.fader.cancelFade).toHaveBeenCalledWith(false);
    const own = connection({ fading: false });
    await sendCommand(own.conn, volume);
    expect(own.fader.cancelFade).not.toHaveBeenCalled();
    const other = connection({ fading: true });
    await sendCommand(other.conn, recall);
    expect(other.fader.cancelFade).not.toHaveBeenCalled();
    expect([...FADE_TAKEOVER]).toEqual(
      expect.arrayContaining(["setVolumePercent", "power", "pause", "play", "togglePlayback"]),
    );
  });

  it("a plain write goes out as its frames, under the volume limit's rule, and is done", async () => {
    const c = connection();
    expect(await sendCommand(c.conn, volume)).toBeNull();
    expect(c.sent).toEqual([{ path: "/zone/state", params: { volume_percent: 30 } }]);
    expect(c.presetLevel.onCommand).toHaveBeenCalledWith("setVolumePercent");
  });

  it("a verb that isn't a plain write comes back to the connection with its open socket", async () => {
    const c = connection();
    expect(await sendCommand(c.conn, recall)).toBe(c.socket);
    expect(c.sent).toEqual([]);
  });

  it("no connection, or a socket that isn't open, is refused in the connection's words, quietly where it says so", async () => {
    const none = connection({ socket: false, quiet: true });
    expect(await sendCommand(none.conn, volume)).toBeNull();
    expect(none.refusals).toEqual(["setVolumePercent: no connection"]);
    const closed = connection({ open: false });
    await expect(sendCommand(closed.conn, volume)).rejects.toThrow("not open");
    expect(closed.sent).toEqual([]);
  });

  it("a play-shaped command wakes a sleeping streamer first, and never writes into a socket that didn't come back", async () => {
    const back = connection({ asleep: true, back: true });
    await sendCommand(back.conn, { type: "play" });
    expect(back.conn.ensureAwake).toHaveBeenCalled();
    expect(back.sent.map((f) => f.path)).toEqual(["/zone/play_control"]);
    const gone = connection({ asleep: true, back: false });
    await expect(sendCommand(gone.conn, recall)).rejects.toThrow("not open after the wake");
    expect(gone.sent).toEqual([]);
    const awake = connection();
    await sendCommand(awake.conn, { type: "play" });
    expect(awake.conn.ensureAwake).not.toHaveBeenCalled();
  });

  it("four volume steps in one instant from two below the limit stop at the limit, from any caller", async () => {
    settings.volumeLimitPercent = 40;
    try {
      const c = connection();
      c.conn.cache().zoneState = { volume_percent: 38 } as StreamerCache["zoneState"];
      const up: StreamerCommand = { type: "volumeStepChange", delta: 1 };
      // sent before the streamer answers any of them
      await Promise.all([1, 2, 3, 4].map(() => sendCommand(c.conn, up)));
      expect(c.sent).toEqual([
        { path: "/zone/state", params: { volume_step_change: 1 } },
        { path: "/zone/state", params: { volume_percent: 40 } },
      ]);
    } finally {
      settings.volumeLimitPercent = null;
    }
  });

  it("says a step up at the limit sends nothing, counting a level asked and not yet heard", async () => {
    settings.volumeLimitPercent = 40;
    try {
      const c = connection();
      const cache = c.conn.cache();
      const up: StreamerCommand = { type: "volumeStepChange", delta: 1 };
      const down: StreamerCommand = { type: "volumeStepChange", delta: -1 };
      cache.zoneState = { volume_percent: 40 } as StreamerCache["zoneState"];
      expect(writesAnything(up, cache)).toBe(false);
      expect(writesAnything(down, cache)).toBe(true);
      // one below, and a step asked that the streamer hasn't answered: the next has nowhere to go
      cache.zoneState = { volume_percent: 39 } as StreamerCache["zoneState"];
      expect(writesAnything(up, cache)).toBe(true);
      await sendCommand(c.conn, up);
      expect(writesAnything(up, cache)).toBe(false);
      // a command that isn't a plain write counts as sending
      expect(writesAnything(recall, cache)).toBe(true);
    } finally {
      settings.volumeLimitPercent = null;
    }
  });

  it("the asked level gives way to the next level the streamer reports, and a new connection has none", async () => {
    settings.volumeLimitPercent = 40;
    try {
      const c = connection();
      const cache = c.conn.cache();
      cache.zoneState = { volume_percent: 39 } as StreamerCache["zoneState"];
      const up: StreamerCommand = { type: "volumeStepChange", delta: 1 };
      await sendCommand(c.conn, up);
      await sendCommand(c.conn, up);
      expect(c.sent.map((f) => f.params)).toEqual([{ volume_percent: 40 }]);
      // the knob turned down on the streamer: its report is the level now
      cache.zoneState = { volume_percent: 30 } as StreamerCache["zoneState"];
      await sendCommand(c.conn, up);
      expect(c.sent.at(-1)?.params).toEqual({ volume_step_change: 1 });
      // another connection (its own cache) reads only what its streamer reports
      const other = connection();
      other.conn.cache().zoneState = { volume_percent: 38 } as StreamerCache["zoneState"];
      await sendCommand(other.conn, up);
      expect(other.sent.map((f) => f.params)).toEqual([{ volume_step_change: 1 }]);
    } finally {
      settings.volumeLimitPercent = null;
    }
  });

  describe("a raise held while the streamer's reports come late", () => {
    const up = (delta: number): StreamerCommand => ({ type: "volumeStepChange", delta });
    /** A streamer at `from` that does each write as it comes, but for those `drops` names, and
     *  reports its level `lag` ms later. */
    const streamer = (from: number, lag: number, drops: number[] = []) => {
      const { conn, socket } = connection();
      const cache = conn.cache();
      const report = (level: number, muted = false) =>
        void (cache.zoneState = {
          volume_percent: level,
          mute: muted,
        } as StreamerCache["zoneState"]);
      report(from);
      const at = { level: from, loudest: from, writes: 0 };
      socket.send = (_path, params) => {
        if (drops.includes(++at.writes)) return;
        const p = params as { volume_percent?: number; volume_step_change?: number };
        at.level = p.volume_percent ?? at.level + (p.volume_step_change ?? 0);
        at.loudest = Math.max(at.loudest, at.level);
        const { level } = at;
        setTimeout(() => report(level), lag);
      };
      const stall = (wait: (write: () => void) => void) => {
        const { send } = socket;
        socket.send = (path, params) => wait(() => send(path, params));
      };
      return { at, conn, report, stall };
    };
    /** Held at the pace the app sends at. */
    const hold = async (conn: CommandConnection, delta: number, presses: number) => {
      for (let i = 0; i < presses; i++) {
        await sendCommand(conn, up(delta));
        await vi.advanceTimersByTimeAsync(200);
      }
    };
    beforeEach(() => {
      vi.useFakeTimers();
      settings.volumeLimitPercent = 40;
    });
    afterEach(() => {
      vi.useRealTimers();
      settings.volumeLimitPercent = null;
    });

    it("stops at the limit, however late they are, and gets there", async () => {
      for (const lag of [0, 100, 250, 450, 700, 2500])
        for (const [from, delta] of [
          [29, 5],
          [30, 1],
          [33, 3],
        ]) {
          const s = streamer(from, lag);
          await hold(s.conn, delta, 15);
          expect([lag, delta, s.at.loudest]).toEqual([lag, delta, 40]);
        }
    });

    it("stops there after a level set lower on the way, and with other news of the zone between", async () => {
      const s = streamer(38, 450);
      await sendCommand(s.conn, { type: "setVolumePercent", percent: 20 });
      await sendCommand(s.conn, { type: "setVolumePercent", percent: 39 });
      await vi.advanceTimersByTimeAsync(100);
      s.report(38, true); // muted by the remote: the level in it is the old one
      await hold(s.conn, 5, 10);
      expect(s.at.loudest).toBe(40);
    });

    it("goes on from the level reported once a step the streamer passed over is given up", async () => {
      for (const lost of [[2], [1], [1, 2]]) {
        const s = streamer(38, 100, lost);
        await hold(s.conn, 1, 5);
        // held to the level asked for some seconds, as it could still come
        await vi.advanceTimersByTimeAsync(5_000);
        await hold(s.conn, 1, 5);
        expect([lost, s.at.level, s.at.loudest]).toEqual([lost, 40, 40]);
      }
    });

    it("goes up by its own step, long after the streamer was turned to a level on the way", async () => {
      const s = streamer(20, 100, [1]);
      await sendCommand(s.conn, { type: "setVolumePercent", percent: 40 });
      s.at.level = 30;
      s.report(30);
      await vi.advanceTimersByTimeAsync(60_000);
      await hold(s.conn, 1, 1);
      expect(s.at.level).toBe(31);
    });

    it("never passes the limit when a stalled network lets every step through at once", async () => {
      const s = streamer(30, 100);
      const waiting: Array<() => void> = [];
      s.stall((write) => void waiting.push(write));
      await hold(s.conn, 1, 8);
      await vi.advanceTimersByTimeAsync(6_000);
      await hold(s.conn, 1, 8);
      for (const go of waiting) go();
      expect(s.at.loudest).toBeLessThanOrEqual(40);
    });

    it("goes on from a level turned down on the streamer meanwhile", async () => {
      const s = streamer(39, 100);
      await hold(s.conn, 1, 2);
      s.at.level = 25;
      s.report(25);
      await hold(s.conn, 1, 3);
      expect(s.at.level).toBe(28);
    });
  });

  it("openAgain waits for the socket, and gives up once another has taken its place", async () => {
    const c = connection({ open: false });
    let open = false;
    const socket = { isOpen: () => open } as unknown as SmoipSocket;
    setTimeout(() => (open = true), 250);
    expect(await openAgain(socket, () => true, 2000)).toBe(true);
    expect(await openAgain(c.socket, () => false, 2000)).toBe(false);
  });
});
