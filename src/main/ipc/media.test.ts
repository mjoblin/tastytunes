import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type AppSettings } from "@shared/model";
import { ask } from "./__fixtures__/handlers";

// The media handlers: what each passes on of what a window sends it.
let settings: AppSettings;
let phase = "connected";
const did: unknown[][] = [];
const did_ =
  (what: string, answer?: unknown) =>
  (...args: unknown[]) => {
    did.push([what, ...args]);
    return Promise.resolve(answer);
  };
vi.mock("../app/guard", async () => (await import("./__fixtures__/handlers")).guard);
vi.mock("../app/runtime", () => ({
  deviceManager: {
    ensureAwake: did_("awake"),
    queueAdd: did_("queue"),
    savePreset: async (slot: number, write: () => Promise<void>) => {
      did.push(["slot", slot]);
      await write();
    },
    collections: { favoriteUpdate: did_("healed") },
    get connectionNow() {
      return { phase, host: "h" };
    },
  },
  streamerHost: () => "h",
  streamerPlayer: () => ({ host: "h" }),
}));
vi.mock("../app/broadcast", () => ({ broadcastSettings: () => did.push(["windows"]) }));
vi.mock("../data/persist", () => ({
  getSettings: () => settings,
  updateSettings: (patch: Partial<AppSettings>) => (settings = { ...settings, ...patch }),
}));
vi.mock("../media/albumPlay", () => ({ playAlbum: did_("album") }));
vi.mock("../media/currentIds", () => ({
  withCurrentIds: (_h: unknown, _u: string, id: string, act: (id: string) => unknown) => {
    did.push(["checked", id]);
    return act(`${id}-now`);
  },
}));
vi.mock("../media/favoriteAct", () => ({ actOnFavorite: did_("favorite") }));
vi.mock("../media/mediaIndex", () => ({
  rebuild: did_("rebuilt"),
  removeIndex: did_("removed"),
  refreshRecentList: did_("list read"),
}));
vi.mock("../media/mediaInfo", () => ({ lookupMediaInfo: did_("info") }));
vi.mock("../media/recentList", () => ({ listRecentCandidates: did_("candidates", ["folder"]) }));
vi.mock("../media/serverListing", () => ({}));
vi.mock("../media/upnpBrowser", () => ({
  refreshServers: () => Promise.resolve([{ udn: "other" }, { udn: "s" }]),
  presetSave: did_("preset"),
}));

const { registerMediaIpc } = await import("./media");
registerMediaIpc();
beforeEach(() => {
  settings = structuredClone(DEFAULT_SETTINGS);
  phase = "connected";
  did.length = 0;
});

describe("adding to the queue", () => {
  it("wakes the streamer, checks the id is still the item's, then adds it by that", async () => {
    await ask("mediaQueueAdd", ["s", "o", "APPEND"]);
    expect(did.map((d) => d[0])).toEqual(["awake", "checked", "queue"]);
    expect(did[2]).toEqual(["queue", "s", "o-now", "APPEND", undefined, { confirmLarge: false }]);
  });

  it("a large add is confirmed by true alone, in every way of adding", async () => {
    for (const [sent, large] of [
      [true, true],
      [undefined, false],
      ["yes", false],
    ]) {
      did.length = 0;
      await ask("mediaQueueAdd", ["s", "o", "APPEND", sent]);
      await ask("mediaAlbumPlay", ["s", "o", undefined, sent]);
      await ask("favoriteAct", [{ kind: "album", title: "a", artist: "b" }, "play", sent]);
      const said = did.filter((d) => ["queue", "album", "favorite"].includes(d[0] as string));
      expect(said.map((d) => (d.at(-1) as { confirmLarge: boolean }).confirmLarge)).toEqual([
        large,
        large,
        large,
      ]);
    }
  });
});

describe("a preset saved from the Library", () => {
  it("is saved under the item's id as it is now, in the slot asked for", async () => {
    await ask("mediaPresetSave", ["s", "o", 12]);
    expect(did).toEqual([
      ["checked", "o"],
      ["slot", 12],
      ["preset", "h", "s", "o-now", 12],
    ]);
  });
});

describe("a library's own Recently added list", () => {
  const list = { id: "7", title: "New", titlePath: ["Music", "New"] };
  it("is chosen, turned off, and found by its name again, the others kept", async () => {
    settings.recentlyAddedLists = { other: "off" };
    await ask("setRecentlyAddedList", ["s", { ...list, more: 1 }]);
    expect(settings.recentlyAddedLists).toEqual({ other: "off", s: list });
    await ask("setRecentlyAddedList", ["s", "off"]);
    expect(settings.recentlyAddedLists).toEqual({ other: "off", s: "off" });
    await ask("setRecentlyAddedList", ["s", null]);
    expect(settings.recentlyAddedLists).toEqual({ other: "off" });
    expect(did.filter((d) => d[0] === "list read")).toHaveLength(3);
  });

  it("is left alone by anything of another shape", async () => {
    const before = settings;
    for (const wrong of ["on", 5, {}, { ...list, id: 7 }, { ...list, titlePath: ["a", 5] }])
      await ask("setRecentlyAddedList", ["s", wrong]);
    await ask("setRecentlyAddedList", ["", "off"]);
    await ask("setRecentlyAddedList", [5, "off"]);
    expect(settings).toBe(before);
    expect(did).toEqual([]);
  });
});

describe("a library named by its id", () => {
  it("is rebuilt, listed or removed when it is one the streamer lists", async () => {
    await ask("mediaIndexRebuild", ["s"]);
    await ask("mediaIndexRebuild", ["gone"]);
    expect(did).toEqual([["rebuilt", "h", { udn: "s" }]]);
    expect(await ask("recentListCandidates", ["s"])).toEqual(["folder"]);
    expect(await ask("recentListCandidates", ["gone"])).toEqual([]);
    expect(await ask("recentListCandidates", [5])).toEqual([]);
    did.length = 0;
    await ask("mediaIndexRemove", ["s"]);
    await ask("mediaIndexRemove", [""]);
    await ask("mediaIndexRemove", [null]);
    expect(did).toEqual([["removed", "s"]]);
  });
});

describe("an item's details", () => {
  it("are looked up as shown unless they are for an act, and without a streamer when there is none", async () => {
    await ask("mediaNodeInfo", [{}, "act"]);
    await ask("mediaNodeInfo", [{}, "anything"]);
    phase = "reconnecting";
    await ask("mediaNodeInfo", [{}, "show"]);
    expect(did.map((d) => [d[1], d[3]])).toEqual([
      ["h", "act"],
      ["h", "show"],
      [null, "show"],
    ]);
  });
});
