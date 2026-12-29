import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AppSettings,
  FavoriteMedia,
  KnownDevice,
  Playlist,
  PlaylistItem,
} from "@shared/model";
import type { PresetItem, QueueListItem } from "@shared/smoip";

// Every edit made in lib/ is one step of undo, and its undo puts the thing back as it was, in what is
// there by then (the favorites' own are in favorites.test.ts).

/** What the fake streamer and main do with each call. */
const h = vi.hoisted(() => {
  const on: Record<string, unknown> = {};
  return { on };
});
vi.mock("@/api", () => ({
  tt: new Proxy(
    {},
    {
      get:
        (_, name: string) =>
        (...args: unknown[]) => {
          const does = h.on[name] as ((...a: unknown[]) => unknown) | undefined;
          return Promise.resolve(does?.(...args));
        },
    },
  ),
  QueueDeclined: class extends Error {},
}));
vi.stubGlobal("window", globalThis);
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });

const { useStore } = await import("@/store");
const { addToQueue, moveInQueue, takeFromQueue } = await import("./queueEdits");
const { deletePreset, movePreset, renamePreset } = await import("./presetEdits");
const { deleteEqPreset, saveEqPreset } = await import("./eqPresets");
const { addSchedule, changeSchedule, deleteSchedule } = await import("./schedules");
const { forgetDevice } = await import("./devices");
const { chooseRelease } = await import("./albumRelease");
const { chooseArtistPicture } = await import("./artistPictures");
const { favoriteAct } = await import("./favorites");
const lists = await import("./playlists");

const at = useStore.getState;
const steps = (): string[] => at().undoStack.map((e) => e.label);
const toast = (): string | undefined => at().toast?.text;
const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(1_000);
const undo = async (): Promise<void> => {
  at().runUndo();
  await settle();
};
const setting = <K extends keyof AppSettings>(key: K): AppSettings[K] => at().settings[key];
const setSettings = (patch: Partial<AppSettings>): void =>
  useStore.setState({ settings: { ...at().settings, ...patch } });

beforeEach(() => {
  vi.useFakeTimers({ now: 10_000 });
  h.on = { setSettings: (patch: Partial<AppSettings>) => ({ ...at().settings, ...patch }) };
  useStore.setState({ undoStack: [], toast: null, stateHost: "evo" });
});

describe("the queue", () => {
  let nextId = 100;
  const entry = (title: string): QueueListItem => ({
    id: nextId++,
    position: 0,
    metadata: { title, artist: "Band", album: "Record" } as QueueListItem["metadata"],
  });
  const rows = (): QueueListItem[] => at().queue?.items ?? [];
  const titles = (): string =>
    rows()
      .map((i) => i.metadata?.title)
      .join(" ");
  /** The streamer's queue, as it announces it. */
  const announce = (items: QueueListItem[]): void =>
    at().applyPush({
      kind: "queue",
      data: { items: items.map((i, position) => ({ ...i, position })) },
    } as never);
  const still = { before: () => {}, landed: () => {} };
  const take = (...wanted: string[]): void =>
    takeFromQueue(
      rows().filter((i) => wanted.includes(i.metadata?.title ?? "")),
      { label: `Remove ${wanted.join(" ")}`, said: "Removed" },
      still,
    );
  const move = async (title: string, to: number): Promise<void> => {
    const from = rows().findIndex((i) => i.metadata?.title === title);
    const was = rows().map((i) => i.id!);
    moveInQueue([{ id: was[from], from, to }], was, `Move ${title}`, still);
    await settle();
  };
  /** An album of two by the id "x"; anything else is the track of that name. */
  const add = (id: string, action: "APPEND" | "PLAY_NEXT" | "PLAY_NOW" | "REPLACE" = "APPEND") =>
    addToQueue([{ serverUdn: "nas", objectId: id }], action, { title: id, container: id === "x" });
  const added = async (...how: Parameters<typeof add>): Promise<void> => {
    await add(...how);
    await settle();
  };

  beforeEach(async () => {
    // whatever an earlier test's add still waits for
    await vi.advanceTimersByTimeAsync(10_000);
    useStore.setState({ queue: null });
    announce(["a", "b", "c", "d"].map(entry));
    Object.assign(h.on, {
      command: (cmd: { type: string; id: number; from: number; to: number }) => {
        const items = [...rows()];
        if (cmd.type === "queueDelete") announce(items.filter((i) => i.id !== cmd.id));
        if (cmd.type !== "queueMove") return;
        items.splice(cmd.to, 0, ...items.splice(cmd.from, 1));
        announce(items);
      },
      mediaQueueAdd: (_: string, id: string, action: string) => {
        const items = (id === "x" ? ["x1", "x2"] : [id]).map(entry);
        // the streamer announces it a moment after it answers; the first row is what plays
        setTimeout(() => {
          if (action === "REPLACE") announce(items);
          else announce(rows().toSpliced(action === "APPEND" ? rows().length : 1, 0, ...items));
        }, 100);
      },
      queueRestore: (ref: { title: string }, position: number) => {
        const item = entry(ref.title);
        announce(rows().toSpliced(position, 0, item));
        return { status: "ok", id: item.id };
      },
    });
  });

  it("gives back what was added, a step for each, an album whole", async () => {
    await added("e");
    await added("f", "PLAY_NEXT");
    await added("x");
    expect(titles()).toBe("a f b c d e x1 x2");
    expect(steps()).toEqual(["Add “e” to Queue", "Play “f” Next", "Add “x” to Queue"]);
    await undo();
    expect(titles()).toBe("a f b c d e");
    await undo();
    expect(titles()).toBe("a b c d e");
    await undo();
    expect(titles()).toBe("a b c d");
  });

  it("adds several in the order they were picked, as one step", async () => {
    // each goes in right after the playing one as soon as it is sent
    h.on.mediaQueueAdd = (_: string, id: string) => announce(rows().toSpliced(1, 0, entry(id)));
    const three = ["e", "f", "g"].map((objectId) => ({ serverUdn: "nas", objectId }));
    await addToQueue(three, "PLAY_NEXT", {});
    expect(titles()).toBe("a e f g b c d");
    expect(steps()).toEqual(["Play 3 Tracks Next"]);
    await undo();
    expect(titles()).toBe("a b c d");
  });

  it("tells two quick adds apart, and waits for one not there yet", async () => {
    void add("e");
    void add("f");
    await vi.advanceTimersByTimeAsync(150);
    expect(steps()).toEqual(["Add “e” to Queue", "Add “f” to Queue"]);
    expect(titles()).toBe("a b c d e");
    await undo();
    expect(titles()).toBe("a b c d e");
    await undo();
    expect(titles()).toBe("a b c d");
  });

  it("has a step for a favorite added, and none where it wasn't found", async () => {
    const song = { kind: "track", title: "e" } as FavoriteMedia;
    h.on.favoriteAct = () => {
      setTimeout(() => announce([...rows(), entry("e")]), 100);
      return { result: "ok", objectId: "1", serverUdn: "nas", serverName: "NAS" };
    };
    await favoriteAct(song, { kind: "queue", action: "APPEND" });
    await settle();
    expect(steps()).toEqual(["Add “e” to Queue"]);
    await undo();
    expect(titles()).toBe("a b c d");
    h.on.favoriteAct = () => ({ result: "missing" });
    await favoriteAct(song, { kind: "queue", action: "APPEND" });
    expect(steps()).toEqual([]);
  });

  it("leaves the queue as it is when what was added can't be told, or has gone", async () => {
    await add("e");
    // someone else's, in the same announcement
    announce([...rows(), entry("z"), entry("e")]);
    await settle();
    await undo();
    expect(toast()).toMatch(/^Couldn't tell which/);
    announce(["a", "b"].map(entry));
    await added("e");
    announce(rows().slice(0, 2));
    await undo();
    expect(titles()).toBe("a b");
    expect(toast()).toBe("What was added is no longer in the queue.");
  });

  it("has no step for a play or a queue replaced", async () => {
    await added("e", "PLAY_NOW");
    await added("f", "REPLACE");
    expect(steps()).toEqual([]);
  });

  it("undoes the steps before a track was put back, though it is a new entry by then", async () => {
    await added("e");
    await move("e", 0);
    await move("c", 1);
    expect(titles()).toBe("e c a b d");
    take("c", "e");
    expect(titles()).toBe("a b d");
    await undo();
    expect(titles()).toBe("e c a b d");
    await undo();
    expect(titles()).toBe("e a b c d");
    await undo();
    expect(titles()).toBe("a b c d e");
    await undo();
    expect(titles()).toBe("a b c d");
  });

  it("undoes a move around what came since, which keeps its place", async () => {
    await move("d", 0);
    await added("e", "PLAY_NOW");
    expect(titles()).toBe("d e a b c");
    await undo();
    expect(titles()).toBe("a e b c d");
  });

  it("forgets its steps once another queue takes its place, and no others", async () => {
    at().pushUndo("Delete Playlist", () => {});
    take("b");
    await added("f", "REPLACE");
    expect(steps()).toEqual(["Delete Playlist"]);
  });

  it("keeps the way back from a queue emptied by hand", async () => {
    take("a", "b", "c", "d");
    expect(titles()).toBe("");
    await undo();
    expect(titles()).toBe("a b c d");
  });
});

describe("the streamer's presets", () => {
  const all = (): PresetItem[] => at().presets?.presets ?? [];
  const names = (): string =>
    all()
      .map((p) => `${p.id}${p.name}`)
      .join(" ");
  const slot = (id: number): PresetItem => all().find((p) => p.id === id)!;
  const list = (...of: Array<[number, string]>): void =>
    useStore.setState({ presets: { presets: of.map(([id, name]) => ({ id, name })) } as never });
  beforeEach(() => {
    list([1, "Jazz"], [4, "Rain"], [5, "Dub"], [9, "News"]);
    h.on.command = (cmd: {
      type: string;
      slot: number;
      name: string;
      from: number;
      to: number;
    }) => {
      const order = all().map((p) => (p.id === cmd.slot ? cmd.name : p.name!));
      if (cmd.type === "presetMove") {
        const [a, b] = [cmd.from, cmd.to].map((id) => all().findIndex((p) => p.id === id));
        order.splice(b, 0, ...order.splice(a, 1));
      }
      list(...all().map((p, i): [number, string] => [p.id!, order[i]]));
    };
  });

  it("take their names back, and their places, each drawn where it goes", async () => {
    const shown: string[] = [];
    renamePreset(slot(4), "Storm");
    movePreset(slot(4), 9, (a, b) => shown.push(`${a}-${b}`));
    expect(names()).toBe("1Jazz 4Dub 5News 9Storm");
    expect(steps()).toEqual(["Rename Preset “Rain”", "Move “Storm”"]);
    await undo();
    expect(names()).toBe("1Jazz 4Storm 5Dub 9News");
    expect(shown).toEqual(["4-9", "9-4"]);
    await undo();
    expect(names()).toBe("1Jazz 4Rain 5Dub 9News");
  });

  it("aren't moved with every slot filled, and say so", () => {
    useStore.setState((s) => ({ presets: { ...s.presets!, max_presets: 4 } }));
    expect(movePreset(slot(4), 9, () => expect.unreachable())).toBe(false);
    expect([names(), steps()]).toEqual(["1Jazz 4Rain 5Dub 9News", []]);
    expect(useStore.getState().toast?.text).toBe(
      "Moving a preset needs an empty slot, and all 4 are in use.",
    );
  });

  it("are left as they are once changed elsewhere, and their steps go with the streamer", async () => {
    renamePreset(slot(4), "Storm");
    list([1, "Jazz"], [4, "Hail"]);
    await undo();
    expect(names()).toBe("1Jazz 4Hail");
    expect(toast()).toBe("Preset 4 has changed since, so it was left as it is.");
    renamePreset(slot(1), "Blues");
    const state = { phase: "connecting", host: "another", attempt: 1 };
    at().applyPush({ kind: "connection", state } as never);
    expect(steps()).toEqual([]);
  });
});

describe("an answer that comes after a change elsewhere", () => {
  it("never goes to the preset that took the slot", () => {
    const sent: unknown[] = [];
    h.on.command = (cmd: unknown) => void sent.push(cmd);
    const list = (name: string): void =>
      useStore.setState({ presets: { presets: [{ id: 4, name }] } as never });
    list("Rain");
    const asked = at().presets!.presets![0];
    list("Dub");
    renamePreset(asked, "Storm");
    deletePreset(asked);
    expect(sent).toEqual([]);
    expect(steps()).toEqual([]);
    expect(toast()).toBe("Preset 4 has changed since, so it was left as it is.");
    deletePreset(at().presets!.presets![0]);
    expect(sent).toEqual([{ type: "presetDelete", presetId: 4 }]);
  });
});

describe("playlists", () => {
  const track = (title: string): PlaylistItem =>
    ({ title, artist: "Band", album: null, objectId: title }) as PlaylistItem;
  const made = (name: string, items: PlaylistItem[]): Playlist => ({
    id: "p",
    name,
    items,
    createdAt: 1,
    updatedAt: 1,
  });
  const now = (): string =>
    at()
      .playlists.map((p) => `${p.name}: ${p.items.map((i) => i.title).join(" ")}`)
      .join();
  const mix = (): Playlist => at().playlists[0];
  const set = (change: Partial<Playlist>): void =>
    useStore.setState({ playlists: [{ ...mix(), ...change, updatedAt: mix().updatedAt + 1 }] });
  beforeEach(() => {
    useStore.setState({ playlists: [made("Mix", ["a", "b", "c"].map(track))] });
    Object.assign(h.on, {
      playlistRename: (_: string, name: string) => set({ name }),
      playlistSetItems: (_: string, items: PlaylistItem[]) => set({ items }),
      playlistAppend: (_: string, more: PlaylistItem[]) =>
        set({ items: [...mix().items, ...more] }),
      playlistDelete: () => useStore.setState({ playlists: [] }),
      playlistRestore: (p: Playlist) => useStore.setState({ playlists: [p] }),
      playlistCreate: (name: string, items: PlaylistItem[]) => {
        useStore.setState({ playlists: [made(name, items)] });
        return mix();
      },
    });
  });

  it("lose the track chosen, wherever the playlist has it by then", async () => {
    const chosen = mix().items[1];
    set({ items: ["new", "a", "b", "c"].map(track) });
    lists.removeFromPlaylist(mix(), 1, chosen);
    expect(now()).toBe("Mix: new a c");
    // gone already
    lists.removeFromPlaylist(mix(), 1, chosen);
    expect(now()).toBe("Mix: new a c");
    await undo();
    expect(now()).toBe("Mix: new a b c");
  });

  it("take back each edit in turn", async () => {
    const was = [now()];
    const edits: Array<() => void | Promise<void>> = [
      () => lists.renamePlaylist(mix(), "Evening"),
      () => lists.moveInPlaylist(mix(), 2, 0),
      () => lists.removeFromPlaylist(mix(), 1),
      () => lists.addToPlaylist(mix(), [track("d")]),
      () => lists.deletePlaylist(mix()),
    ];
    for (const edit of edits) {
      await edit();
      was.push(now());
    }
    expect(was.slice(1)).toEqual([
      "Evening: a b c",
      "Evening: c a b",
      "Evening: c b",
      "Evening: c b d",
      "",
    ]);
    expect(steps()).toEqual([
      "Rename Playlist “Mix”",
      "Move “c” in Playlist",
      "Remove “a” from Playlist",
      "Add 1 Track to Playlist “Evening”",
      "Delete Playlist “Evening”",
    ]);
    for (const before of was.slice(0, -1).reverse()) {
      await undo();
      expect(now()).toBe(before);
    }
  });

  it("keep a name given since; a new one goes only while it is as it was made", async () => {
    lists.renamePlaylist(mix(), "Evening");
    set({ name: "Morning" });
    await undo();
    expect(now()).toBe("Morning: a b c");
    await lists.createPlaylist("New", [track("a")]);
    lists.renamePlaylist(mix(), "Newer");
    // the rename undone, it is as it was made again
    await undo();
    await undo();
    expect(now()).toBe("");
    await lists.createPlaylist("New", [track("a")]);
    set({ items: [] });
    await undo();
    expect(toast()).toBe("Kept “New”, which changed after it was made.");
    expect(now()).toBe("New: ");
  });
});

describe("tone presets, schedules and known streamers", () => {
  it("a tone preset saved, saved over or deleted goes back to what it was", async () => {
    const warm = { name: "Warm", gains: [1, 2] };
    const late = { name: "Late", gains: [0, 0] };
    setSettings({ eqPresets: [warm, late] });
    await saveEqPreset("warm", [3, 3]);
    await saveEqPreset("New", [5, 5]);
    await deleteEqPreset("Late");
    expect(setting("eqPresets").map((p) => p.name)).toEqual(["warm", "New"]);
    expect(steps()).toEqual([
      "Replace EQ Preset “warm”",
      "Save EQ Preset “New”",
      "Delete EQ Preset “Late”",
    ]);
    await undo();
    await undo();
    expect(setting("eqPresets")).toEqual([{ name: "warm", gains: [3, 3] }, late]);
    await undo();
    expect(setting("eqPresets")).toEqual([warm, late]);
  });

  it("a schedule deleted comes back, and a new one goes unless it says something by now", async () => {
    setSettings({ schedules: [] });
    const make = async (): Promise<string> => {
      addSchedule();
      await settle();
      return setting("schedules").at(-1)!.id;
    };
    await make();
    await undo();
    expect(setting("schedules")).toEqual([]);
    const id = await make();
    changeSchedule(id, { time: "06:15" });
    await settle();
    await undo();
    expect(toast()).toBe("Kept the 06:15 wake schedule, which changed after it was added.");
    const [mine] = setting("schedules");
    expect(mine).toMatchObject({ id, time: "06:15" });
    deleteSchedule(id);
    await settle();
    await make();
    const [added] = setting("schedules");
    // the deleting's own button, once another was added
    at().runUndo(at().undoStack[0].id);
    await settle();
    expect(setting("schedules")).toEqual([mine, added]);
  });

  it("a streamer forgotten comes back beside what was found since", async () => {
    const known = (udn: string, friendlyName = udn): KnownDevice =>
      ({ udn, friendlyName, host: `${udn}.local` }) as KnownDevice;
    const book = (): string[] => setting("knownDevices").map((d) => d.friendlyName);
    setSettings({ knownDevices: [known("a"), known("b"), known("c")], lastHost: "b.local" });
    forgetDevice(known("b"));
    await settle();
    expect([book(), setting("lastHost")]).toEqual([["a", "c"], null]);
    // one renamed, one found and connected
    setSettings({ knownDevices: [known("a", "A2"), known("c"), known("d")], lastHost: "d.local" });
    await undo();
    expect([book(), setting("lastHost")]).toEqual([["A2", "b", "c", "d"], "d.local"]);
  });
});

describe("a picture and a release chosen", () => {
  it("a picture chosen or cleared is main's to put back", async () => {
    const kept: Array<string | null> = [null];
    h.on.setArtistChoice = (_: string, c: { url: string } | null) => {
      if (c?.url === "refused") return false;
      kept.push(c?.url ?? null);
      return true;
    };
    h.on.artistPictures = () => ({});
    h.on.takeArtistChoiceBack = () => kept.length > 1 && kept.pop() !== undefined;
    await chooseArtistPicture("Band", { kind: "image", url: "one" });
    await chooseArtistPicture("Band", { kind: "image", url: "refused" });
    await chooseArtistPicture("Band", null);
    expect(steps()).toEqual(["Choose a Picture of “Band”", "Reset the Picture of “Band”"]);
    await undo();
    expect(kept).toEqual([null, "one"]);
    await undo();
    expect(kept).toEqual([null]);
  });

  it("a release goes back to the one chosen before, or to the app's own match", async () => {
    const picks: unknown[] = [];
    let match = { release: "own", how: "tags", chosen: false };
    const state = (): never => ({ title: "Record", match }) as never;
    h.on.chooseAlbumRelease = (_: unknown, pick: { release?: string }) => {
      picks.push(pick);
      match = { release: pick.release ?? "own", how: "chosen", chosen: !!pick.release };
      return { ok: true, state: state() };
    };
    const ref = {} as never;
    await chooseRelease(ref, { release: "one" }, state());
    await chooseRelease(ref, { release: "two" }, state());
    // the same again is no step
    await chooseRelease(ref, { release: "two" }, state());
    expect(steps()).toHaveLength(2);
    await undo();
    await undo();
    expect(picks.slice(3)).toEqual([{ release: "one" }, { again: true }]);
  });
});
