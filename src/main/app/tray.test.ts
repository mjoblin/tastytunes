/**
 * The last window closing with a tray icon there: on Linux the app stays only where the desktop has
 * a tray to show the icon in, a tray that came up after the app included, and stays when the
 * desktop can't be asked; the one notice that it is still running waits for that answer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrayDeps } from "./tray";
import type { TrayHost } from "./trayHost";

const sys = vi.hoisted(() => ({
  host: null as string | null | undefined,
  icons: 0,
  live: 0,
  notices: [] as string[],
  settings: { trayCloseNoticeShown: false },
  windows: [] as Array<{ isDestroyed(): boolean; isVisible(): boolean }>,
}));
vi.mock("electron", () => ({
  app: { on: () => {}, isPackaged: false },
  BrowserWindow: { getAllWindows: () => sys.windows },
  Menu: { buildFromTemplate: () => ({}) },
  Notification: class {
    static isSupported = () => true;
    constructor(private readonly said: { title: string }) {}
    show(): void {
      sys.notices.push(this.said.title);
    }
  },
  Tray: class {
    constructor() {
      sys.icons++;
      sys.live++;
    }
    setToolTip(): void {}
    setContextMenu(): void {}
    on(): void {}
    destroy(): void {
      sys.live--;
    }
  },
  nativeImage: { createFromPath: () => ({}), createFromBuffer: () => ({ addRepresentation() {} }) },
  screen: {},
}));
vi.mock("../data/persist", () => ({
  getSettings: () => sys.settings,
  updateSettings: (patch: object) => Object.assign(sys.settings, patch),
}));
vi.mock("./updater", () => ({ currentUpdateState: () => ({ version: null }) }));
vi.mock("./runtime", () => ({ deviceManager: {} }));
vi.mock("./crashReload", () => ({ reloadOnCrash: () => {} }));
vi.mock("./trayHost", () => ({ trayHost: () => Promise.resolve(sys.host) }));

const realPlatform = process.platform;
const deps = {
  command: () => {},
  snapshot: () => ({ connection: { phase: "idle" }, presets: null, devices: [] }),
  showMain: () => {},
  sendToMain: () => {},
} as unknown as TrayDeps;

/** The module as it starts on `platform`, with its icon made while the desktop's tray was `host`. */
async function started(platform: NodeJS.Platform, host: TrayHost) {
  Object.defineProperty(process, "platform", { value: platform });
  vi.resetModules();
  sys.host = host;
  const tray = await import("./tray");
  tray.syncTray(true, deps);
  await vi.advanceTimersByTimeAsync(0);
  return tray;
}
/** The answer once the wait for a tray to come is over. */
async function settled<T>(answer: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(10_000);
  return answer;
}

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(sys, { icons: 0, live: 0, notices: [], windows: [] });
  sys.settings = { trayCloseNoticeShown: false };
});
afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(process, "platform", { value: realPlatform });
});

describe("the last window closing on Linux with the tray icon on", () => {
  it("leaves nothing to reach the app by on a desktop without a tray, and says nothing", async () => {
    const tray = await started("linux", null);
    tray.noteClosedToTray();
    expect(await settled(tray.trayIconReachable())).toBe(false);
    expect(sys.notices).toEqual([]);
    expect(sys.settings.trayCloseNoticeShown).toBe(false);
  });

  it("leaves the app in the desktop's tray, and says so once", async () => {
    const tray = await started("linux", ":1.5");
    tray.noteClosedToTray();
    expect(await settled(tray.trayIconReachable())).toBe(true);
    tray.noteClosedToTray();
    await settled(tray.trayIconReachable());
    expect(sys.notices).toEqual(["TastyTunes is still running"]);
    expect(sys.icons).toBe(1);
  });

  it("counts a tray that came up after the app, its icon made again for it", async () => {
    const tray = await started("linux", null);
    sys.host = ":1.70";
    expect(await settled(tray.trayIconReachable())).toBe(true);
    expect([sys.icons, sys.live]).toEqual([2, 1]);
    // that icon is this tray's: the next close leaves it alone
    await settled(tray.trayIconReachable());
    expect(sys.icons).toBe(2);
  });

  it("waits for a tray that is starting again", async () => {
    const tray = await started("linux", ":1.5");
    sys.host = null;
    const answer = tray.trayIconReachable();
    await vi.advanceTimersByTimeAsync(3_000);
    sys.host = ":1.80";
    expect(await settled(answer)).toBe(true);
    expect([sys.icons, sys.live]).toEqual([2, 1]);
  });

  it("stays when the desktop can't be asked", async () => {
    const tray = await started("linux", undefined);
    tray.noteClosedToTray();
    expect(await settled(tray.trayIconReachable())).toBe(true);
    expect(sys.notices).toHaveLength(1);
    expect(sys.icons).toBe(1);
  });

  it("says nothing when a window has opened again before the desktop answered", async () => {
    const tray = await started("linux", ":1.5");
    tray.noteClosedToTray();
    sys.windows = [{ isDestroyed: () => false, isVisible: () => true }];
    await settled(tray.trayIconReachable());
    expect(sys.notices).toEqual([]);
  });
});

describe("on Windows", () => {
  it("has the icon's own word for it, with no desktop asked", async () => {
    const tray = await started("win32", null);
    expect(await tray.trayIconReachable()).toBe(true);
    tray.noteClosedToTray();
    expect(sys.notices).toHaveLength(1);
  });
});
