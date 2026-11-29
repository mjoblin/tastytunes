import { app, type BrowserWindow } from "electron";

/**
 * A RENDERER THAT DIES COMES BACK (0.12.0-rc.2). A window
 * whose renderer process is gone (a crash, the OS ending it under memory pressure, a GPU fault
 * taking it down) reloads rather than standing blank, and the log says which window and why.
 * Three reloads in a minute and it stops trying, so a page that dies as it loads cannot spin.
 * Each window registers once, where it is created (app/windows, app/tray), and a hang is logged
 * there too (hangLog).
 *
 * ONLY A RENDERER THAT FAILED ON ITS OWN (the rc.2 gate, S3): a renderer KILLED from outside (a
 * user's kill, the OS ending the app, a process group taken down; Electron's "killed") is someone's
 * intent, and reloading it kept the app alive past its own quit (the suite's dev server, stopped,
 * left its window open and blank). Nor while the app is quitting.
 */
export const RELOAD_REASONS: ReadonlySet<string> = new Set([
  "crashed",
  "oom",
  "abnormal-exit",
  "launch-failed",
  "integrity-failure",
  "memory-eviction",
]);

/** Whether a renderer gone for `reason` is reloaded (the budget aside). */
export function reloads(reason: string, quitting: boolean): boolean {
  return !quitting && RELOAD_REASONS.has(reason);
}

let quitting = false;
let quitWatched = false;
export const CRASH_WINDOW_MS = 60_000;
export const CRASH_MAX_RELOADS = 3;

/** Whether one more reload fits the budget; records it when it does. `times` holds the window's
 *  recent reloads and is pruned to the last minute. */
export function takeReload(times: number[], now: number): boolean {
  while (times.length > 0 && now - times[0] > CRASH_WINDOW_MS) times.shift();
  if (times.length >= CRASH_MAX_RELOADS) return false;
  times.push(now);
  return true;
}

let gone = 0;
/** How many times a window's page has stopped unasked this session (a crash, the memory gone): a
 *  whole-file decode handed out before one is not handed out again (main/ipc/audio). */
export const windowsGone = (): number => gone;

/**
 * A WINDOW THAT STOPS RESPONDING IS NOTED (0.17.0). Electron says when a window's page stops
 * answering and when it answers again. Neither is acted on (a hang may pass on its own), but both
 * go to the log, the second with how long it lasted, so a freeze on anyone's machine can be seen
 * afterward. `now` is the clock, a parameter for the tests.
 */
export function hangLog(
  name: string,
  log: (text: string) => void,
  now: () => number = Date.now,
): { unresponsive(): void; responsive(): void } {
  let since: number | null = null;
  return {
    unresponsive: () => {
      if (since != null) return;
      since = now();
      log(`The ${name} window stopped responding`);
    },
    responsive: () => {
      if (since == null) return;
      const secs = Math.max(1, Math.round((now() - since) / 1000));
      since = null;
      log(`The ${name} window is responding again, after ${secs} s`);
    },
  };
}

export function reloadOnCrash(
  win: BrowserWindow,
  name: string,
  log: (text: string) => void,
  /** The window was left closed, out of reloads (the main window's stuck dialog). */
  leftClosed: () => void = () => {},
): void {
  const times: number[] = [];
  // the app's quit, watched once for every window
  if (!quitWatched) {
    quitWatched = true;
    app.on("before-quit", () => {
      quitting = true;
    });
  }
  // and a hang, logged as it starts and as it ends (hangLog)
  const hang = hangLog(name, log);
  win.on("unresponsive", hang.unresponsive);
  win.on("responsive", hang.responsive);
  win.webContents.on("render-process-gone", (_e, details) => {
    if (details.reason !== "clean-exit") gone++;
    if (win.isDestroyed() || !reloads(details.reason, quitting)) {
      if (details.reason !== "clean-exit") log(`The ${name} window stopped (${details.reason})`);
      return;
    }
    if (!takeReload(times, Date.now())) {
      log(
        `The ${name} window stopped (${details.reason}) and was left closed: ${CRASH_MAX_RELOADS} reloads in a minute`,
      );
      leftClosed();
      return;
    }
    log(`The ${name} window stopped (${details.reason}) and was reloaded`);
    win.webContents.reload();
  });
}
