import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type AppSettings } from "@shared/model";
import { ask } from "./__fixtures__/handlers";

// WHAT A CHANGED SETTING SETS MOVING: each thing by its own setting and no other, since a window's
// patch, a restored backup and an agent all come this way.
let settings: AppSettings;
const did: string[] = [];
const does = (what: string) => () => void did.push(what);
vi.mock("../app/guard", async () => (await import("./__fixtures__/handlers")).guard);
vi.mock("../app/broadcast", () => ({ broadcastSettings: does("windows") }));
vi.mock("../app/mediaKeys", () => ({ syncMediaKeys: does("media keys") }));
vi.mock("../app/nowPlaying", () => ({
  nowPlayingAsked: does("keys wanted now"),
  nowPlayingRefresh: does("now playing"),
}));
vi.mock("../app/display", () => ({ syncDisplay: does("second screen") }));
vi.mock("../app/runtime", () => ({
  deviceManager: { enforceVolumeLimit: does("volume limit") },
  mcpBridge: { sync: does("agents") },
}));
vi.mock("../app/tray", () => ({ syncTray: does("tray") }));
vi.mock("../app/updater", () => ({ checkUpdatesNow: does("update check") }));
vi.mock("../app/windows", () => ({ fitMiniPlayer: does("mini player"), trayDeps: {} }));
vi.mock("../data/persist", () => ({
  getSettings: () => settings,
  updateSettings: (patch: Partial<AppSettings>) => (settings = { ...settings, ...patch }),
}));
vi.mock("../lookups/albumMatchPass", () => ({ albumMatchPassResume: does("album pass") }));
vi.mock("../lookups/artistPrefetch", () => ({ artistPrefetchResume: does("artist pass") }));

const { registerSettingsIpc } = await import("./settings");
registerSettingsIpc();
const set = (patch: unknown): Promise<unknown> => ask("setSettings", [patch]);
/** Every change tells the windows, and the agents' server, which compares for itself. */
const ALWAYS = ["windows", "agents"];

beforeEach(() => {
  settings = structuredClone(DEFAULT_SETTINGS);
  did.length = 0;
});

describe("a setting changed", () => {
  const cases: Array<[Partial<AppSettings>, string[]]> = [
    [{ theme: "light" }, []],
    [{ mediaKeys: true }, ["media keys", "keys wanted now"]],
    [{ mediaKeys: false }, ["media keys"]],
    [{ mediaKeysExternal: true }, ["now playing", "keys wanted now"]],
    [{ mediaKeysExternal: false }, ["now playing"]],
    [{ lyricsLineMini: true }, ["mini player"]],
    [{ lyrics: false }, ["mini player"]],
    [{ tray: false }, ["tray"]],
    [{ displayServer: DEFAULT_SETTINGS.displayServer }, ["second screen"]],
    [{ volumeLimitPercent: 50 }, ["volume limit"]],
    [{ updateCheck: true }, ["update check"]],
    [{ updateCheck: false }, []],
  ];
  it.each(cases)("%j moves only what it should", async (patch, moved) => {
    await set(patch);
    expect([...did].sort()).toEqual([...ALWAYS, ...moved].sort());
  });

  it("Liner notes turned on goes on with the passes; already on, it doesn't", async () => {
    settings.artistInfo = false;
    await set({ artistInfo: true });
    expect(did).toEqual(expect.arrayContaining(["album pass", "artist pass"]));
    did.length = 0;
    await set({ artistInfo: true });
    expect([...did].sort()).toEqual([...ALWAYS].sort());
  });

  it("Liner notes turned off brings back its own hint alone, and only as it goes off", async () => {
    settings.artistInfo = true;
    settings.linerHintsHidden = ["notes-off", "fanart"];
    await set({ artistInfo: false });
    expect(settings.linerHintsHidden).toEqual(["fanart"]);
    settings.linerHintsHidden = ["notes-off"];
    await set({ artistInfo: false });
    expect(settings.linerHintsHidden).toEqual(["notes-off"]);
  });
});

describe("a window's patch", () => {
  it("never sets the folder agents may write to", async () => {
    const before = settings.agentExportFolder;
    await set({ agentExportFolder: "/somewhere/else", theme: "light" });
    expect(settings.agentExportFolder).toEqual(before);
    expect(settings.theme).toBe("light");
  });

  it("holding nothing changes nothing", async () => {
    await set(null);
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });
});
