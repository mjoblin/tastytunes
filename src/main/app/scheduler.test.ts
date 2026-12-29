/**
 * Catch-up on resume: which missed schedule a wake offers (pickCatchUp).
 *
 * The three rules are the user's decisions (a 10-minute window, a turn-off is
 * never caught up, only the latest miss is offered), and each is a one-line
 * edit away from being silently inverted. The clock is synthetic: a schedule
 * due at 07:00 today, the machine asleep from just before it.
 *
 * Then the tick and the offer on a fake clock, over a device manager that
 * holds only its connection and the log, and another streamer reached on a
 * background connection that answers when the test says.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Schedule } from "@shared/model";

const sys = vi.hoisted(() => ({
  settings: {
    schedules: [] as unknown[],
    knownDevices: [] as Array<{ udn: string; host: string }>,
    lastHost: null as string | null,
  },
}));
/** Another streamer's background connection: ready() waits for answer() once held. */
const other = vi.hoisted(() => {
  let open: (ok: boolean) => void = () => {};
  let answered = Promise.resolve(true);
  return {
    hold: (): void => {
      answered = new Promise((r) => (open = r));
    },
    answer: (ok: boolean): void => open(ok),
    remote: {
      ready: () => answered,
      cache: { playState: null, presets: null },
      command: vi.fn(async () => {}),
      preAmpVolume: () => null,
      fadeInTo: async () => {},
    },
  };
});
/** Streamers told apart by the address they answer at. */
const homes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("electron", () => ({ Notification: { isSupported: () => false } }));
vi.mock("../data/persist", () => ({ getSettings: () => sys.settings }));
vi.mock("../device/remoteStreamer", () => ({
  remoteStreamers: { get: (host: string) => homes.get(host) ?? other.remote, forget: () => {} },
}));

import {
  CATCH_UP_WINDOW_MS,
  catchUpOnResume,
  noteSuspend,
  pickCatchUp,
  runMissedSchedule,
  startScheduler,
} from "./scheduler";

const DAYS = [0, 1, 2, 3, 4, 5, 6];

const at = (h: number, m: number): number => {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d.getTime();
};

const sched = (o: Partial<Schedule> = {}): Schedule => ({
  id: "a",
  enabled: true,
  time: "07:00",
  days: DAYS,
  action: "on",
  presetId: 1,
  volumePercent: 25,
  ...o,
});

/** Woken at 07:nowM, asleep since 06:sleptM. */
const pick = (list: Schedule[], nowM: number, sleptM: number) =>
  pickCatchUp(list, { now: at(7, nowM), sleptAt: at(6, sleptM) });

describe("pickCatchUp", () => {
  it("has a 10-minute window", () => {
    expect(CATCH_UP_WINDOW_MS).toBe(600_000);
  });

  it("offers a miss inside the window", () => {
    expect(pick([sched()], 4, 55)).not.toBeNull();
  });

  it("does not offer a miss past the window", () => {
    expect(pick([sched()], 11, 55)).toBeNull();
  });

  it("never offers a missed turn-off", () => {
    expect(pick([sched({ action: "standby" })], 4, 55)).toBeNull();
  });

  it("collapses two misses to the latest", () => {
    const early = sched({ id: "early" });
    const late = sched({ id: "late", time: "07:05" });
    expect(pick([early, late], 6, 55)?.schedule.id).toBe("late");
  });

  it("does not catch up a miss from before the sleep", () => {
    expect(pickCatchUp([sched()], { now: at(7, 4), sleptAt: at(7, 2) })).toBeNull();
  });

  it("never offers an earlier miss over a later one already acted on", () => {
    const early = sched({ id: "early" });
    const late = sched({ id: "late", time: "07:05" });
    const ran = new Map([["late", `${new Date(at(7, 5)).toDateString()} 07:05`]]);
    const opts = { now: at(7, 6), sleptAt: at(6, 55) };
    expect(pickCatchUp([early, late], { ...opts, fired: ran })).toBeNull();
    // the earlier one acted on leaves the later to offer
    const before = new Map([["early", `${new Date(at(7, 0)).toDateString()} 07:00`]]);
    expect(pickCatchUp([early, late], { ...opts, fired: before })?.schedule.id).toBe("late");
  });
});

/** A moment on one fixed day, for the fake clock. */
const on = (h: number, m: number, sec = 0): number => new Date(2026, 0, 5, h, m, sec).getTime();

/** The window's device manager: its connection, its streamer's udn, and what it was told. */
function windowDm(phase: "connected" | "connecting") {
  return {
    connectionNow: { phase } as { phase: string },
    answers: () => Promise.resolve(true),
    snapshot: () => ({ systemInfo: { udn: "window-udn" }, devices: [] }),
    streamerNow: { playState: null as { state: string } | null, presets: null },
    discover: async () => {},
    log: vi.fn(),
    setMissedSchedule: vi.fn(),
    command: vi.fn(async () => {}),
    preAmpVolume: () => null,
    fadeInTo: async () => {},
  };
}

describe("the tick", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(on(7, 0, 5));
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("says in the log when the window's streamer wasn't connected all through the minute", async () => {
    sys.settings.schedules = [sched({ id: "dark" })];
    const dm = windowDm("connecting");
    startScheduler(dm as never);
    // the first check at 07:00:08, then every 15 s: each in the minute waits for the connection
    await vi.advanceTimersByTimeAsync(45_000);
    expect(dm.log).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(dm.log).toHaveBeenCalledWith(
      "warn",
      "schedule",
      "the streamer wasn't connected: the schedule at 07:00 didn't run",
    );
    await vi.advanceTimersByTimeAsync(60_000);
    expect(dm.log).toHaveBeenCalledTimes(1);
    expect(dm.command).not.toHaveBeenCalled();
  });

  it("goes on with the streamer it started on when the window turns to another", async () => {
    sys.settings.schedules = [sched({ id: "stays", presetId: 4 })];
    const dm = windowDm("connected");
    dm.connectionNow = { phase: "connected", host: "10.0.0.5" } as { phase: string };
    startScheduler(dm as never);
    await vi.advanceTimersByTimeAsync(3_500);
    expect(dm.command).toHaveBeenCalledWith({ type: "power", power: "ON" });
    other.remote.command.mockClear();
    dm.command.mockClear();
    dm.connectionNow = { phase: "connected", host: "10.0.0.6" } as { phase: string };
    await vi.advanceTimersByTimeAsync(3_000);
    expect(dm.command).not.toHaveBeenCalled();
    expect(other.remote.command).toHaveBeenCalledWith(
      expect.objectContaining({ type: "recallPreset", presetId: 4 }),
    );
  });

  it("says nothing when the streamer comes back within the minute and the schedule runs", async () => {
    sys.settings.schedules = [sched({ id: "back" })];
    const dm = windowDm("connecting");
    startScheduler(dm as never);
    await vi.advanceTimersByTimeAsync(3_000);
    dm.connectionNow = { phase: "connected" };
    await vi.advanceTimersByTimeAsync(12_000);
    expect(dm.command).toHaveBeenCalledWith({ type: "power", power: "ON" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(dm.log).not.toHaveBeenCalled();
  });
});

describe("a schedule for another streamer whose address changed", () => {
  const asked: string[] = [];
  /** A streamer that answers with that udn (null: it doesn't say), or an address with none. */
  const home = (udn: string | null | undefined) => ({
    ready: () => Promise.resolve(udn !== undefined),
    cache: { playState: null, presets: null, systemInfo: { udn } },
    command: (c: { type: string }) => Promise.resolve(void asked.push(`${c.type} to ${udn}`)),
    preAmpVolume: () => null,
    fadeInTo: async () => {},
  });
  const kitchen = sched({ streamer: { udn: "kitchen", name: "Kitchen" } });
  /** The window's device manager, whose sweep finds the kitchen at `found`. */
  const dmFinding = (found: string | null) => {
    const dm = windowDm("connected");
    dm.discover = vi.fn(() => {
      if (found) sys.settings.knownDevices = [{ udn: "kitchen", host: found }];
      return Promise.resolve();
    });
    return dm;
  };
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(on(7, 0, 5));
    asked.length = 0;
    sys.settings.knownDevices = [{ udn: "kitchen", host: "10.0.0.9" }];
  });
  afterEach(() => {
    homes.clear();
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("finds it where it is now, and leaves the streamer at its old address alone", async () => {
    homes.set("10.0.0.9", home("bedroom")).set("10.0.0.12", home("kitchen"));
    sys.settings.schedules = [{ ...kitchen, id: "moved" }];
    startScheduler(dmFinding("10.0.0.12") as never);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked).toEqual([
      "power to kitchen",
      "recallPreset to kitchen",
      "setVolumePercent to kitchen",
    ]);
  });

  it("finds it where it is now when nothing answers at its old address", async () => {
    homes.set("10.0.0.9", home(undefined)).set("10.0.0.12", home("kitchen"));
    sys.settings.schedules = [{ ...kitchen, id: "moved-dark" }];
    startScheduler(dmFinding("10.0.0.12") as never);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked[0]).toBe("power to kitchen");
  });

  it("asks nothing of another streamer when it isn't found, and says so in the log", async () => {
    homes.set("10.0.0.9", home("bedroom"));
    sys.settings.schedules = [{ ...kitchen, id: "gone-dark" }];
    const dm = dmFinding(null);
    startScheduler(dm as never);
    await vi.advanceTimersByTimeAsync(130_000);
    expect(asked).toEqual([]);
    expect(dm.log).toHaveBeenCalledTimes(1);
    expect(dm.log).toHaveBeenCalledWith(
      "warn",
      "schedule",
      "Kitchen didn't answer at 10.0.0.9: the schedule at 07:00 didn't run",
    );
  });

  it("runs once when it answers only later in the schedule's minute", async () => {
    homes.set("10.0.0.9", home(undefined));
    sys.settings.schedules = [{ ...kitchen, id: "slow" }];
    const dm = dmFinding(null);
    startScheduler(dm as never);
    // the first check at 07:00:08 finds nothing there
    await vi.advanceTimersByTimeAsync(5_000);
    homes.set("10.0.0.9", home("kitchen"));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(asked.filter((a) => a.startsWith("power"))).toEqual(["power to kitchen"]);
    expect(dm.log).not.toHaveBeenCalled();
  });

  it("runs on one that doesn't say its udn, at its address as before, with no sweep", async () => {
    homes.set("10.0.0.9", home(null));
    sys.settings.schedules = [{ ...kitchen, id: "unsaid" }];
    const dm = dmFinding("10.0.0.12");
    startScheduler(dm as never);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(asked[0]).toBe("power to null");
    expect(dm.discover).not.toHaveBeenCalled();
  });
});

describe("the offer after a wake", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    other.remote.command.mockClear();
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("leaves a schedule woken inside its own minute to the tick, which runs it, never offered too", async () => {
    // woken at 07:00:05, inside the minute of a schedule for another streamer
    vi.setSystemTime(on(7, 0, 5));
    sys.settings.schedules = [
      sched({ id: "kitchen", streamer: { udn: "kitchen-udn", name: "Kitchen" } }),
    ];
    sys.settings.knownDevices = [{ udn: "kitchen-udn", host: "10.0.0.9" }];
    const dm = windowDm("connected");
    noteSuspend(on(6, 55));
    other.hold();
    startScheduler(dm as never);
    catchUpOnResume(dm as never);
    // the offer looks at 07:00:07 and leaves it; the tick comes at 07:00:08 and waits on Kitchen
    await vi.advanceTimersByTimeAsync(3_000);
    other.answer(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(other.remote.command).toHaveBeenCalledWith({ type: "power", power: "ON" });
    // looked at again once the minute is out: run, so nothing is offered
    await vi.advanceTimersByTimeAsync(60_000);
    expect(dm.setMissedSchedule).not.toHaveBeenCalled();
  });

  it("runs a schedule woken inside its own minute while music plays, as any at its time", async () => {
    // right after a wake, "playing" may be the state from before the sleep
    vi.setSystemTime(on(7, 0, 5));
    sys.settings.schedules = [sched({ id: "playing" })];
    const dm = windowDm("connected");
    dm.streamerNow.playState = { state: "play" };
    noteSuspend(on(6, 55));
    startScheduler(dm as never);
    catchUpOnResume(dm as never);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(dm.command).toHaveBeenCalledWith({ type: "power", power: "ON" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(dm.setMissedSchedule).not.toHaveBeenCalled();
    expect(dm.log).not.toHaveBeenCalled();
  });

  /** The window's connection as it is after a wake: up by its word, and dead. It takes five
   *  seconds to say so, then is connected again after `backMs`. */
  const deadAfterWake = (backMs: number) => {
    const dm = windowDm("connected");
    let alive = false;
    dm.answers = () =>
      alive
        ? Promise.resolve(true)
        : new Promise((said) =>
            setTimeout(() => {
              dm.connectionNow = { phase: "disconnected" };
              said(false);
              setTimeout(() => {
                alive = true;
                dm.connectionNow = { phase: "connected" };
              }, backMs);
            }, 5_000),
          );
    return dm;
  };

  it("runs a schedule woken inside its minute once the connection from before the sleep is replaced", async () => {
    vi.setSystemTime(on(7, 0, 5));
    sys.settings.schedules = [sched({ id: "stale" })];
    const dm = deadAfterWake(2_000);
    noteSuspend(on(6, 0));
    startScheduler(dm as never);
    catchUpOnResume(dm as never);
    // asked at 07:00:08, given up at :13; nothing is sent into the dead connection
    await vi.advanceTimersByTimeAsync(9_000);
    expect(dm.command).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(dm.command.mock.calls).toEqual([
      [{ type: "power", power: "ON" }],
      [{ type: "recallPreset", presetId: 1, skipVolume: true }],
      [{ type: "setVolumePercent", percent: 25 }],
    ]);
    expect(dm.setMissedSchedule).not.toHaveBeenCalled();
    expect(dm.log).not.toHaveBeenCalled();
  });

  it("offers it when the minute is out before the streamer answers again", async () => {
    // the only check in the minute comes at 07:00:58, and is still waiting as the minute ends
    vi.setSystemTime(on(7, 0, 55));
    sys.settings.schedules = [sched({ id: "stale-late" })];
    const dm = deadAfterWake(2_000);
    noteSuspend(on(6, 0));
    startScheduler(dm as never);
    catchUpOnResume(dm as never);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(dm.command).not.toHaveBeenCalled();
    expect(dm.setMissedSchedule).toHaveBeenCalledTimes(1);
    expect(dm.setMissedSchedule).toHaveBeenCalledWith({
      scheduleId: "stale-late",
      dueAt: on(7, 0),
    });
  });

  it("offers a schedule woken inside its minute once the minute is out, when no tick ran it", async () => {
    vi.setSystemTime(on(7, 0, 30));
    sys.settings.schedules = [sched({ id: "untaken" })];
    const dm = windowDm("connected");
    noteSuspend(on(6, 55));
    catchUpOnResume(dm as never);
    await vi.advanceTimersByTimeAsync(29_000);
    expect(dm.setMissedSchedule).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(dm.setMissedSchedule).toHaveBeenCalledWith({ scheduleId: "untaken", dueAt: on(7, 0) });
    expect(dm.command).not.toHaveBeenCalled();
  });

  it("offers a schedule for another streamer woken after its minute, the tick leaving it be", async () => {
    vi.setSystemTime(on(7, 4));
    sys.settings.schedules = [
      sched({ id: "kitchen-late", streamer: { udn: "kitchen-udn", name: "Kitchen" } }),
    ];
    sys.settings.knownDevices = [{ udn: "kitchen-udn", host: "10.0.0.9" }];
    const dm = windowDm("connected");
    noteSuspend(on(6, 55));
    other.hold();
    startScheduler(dm as never);
    catchUpOnResume(dm as never);
    // the offer claims it at 07:04:02 and waits on Kitchen; the tick comes at 07:04:03
    await vi.advanceTimersByTimeAsync(3_000);
    other.answer(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(dm.setMissedSchedule).toHaveBeenCalledWith({
      scheduleId: "kitchen-late",
      dueAt: on(7, 0),
    });
    expect(other.remote.command).not.toHaveBeenCalled();
  });

  it("runs the later of two schedules woken inside its minute, and offers the earlier miss not at all", async () => {
    // wake schedules at 06:58 and 07:00, woken at 07:00:05: the tick first, or the offer's look
    for (const tickFirst of [true, false]) {
      vi.setSystemTime(on(7, 0, 5));
      const early = sched({ id: `early-${tickFirst}`, time: "06:58", presetId: 2 });
      const late = sched({ id: `late-${tickFirst}`, presetId: 3 });
      sys.settings.schedules = [early, late];
      const dm = windowDm("connected");
      noteSuspend(on(6, 55));
      startScheduler(dm as never);
      if (tickFirst) await vi.advanceTimersByTimeAsync(3_000);
      catchUpOnResume(dm as never);
      await vi.advanceTimersByTimeAsync(70_000);
      expect(dm.command).toHaveBeenCalledWith(
        expect.objectContaining({ type: "recallPreset", presetId: 3 }),
      );
      expect(dm.command).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: "recallPreset", presetId: 2 }),
      );
      expect(dm.setMissedSchedule).not.toHaveBeenCalled();
      vi.clearAllTimers();
    }
  });

  it("says in the log when the window's streamer doesn't reconnect in time to offer", async () => {
    vi.setSystemTime(on(7, 4));
    sys.settings.schedules = [sched({ id: "late" })];
    const dm = windowDm("connecting");
    noteSuspend(on(6, 55));
    catchUpOnResume(dm as never);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(dm.log).toHaveBeenCalledWith(
      "warn",
      "schedule",
      "the streamer didn't reconnect after the wake: the missed schedule at 07:00 wasn't offered",
    );
    expect(dm.setMissedSchedule).not.toHaveBeenCalled();
  });

  it("says in the log when Start now finds the window's streamer gone", async () => {
    vi.setSystemTime(on(7, 4));
    sys.settings.schedules = [sched({ id: "gone" })];
    const dm = windowDm("connected");
    noteSuspend(on(6, 55));
    catchUpOnResume(dm as never);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(dm.setMissedSchedule).toHaveBeenCalledWith({ scheduleId: "gone", dueAt: on(7, 0) });
    dm.connectionNow = { phase: "connecting" };
    runMissedSchedule(dm as never);
    await vi.advanceTimersByTimeAsync(0);
    expect(dm.setMissedSchedule).toHaveBeenLastCalledWith(null);
    expect(dm.log).toHaveBeenCalledWith(
      "warn",
      "schedule",
      "the streamer isn't connected: the schedule at 07:00 didn't run",
    );
    expect(dm.command).not.toHaveBeenCalled();
  });
});
