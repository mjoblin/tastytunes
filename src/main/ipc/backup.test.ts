import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSettings, ArtistChoice } from "@shared/model";
import { setChoice } from "../data/artistChoices";
import { getSettings, updateSettings } from "../data/persist";
import { addFavorite, getFavorites } from "../data/favorites";
import { ask } from "./__fixtures__/handlers";

// A BACKUP SAVED, OPENED AND RESTORED as Settings does it: the dialogs stood in for, the files real.
const did: string[] = [];
const moved: Array<Partial<AppSettings>> = [];
let picked: string | null = null;
/** Closed without choosing, though a name was in the box. */
let closing = false;
const dialogs: Array<{ kind: string; defaultPath?: string }> = [];
vi.mock("electron", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = mkdtempSync(join(tmpdir(), "tt-vitest-"));
  const show = (kind: string, last: { defaultPath?: string } | undefined) => {
    dialogs.push({ kind, defaultPath: last?.defaultPath });
    return Promise.resolve({
      canceled: picked === null || closing,
      filePath: picked ?? undefined,
      filePaths: picked === null ? [] : [picked],
    });
  };
  return {
    app: { getPath: (what: string) => (what === "documents" ? join(root, "Documents") : root) },
    BrowserWindow: { getFocusedWindow: () => null },
    dialog: {
      showSaveDialog: (...a: Array<{ defaultPath?: string }>) => show("save", a.at(-1)),
      showOpenDialog: (...a: Array<{ defaultPath?: string }>) => show("open", a.at(-1)),
    },
  };
});
vi.mock("../app/guard", async () => (await import("./__fixtures__/handlers")).guard);
vi.mock("../app/broadcast", () => ({
  broadcastArtistPicture: (name: string) => did.push(`picture of ${name}`),
  broadcastListening: () => did.push("listening"),
  broadcastPlayStats: () => did.push("play counts"),
}));
vi.mock("../app/runtime", () => ({
  deviceManager: { collections: { restored: () => did.push("collections") } },
}));
vi.mock("../app/windows", () => ({ getMainWindow: () => null }));
vi.mock("../media/mediaIndex", () => ({ arrivalsChanged: () => did.push("arrivals") }));
vi.mock("./settings", () => ({
  settingsChanged: (patch: Partial<AppSettings>) => moved.push(patch),
}));
const { registerBackupIpc } = await import("./backup");
registerBackupIpc();

const root = app.getPath("userData");
const folder = join(root, "Backups");
const file = join(folder, "mine.json");
const station = (name: string) =>
  ({
    kind: "station",
    name,
    url: `http://radio.test/${name}`,
    addedAt: 1,
  }) as unknown as Parameters<typeof addFavorite>[0];
const picture = (url: string): ArtistChoice => ({ kind: "image", url });

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  did.length = moved.length = dialogs.length = 0;
  picked = file;
  closing = false;
});

describe("a backup saved", () => {
  it("is a whole file, by the name chosen, and the next dialog opens in its folder", async () => {
    expect(await ask("backupSave")).toBe("mine.json");
    expect(JSON.parse(readFileSync(file, "utf-8"))).toMatchObject({
      format: "tastytunes.backup/1",
    });
    await ask("backupOpen");
    expect(dialogs[1]).toEqual({ kind: "open", defaultPath: folder });
  });

  it("is offered under the day it is made", async () => {
    vi.useFakeTimers({ now: new Date(2026, 2, 5, 9), toFake: ["Date"] });
    await ask("backupSave");
    vi.useRealTimers();
    expect(dialogs[0].defaultPath).toMatch(/TastyTunes Backup 2026-03-05\.json$/);
  });

  it("writes nothing when the dialog is closed", async () => {
    closing = true;
    expect(await ask("backupSave")).toBeNull();
    picked = null;
    expect(await ask("backupSave")).toBeNull();
    expect(existsSync(file)).toBe(false);
  });
});

describe("a backup opened", () => {
  it("says what it holds, or why it can't be restored", async () => {
    await ask("backupSave");
    expect(await ask("backupOpen")).toMatchObject({ playlists: 0 });
    writeFileSync(file, "{}");
    expect(await ask("backupOpen")).toEqual({ cant: "not-a-backup" });
    writeFileSync(file, JSON.stringify({ format: "tastytunes.backup/2" }));
    expect(await ask("backupOpen")).toEqual({ cant: "later" });
    picked = join(folder, "gone.json");
    expect(await ask("backupOpen")).toEqual({ cant: "unreadable" });
  });

  it("closed without a choice, or not a backup, leaves none to restore", async () => {
    await ask("backupSave");
    await ask("backupOpen");
    picked = null;
    expect(await ask("backupOpen")).toBeNull();
    await expect(ask("backupRestore")).rejects.toThrow("no backup is open");
    picked = file;
    await ask("backupOpen");
    writeFileSync(file, "{}");
    await ask("backupOpen");
    await expect(ask("backupRestore")).rejects.toThrow("no backup is open");
  });
});

describe("a backup restored", () => {
  it("brings things back and tells every window what changed, and only that", async () => {
    updateSettings({ theme: "light" });
    addFavorite(station("Lounge"));
    setChoice("Band", picture("https://upload.wikimedia.org/a.jpg"));
    setChoice("Other", picture("https://upload.wikimedia.org/b.jpg"));
    await ask("backupSave");
    updateSettings({ theme: "dark" });
    setChoice("Band", null);
    did.length = 0;
    await ask("backupOpen");
    await ask("backupRestore");
    expect(getSettings().theme).toBe("light");
    expect(getFavorites()).toHaveLength(1);
    expect(moved).toEqual([{ theme: "light" }]);
    await vi.waitFor(() => expect(did).toContain("play counts"));
    expect(did.filter((d) => d.startsWith("picture"))).toEqual(["picture of band"]);
    expect(did).toEqual(expect.arrayContaining(["collections", "arrivals", "listening"]));
  });

  it("is done once: a second needs it opened again", async () => {
    await ask("backupSave");
    await ask("backupOpen");
    await ask("backupRestore");
    await expect(ask("backupRestore")).rejects.toThrow("no backup is open");
  });

  it("stopped partway, still tells the windows what did come back, then says it failed", async () => {
    updateSettings({ theme: "light" });
    await ask("backupSave");
    updateSettings({ theme: "dark" });
    const b = JSON.parse(readFileSync(file, "utf-8")) as { files: Record<string, unknown> };
    // a file whose rows can't be read as rows: that part alone fails
    const favorites = await import("../data/favorites");
    vi.spyOn(favorites.savedFavorites, "reread").mockImplementation(() => {
      throw new Error("held");
    });
    writeFileSync(file, JSON.stringify(b));
    await ask("backupOpen");
    did.length = moved.length = 0;
    await expect(ask("backupRestore")).rejects.toThrow("not restored: favorites.json");
    expect(moved).toEqual([{ theme: "light" }]);
    expect(did).toContain("collections");
  });
});
