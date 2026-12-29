import { beforeEach, describe, expect, it, vi } from "vitest";
import { ask } from "./__fixtures__/handlers";

// A playlist started from the menu bar panel holds the panel open until it is done, however it ends;
// one started from a window has nothing to do with it.
const did: unknown[][] = [];
const panel = {};
let activate: () => Promise<unknown>;
const collections = new Proxy(
  {},
  {
    get:
      (_t, name: string) =>
      (...args: unknown[]) =>
        void did.push([name, ...args]),
  },
);
vi.mock("../app/guard", async () => (await import("./__fixtures__/handlers")).guard);
vi.mock("../app/runtime", () => ({
  deviceManager: {
    collections,
    playlistActivate: () => activate(),
    cancelPlaylistActivation: () => did.push(["cancelled"]),
    snapshot: () => ({}),
    queueRestore: (...a: unknown[]) => did.push(["queue restored", ...a]),
  },
}));
vi.mock("../app/tray", () => ({
  isPanelSender: (sender: unknown) => sender === panel,
  notePanelActivationStart: (id: string) => did.push(["held open", id]),
  notePanelActivationEnd: (r: unknown) => did.push(["let go", r]),
}));
vi.mock("../data/recents", () => ({ getRecents: () => [] }));
vi.mock("../lookups/recentArt", () => ({
  decorateRecents: (r: unknown) => r,
  setRecentArtNotifier: () => {},
}));
vi.mock("../lookups/passingCover", () => ({
  passingCover: (key: string) => `cover of ${key}`,
  setPassingCoverNotifier: () => {},
}));
const { registerCollectionsIpc } = await import("./collections");
registerCollectionsIpc();
beforeEach(() => {
  did.length = 0;
  activate = () => Promise.resolve({ added: 3 });
});

describe("a playlist started from the menu bar panel", () => {
  it("holds it open until it is done", async () => {
    expect(await ask("playlistActivate", ["p"], panel)).toEqual({ added: 3 });
    expect(did).toEqual([
      ["held open", "p"],
      ["let go", { added: 3 }],
    ]);
  });

  it("lets it go when it fails too, and says so to the panel", async () => {
    activate = () => Promise.reject(new Error("no streamer"));
    await expect(ask("playlistActivate", ["p"], panel)).rejects.toThrow("no streamer");
    expect(did.at(-1)).toEqual(["let go", null]);
  });

  it("is told apart from a window's, which leaves the panel alone", async () => {
    await ask("playlistActivate", ["p"], {});
    activate = () => Promise.reject(new Error("no streamer"));
    await expect(ask("playlistActivate", ["p"], {})).rejects.toThrow();
    expect(did).toEqual([]);
  });
});

describe("the collections' edits", () => {
  it("each reach the one of their name, with what they were sent", async () => {
    await ask("favoriteAdd", [{ kind: "album" }]);
    await ask("favoriteRemove", ["k"]);
    await ask("playlistCreate", ["Mine", [1]]);
    await ask("playlistRename", ["p", "Ours"]);
    await ask("playlistDelete", ["p"]);
    await ask("playlistRestore", [{ id: "p" }]);
    await ask("playlistSetItems", ["p", [2]]);
    await ask("playlistAppend", ["p", [3]]);
    await ask("recentsRestore", [[4]]);
    await ask("clearRecents");
    expect(did).toEqual([
      ["favoriteAdd", { kind: "album" }],
      ["favoriteRemove", "k"],
      ["playlistCreate", "Mine", [1]],
      ["playlistRename", "p", "Ours"],
      ["playlistDelete", "p"],
      ["playlistRestore", { id: "p" }],
      ["playlistSetItems", "p", [2]],
      ["playlistAppend", "p", [3]],
      ["recentsRestore", [4]],
      ["clearRecents"],
    ]);
  });

  it("a passing track's cover is asked for by its key", async () => {
    expect(await ask("recentCover", ["k"])).toBe("cover of k");
    expect(await ask("recentCover", [5])).toBeNull();
  });
});
