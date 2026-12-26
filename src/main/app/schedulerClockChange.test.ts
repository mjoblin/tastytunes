import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Schedule } from "@shared/model";

// The schedules on the nights the clocks change, in New York: forward at 02:00 on 14 March 2027
// (02:30 never comes), back at 02:00 on 7 November (01:30 comes twice).
vi.stubEnv("TZ", "America/New_York");
afterAll(() => void vi.unstubAllEnvs());

const sys = vi.hoisted(() => ({
  settings: { schedules: [] as unknown[], knownDevices: [], lastHost: null },
}));
vi.mock("electron", () => ({ Notification: { isSupported: () => false } }));
vi.mock("../data/persist", () => ({ getSettings: () => sys.settings }));
vi.mock("../device/remoteStreamer", () => ({ remoteStreamers: {} }));
const { catchUpOnResume, noteSuspend, startScheduler } = await import("./scheduler");

const HOUR = 3_600_000;
const forward = (h: number, m: number): number => new Date(2027, 2, 14, h, m).getTime();

/** The window's device manager, noting when each command was sent, by the clock on the wall. */
function windowDm() {
  const sent: string[] = [];
  return {
    sent,
    connectionNow: { phase: "connected" },
    answers: () => Promise.resolve(true),
    snapshot: () => ({ systemInfo: { udn: "window" }, devices: [] }),
    streamerNow: { playState: null, presets: null },
    log: vi.fn(),
    setMissedSchedule: vi.fn(),
    command: (c: { type: string; power?: string }) => {
      const now = new Date();
      sent.push(`${c.power} at ${now.getHours()}:${String(now.getMinutes()).padStart(2, "0")}`);
      return Promise.resolve();
    },
    preAmpVolume: () => null,
    fadeInTo: async () => {},
  };
}
const sched = (id: string, time: string, action: "on" | "standby"): Schedule => ({
  id,
  enabled: true,
  time,
  days: [0],
  action,
  presetId: null,
  volumePercent: null,
});

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("the night the clocks go forward", () => {
  it("runs a schedule in the skipped hour once, as long after midnight as on any night", async () => {
    // the clock itself skips the hour here, or these say nothing
    expect(new Date(forward(2, 30)).getHours()).toBe(3);
    vi.setSystemTime(forward(1, 0));
    sys.settings.schedules = [sched("skipped", "02:30", "standby"), sched("after", "03:00", "on")];
    const dm = windowDm();
    startScheduler(dm as never);
    await vi.advanceTimersByTimeAsync(20 * HOUR);
    expect(dm.sent).toEqual(["ON at 3:00", "NETWORK at 3:30"]);
    expect(dm.log).not.toHaveBeenCalled();
  });

  it("offers it once, and never runs it too, when the computer slept through the change", async () => {
    vi.setSystemTime(forward(3, 34));
    sys.settings.schedules = [sched("slept", "02:30", "on")];
    const dm = windowDm();
    noteSuspend(forward(1, 0));
    startScheduler(dm as never);
    catchUpOnResume(dm as never);
    await vi.advanceTimersByTimeAsync(20 * HOUR);
    expect(dm.setMissedSchedule).toHaveBeenCalledTimes(1);
    expect(dm.setMissedSchedule).toHaveBeenCalledWith({
      scheduleId: "slept",
      dueAt: forward(3, 30),
    });
    expect(dm.sent).toEqual([]);
  });

  it("runs it once when the computer wakes inside the minute it comes in", async () => {
    vi.setSystemTime(forward(3, 30) + 5_000);
    sys.settings.schedules = [sched("woken", "02:30", "on")];
    const dm = windowDm();
    noteSuspend(forward(1, 0));
    startScheduler(dm as never);
    catchUpOnResume(dm as never);
    await vi.advanceTimersByTimeAsync(20 * HOUR);
    expect(dm.sent).toEqual(["ON at 3:30"]);
    expect(dm.setMissedSchedule).not.toHaveBeenCalled();
  });
});

describe("the night the clocks go back", () => {
  it("runs a schedule in the repeated hour once", async () => {
    vi.setSystemTime(new Date(2027, 10, 7, 0, 30).getTime());
    sys.settings.schedules = [sched("twice", "01:30", "standby")];
    const dm = windowDm();
    startScheduler(dm as never);
    await vi.advanceTimersByTimeAsync(20 * HOUR);
    expect(dm.sent).toEqual(["NETWORK at 1:30"]);
  });
});
