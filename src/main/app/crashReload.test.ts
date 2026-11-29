import { describe, expect, it } from "vitest";

// electron is the one stub every test file runs with (vitest.setup.ts): CI has no Electron binary
import { CRASH_MAX_RELOADS, CRASH_WINDOW_MS, hangLog, reloads, takeReload } from "./crashReload";

describe("takeReload: a dead renderer reloads, but never in a loop", () => {
  it("allows three reloads in a minute and refuses the fourth", () => {
    const times: number[] = [];
    const t0 = 1_000_000;
    for (let i = 0; i < CRASH_MAX_RELOADS; i++) expect(takeReload(times, t0 + i * 1000)).toBe(true);
    expect(takeReload(times, t0 + 5000)).toBe(false);
    expect(times).toHaveLength(CRASH_MAX_RELOADS);
  });

  it("allows another once the oldest reload is more than a minute old", () => {
    const times = [0, 10_000, 20_000];
    expect(takeReload(times, CRASH_WINDOW_MS + 1)).toBe(true);
    expect(times).toEqual([10_000, 20_000, CRASH_WINDOW_MS + 1]);
  });
});

describe("reloads: only a renderer that failed on its own comes back", () => {
  it("reloads a crash, an out-of-memory and an abnormal exit", () => {
    for (const r of ["crashed", "oom", "abnormal-exit", "launch-failed"])
      expect(reloads(r, false)).toBe(true);
  });

  it("leaves an outside kill and a clean exit alone, and anything while the app quits", () => {
    expect(reloads("killed", false)).toBe(false);
    expect(reloads("clean-exit", false)).toBe(false);
    expect(reloads("crashed", true)).toBe(false);
  });
});

describe("hangLog: a window that stops responding is noted", () => {
  it("logs the hang as it starts and as it ends, with how long it lasted", () => {
    const lines: string[] = [];
    let t = 1_000_000;
    const hang = hangLog(
      "main",
      (x) => lines.push(x),
      () => t,
    );
    hang.unresponsive();
    t += 7_400;
    hang.responsive();
    expect(lines).toEqual([
      "The main window stopped responding",
      "The main window is responding again, after 7 s",
    ]);
  });

  it("says a hang once however often it is reported, and nothing for an answer with no hang", () => {
    const lines: string[] = [];
    let t = 0;
    const hang = hangLog(
      "mini player",
      (x) => lines.push(x),
      () => t,
    );
    hang.responsive();
    hang.unresponsive();
    hang.unresponsive();
    t += 200;
    hang.responsive();
    hang.responsive();
    expect(lines).toEqual([
      "The mini player window stopped responding",
      "The mini player window is responding again, after 1 s",
    ]);
  });
});
