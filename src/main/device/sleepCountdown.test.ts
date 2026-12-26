import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PushMessage, StreamerCommand } from "@shared/ipc";
import { sleepTrackKey, type SleepTimer } from "@shared/model";
import type { ZonePlayState } from "@shared/smoip";
import { SleepCountdown, TOO_LATE_MS } from "./sleepCountdown";
import { VolumeFader } from "./volumeFader";

// The sleep timer over a stand-in streamer, on a clock that can jump: a computer asleep runs no
// timers while its clock goes on, so a sleep here is the time set forward with none of them run.

const MIN = 60_000;
const T0 = new Date(2026, 5, 1, 23, 0).getTime();

function rig(level: number | null = null) {
  const sent: string[] = [];
  const said: Array<SleepTimer | null> = [];
  const log: string[] = [];
  const volume = { level };
  const fader = new VolumeFader({
    level: () => volume.level,
    asleep: () => false,
    write: (percent) => {
      volume.level = percent;
      sent.push(`volume ${percent}`);
      return Promise.resolve();
    },
    connected: () => true,
    log: () => {},
  });
  const sleeper = new SleepCountdown({
    fader,
    connected: () => true,
    command: (cmd: StreamerCommand) => {
      sent.push(cmd.type);
      return Promise.resolve();
    },
    push: (m: PushMessage) => {
      if (m.kind === "sleep") said.push(m.sleep);
    },
    log: (text) => log.push(text),
  });
  return { sleeper, sent, said, log, volume };
}

const inMinutes = (minutes: number): SleepTimer => ({
  action: "pause",
  minutes,
  firesAt: Date.now() + minutes * MIN,
  trackKey: null,
});
/** The computer asleep for `ms`, then awake. */
const slept = (sleeper: SleepCountdown, ms: number): void => {
  sleeper.suspended();
  vi.setSystemTime(Date.now() + ms);
  sleeper.checkSleepTimer();
};
const track = (id: number): ZonePlayState =>
  ({ state: "play", queue_id: id, metadata: { title: `Song ${id}` } }) as unknown as ZonePlayState;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
});
afterEach(() => void vi.useRealTimers());

describe("a sleep timer the computer slept through", () => {
  it("acts on time with the computer awake", () => {
    const r = rig();
    r.sleeper.setSleep(inMinutes(30));
    vi.advanceTimersByTime(30 * MIN);
    expect(r.sent).toEqual(["pause"]);
    expect(r.sleeper.current).toBeNull();
  });

  it("acts at a wake within a few minutes of its time", () => {
    const r = rig();
    r.sleeper.setSleep(inMinutes(30));
    slept(r.sleeper, 30 * MIN + TOO_LATE_MS);
    expect(r.sent).toEqual(["pause"]);
  });

  it("lets go when the wake is later than that, the streamer untouched and the timer gone", () => {
    const r = rig();
    r.sleeper.setSleep(inMinutes(30));
    slept(r.sleeper, 9 * 60 * MIN);
    vi.advanceTimersByTime(60 * MIN);
    expect(r.sent).toEqual([]);
    expect(r.sleeper.current).toBeNull();
    expect(r.said.at(-1)).toBeNull();
    expect(r.log.some((l) => l.includes("while the computer slept"))).toBe(true);
  });

  it("lets go too when its own stalled timer runs before the wake is heard", () => {
    const r = rig();
    r.sleeper.setSleep(inMinutes(30));
    r.sleeper.suspended();
    vi.setSystemTime(T0 + 9 * 60 * MIN);
    vi.advanceTimersByTime(30 * MIN);
    expect(r.sent).toEqual([]);
    expect(r.sleeper.current).toBeNull();
  });

  it("still acts at its own time after a sleep that ended before it", () => {
    const r = rig();
    r.sleeper.setSleep(inMinutes(60));
    slept(r.sleeper, 20 * MIN);
    vi.advanceTimersByTime(40 * MIN - 1);
    expect(r.sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(r.sent).toEqual(["pause"]);
  });

  it("fades out though the level wasn't known when it was armed, and not where there is none", () => {
    const r = rig();
    r.sleeper.setSleep(inMinutes(30));
    r.volume.level = 40; // the streamer, just connected, says it a moment later
    vi.advanceTimersByTime(30 * MIN - 2000);
    expect(r.volume.level).toBeLessThan(5);
    const none = rig();
    none.sleeper.setSleep(inMinutes(30));
    vi.advanceTimersByTime(31 * MIN);
    expect(none.sent).toEqual(["pause"]);
  });

  it("never raises the volume a fade had lowered when it lets go", () => {
    const r = rig(40);
    r.sleeper.setSleep(inMinutes(15));
    // into the fade, then the lid closed until morning
    vi.advanceTimersByTime(15 * MIN - 5000);
    const faded = r.volume.level;
    expect(faded).toBeLessThan(40);
    slept(r.sleeper, 9 * 60 * MIN);
    vi.advanceTimersByTime(MIN);
    expect(r.volume.level).toBe(faded);
    expect(r.sent).not.toContain("pause");
  });
});

describe("a timer for the end of the track", () => {
  const armed = (): ReturnType<typeof rig> => {
    const r = rig();
    r.sleeper.setSleep({
      action: "pause",
      minutes: null,
      firesAt: null,
      trackKey: sleepTrackKey(track(1)),
    });
    return r;
  };

  it("acts as the next track starts", () => {
    const r = armed();
    r.sleeper.boundaryCheck(track(1));
    expect(r.sent).toEqual([]);
    r.sleeper.boundaryCheck(track(2));
    expect(r.sent).toEqual(["pause"]);
  });

  it("acts as the track starts over on repeat, and never for another track", () => {
    const r = armed();
    r.sleeper.boundaryCheck(track(1));
    r.sleeper.startedOver(track(2));
    expect(r.sent).toEqual([]);
    r.sleeper.startedOver(track(1));
    expect(r.sent).toEqual(["pause"]);
    r.sleeper.startedOver(track(1));
    expect(r.sent).toEqual(["pause"]);
  });

  it("lets go when the track ended during a long sleep", () => {
    const r = armed();
    slept(r.sleeper, 9 * 60 * MIN);
    r.sleeper.boundaryCheck(track(2));
    expect(r.sent).toEqual([]);
    expect(r.sleeper.current).toBeNull();
  });

  it("acts after a long sleep on a track still playing at the wake", () => {
    const r = armed();
    slept(r.sleeper, 20 * MIN);
    r.sleeper.boundaryCheck(track(1));
    r.sleeper.boundaryCheck(track(2));
    expect(r.sent).toEqual(["pause"]);
  });

  it("acts after a moment's sleep, as with the computer awake", () => {
    const r = armed();
    slept(r.sleeper, MIN);
    r.sleeper.boundaryCheck(track(2));
    expect(r.sent).toEqual(["pause"]);
  });
});
