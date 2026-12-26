import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The main window over a stand-in for Electron's: its page loads when the test says.
class FakeWindow {
  static all: FakeWindow[] = [];
  /** Everything sent to the page. */
  sent: Array<Record<string, unknown>> = [];
  shown = false;
  gone = false;
  private readonly heard: Array<{ event: string; run: () => void; once: boolean }> = [];
  readonly webContents = {
    setZoomMode: () => {},
    on: (event: string, run: () => void) => void this.heard.push({ event, run, once: false }),
    once: (event: string, run: () => void) => void this.heard.push({ event, run, once: true }),
    send: (_channel: string, msg: Record<string, unknown>) => void this.sent.push(msg),
  };
  constructor() {
    FakeWindow.all.push(this);
  }
  on(): void {}
  isDestroyed(): boolean {
    return this.gone;
  }
  isMinimized(): boolean {
    return false;
  }
  showInactive(): void {
    this.shown = true;
  }
  show(): void {
    this.shown = true;
  }
  focus(): void {}
  loadFile(): Promise<void> {
    return Promise.resolve();
  }
  /** The page has loaded. */
  loaded(): void {
    for (const h of [...this.heard])
      if (h.event === "did-finish-load") {
        if (h.once) this.heard.splice(this.heard.indexOf(h), 1);
        h.run();
      }
  }
}
vi.mock("electron", () => ({
  app: { isPackaged: true },
  BrowserWindow: FakeWindow,
  screen: {
    getAllDisplays: () => [],
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
  },
}));
vi.mock("../data/persist", () => ({
  getSettings: () => ({ mainBounds: null, mainZoom: 1 }),
  updateSettings: () => {},
}));
vi.mock("./menu", () => ({ installAppMenu: () => {} }));
vi.mock("./tray", () => ({ noteClosedToTray: () => {} }));
vi.mock("./updater", () => ({ currentUpdateState: () => ({ phase: "idle" }) }));
vi.mock("./runtime", () => ({ deviceManager: { log: () => {}, healthCheck: () => {} } }));
vi.mock("./crashReload", () => ({ reloadOnCrash: () => {} }));
vi.mock("./analysisRuns", () => ({ windowAnalysisGone: () => {} }));
vi.mock("./bootFailure", () => ({ windowStuck: () => {} }));
const { createWindow, sendMenuCommand } = await import("./windows");

const screenOf = (screen: string) => ({ id: "screen", screen }) as never;
const commands = (w: FakeWindow) =>
  w.sent.filter((m) => m.kind === "menu").map((m) => m.command as { screen: string });

beforeEach(() => {
  vi.useFakeTimers();
  FakeWindow.all = [];
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("a menu click or a link for the main window", () => {
  it("waits for a window still loading, as at a start by a link, then is sent with its mark", () => {
    createWindow();
    const [w] = FakeWindow.all;
    sendMenuCommand(screenOf("queue"));
    sendMenuCommand(screenOf("presets"));
    expect(w.sent).toEqual([]);
    w.loaded();
    vi.advanceTimersByTime(1_000);
    // each one twice under its own mark, which the page applies once
    expect(commands(w).map((c) => c.screen)).toEqual(["queue", "presets", "queue", "presets"]);
    const marks = w.sent.map((m) => m.delivery as number);
    expect(marks).toEqual([marks[0], marks[0] + 1, marks[0], marks[0] + 1]);
    expect(FakeWindow.all).toHaveLength(1);
  });

  it("goes at once to a window that is up", () => {
    createWindow();
    const [w] = FakeWindow.all;
    w.loaded();
    sendMenuCommand(screenOf("queue"));
    expect(commands(w)).toHaveLength(1);
    expect(w.shown).toBe(true);
  });

  it("opens a window again when it was closed, and waits for that one", () => {
    createWindow();
    FakeWindow.all[0].loaded();
    FakeWindow.all[0].gone = true;
    sendMenuCommand(screenOf("queue"));
    expect(FakeWindow.all).toHaveLength(2);
    sendMenuCommand(screenOf("presets"));
    expect(FakeWindow.all).toHaveLength(2);
    expect(FakeWindow.all[1].sent).toEqual([]);
    FakeWindow.all[1].loaded();
    expect(commands(FakeWindow.all[1]).map((c) => c.screen)).toEqual(["queue", "presets"]);
  });
});
