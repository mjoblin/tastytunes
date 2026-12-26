import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VolumeFader } from "./volumeFader";

// A fade over a stand-in streamer that reports every level a moment after it is set, as a real one
// does, whoever set it.

const REPORT_MS = 120;

function rig(level: number, opts: { asleep?: boolean; reportMs?: number } = {}) {
  const streamer = { level };
  const said = { level };
  const wrote: number[] = [];
  const log: string[] = [];
  /** A level set on the streamer, by the fade or by a person, reported a moment later. */
  const set = (to: number): void => {
    streamer.level = to;
    setTimeout(() => {
      said.level = to;
      fader.heard(to);
    }, opts.reportMs ?? REPORT_MS);
  };
  const fader = new VolumeFader({
    level: () => said.level,
    asleep: () => opts.asleep ?? false,
    write: (percent) => {
      wrote.push(percent);
      set(percent);
      return Promise.resolve();
    },
    connected: () => true,
    log: (text) => log.push(text),
  });
  return { fader, streamer, wrote, log, set };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("a level set at the streamer while a fade runs", () => {
  it("ends a wake schedule's fade-in where the person put it", async () => {
    const r = rig(1);
    const over = r.fader.fadeInTo(40);
    vi.advanceTimersByTime(30_500);
    expect(r.streamer.level).toBeGreaterThan(15);
    // back down to a level the fade itself passed through on its way up
    r.set(8);
    vi.advanceTimersByTime(REPORT_MS);
    const steps = r.wrote.length;
    vi.advanceTimersByTime(60_000);
    expect(r.streamer.level).toBe(8);
    expect(r.wrote).toHaveLength(steps);
    expect(r.log.at(-1)).toContain("8%");
    await over;
  });

  it("ends a sleep timer's fade-out, with nothing left to put back", () => {
    const r = rig(40);
    r.fader.armFadeOut(61_000);
    vi.advanceTimersByTime(20_500);
    expect(r.streamer.level).toBeLessThan(40);
    r.set(33);
    vi.advanceTimersByTime(60_000);
    expect(r.streamer.level).toBe(33);
    expect(r.fader.stopTakingRestore()).toBeNull();
  });

  it("counts in the last moment too, the fade done and its action still to come", () => {
    const r = rig(40);
    r.fader.armFadeOut(61_000);
    vi.advanceTimersByTime(60_500);
    expect(r.streamer.level).toBe(1);
    r.set(20);
    vi.advanceTimersByTime(REPORT_MS);
    expect(r.fader.stopTakingRestore()).toBeNull();
  });
});

describe("the streamer's reports of the fade's own levels", () => {
  it("never end it, prompt or seconds late", () => {
    for (const reportMs of [20, REPORT_MS, 3400]) {
      const r = rig(1, { reportMs });
      void r.fader.fadeInTo(40);
      vi.advanceTimersByTime(60_000);
      expect(r.streamer.level).toBe(40);
      expect(r.log).toHaveLength(1);
      vi.advanceTimersByTime(10_000);
    }
  });

  it("never end it when some are skipped, or when another part of the zone changes", () => {
    const r = rig(40);
    r.fader.armFadeOut(61_000);
    vi.advanceTimersByTime(10_500);
    r.fader.heard(null);
    r.fader.heard(r.wrote.at(-1) ?? null);
    r.fader.heard(r.wrote.at(-1) ?? null);
    vi.advanceTimersByTime(50_000);
    expect(r.streamer.level).toBe(1);
    expect(r.fader.stopTakingRestore()).toBe(40);
  });

  it("never end a fade-in whose near-silent start is reported only once it runs", () => {
    const r = rig(35);
    void r.fader.fadeInTo(25);
    vi.advanceTimersByTime(500);
    r.fader.heard(1);
    vi.advanceTimersByTime(60_000);
    expect(r.streamer.level).toBe(25);
  });
});

describe("a fade-out still waiting to begin", () => {
  it("is not called off by a level set meanwhile, and starts from it", () => {
    const r = rig(40);
    r.fader.armFadeOut(30 * 60_000);
    expect(r.fader.interruptible).toBe(false);
    r.set(30);
    vi.advanceTimersByTime(30 * 60_000 - 500);
    expect(r.streamer.level).toBe(1);
    expect(r.fader.stopTakingRestore()).toBe(30);
  });

  it("writes nothing to a streamer in standby by then", () => {
    const r = rig(40, { asleep: true });
    r.fader.armFadeOut(30 * 60_000);
    vi.advanceTimersByTime(30 * 60_000);
    expect(r.wrote).toEqual([]);
    expect(r.fader.stopTakingRestore()).toBeNull();
  });
});

describe("a connection that closes while a fade runs", () => {
  it("leaves the streamer at the level a fade-out was to put back", () => {
    const r = rig(40);
    r.fader.armFadeOut(61_000);
    vi.advanceTimersByTime(50_500);
    expect(r.streamer.level).toBeLessThan(10);
    r.fader.finish();
    // set as it is asked, with nothing to wait for, and no step after it
    expect(r.streamer.level).toBe(40);
    vi.advanceTimersByTime(60_000);
    expect(r.wrote.at(-1)).toBe(40);
  });

  it("leaves it at the level a fade-in was going up to", async () => {
    const r = rig(1);
    const over = r.fader.fadeInTo(40);
    vi.advanceTimersByTime(10_500);
    expect(r.streamer.level).toBeLessThan(10);
    r.fader.finish();
    expect(r.streamer.level).toBe(40);
    vi.advanceTimersByTime(60_000);
    expect(r.wrote.at(-1)).toBe(40);
    await over;
  });

  it("sets nothing with no fade running: one waiting to begin, one done, one a person ended", async () => {
    const waiting = rig(40);
    waiting.fader.armFadeOut(600_000);
    waiting.fader.finish();
    vi.advanceTimersByTime(600_000);
    expect(waiting.wrote).toEqual([]);

    const done = rig(1);
    void done.fader.fadeInTo(40);
    vi.advanceTimersByTime(61_000);
    const steps = done.wrote.length;
    done.set(25);
    vi.advanceTimersByTime(REPORT_MS);
    done.fader.finish();
    expect(done.wrote).toHaveLength(steps);

    const ended = rig(1);
    const over = ended.fader.fadeInTo(40);
    vi.advanceTimersByTime(30_500);
    ended.set(8);
    vi.advanceTimersByTime(REPORT_MS);
    ended.fader.finish();
    expect(ended.streamer.level).toBe(8);
    await over;
  });
});
