import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  favoriteKey,
  type Favorite,
  type FavoriteMedia,
  type MediaServerInfo,
} from "@shared/model";

/** The saved favorites, newest first by their own moment, as main keeps them. */
const store = vi.hoisted(() => ({ set: (_: unknown[]) => {} }));
const said = vi.hoisted(() => ({
  key: (_: unknown): string => "",
  list: [] as { addedAt: number }[],
}));
vi.mock("@/api", () => ({
  tt: {
    favoriteAdd: (f: { addedAt: number }) => {
      const rest = said.list.filter((x) => said.key(x) !== said.key(f));
      store.set([...rest, f].sort((a, b) => b.addedAt - a.addedAt));
      return Promise.resolve();
    },
    favoriteRemove: (key: string) => {
      store.set(said.list.filter((x) => said.key(x) !== key));
      return Promise.resolve();
    },
    undoLabelSet: () => Promise.resolve(),
  },
  QueueDeclined: class extends Error {},
}));
vi.stubGlobal("window", globalThis);
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const { changeFavorites, favoriteHasRoute, favoritesAsEntered, setFavorites, toggleFavorite } =
  await import("./favorites");
const { useStore } = await import("@/store");
said.key = (f) => favoriteKey(f as Favorite);
store.set = (list) => {
  said.list = list as Favorite[];
  useStore.setState({ favorites: list as Favorite[] });
};

const server = (udn: string, searchable: boolean): MediaServerInfo => ({
  udn,
  name: udn,
  model: null,
  isStreamer: !searchable,
  searchable,
});
const drive = server("drive", false);
const nas = server("nas", true);

describe("whether a favorite can be reached", () => {
  const away = { serverUdn: "a-nas-that-is-off" };
  const unnamed = { serverUdn: null };
  it("by its own server, or by any that can be searched", () => {
    expect(favoriteHasRoute({ serverUdn: "drive" }, [drive], [])).toBe(true);
    expect(favoriteHasRoute(away, [drive, nas], [])).toBe(true);
    expect(favoriteHasRoute(away, [], [])).toBe(false);
  });
  it("by the index of a server that can't be searched, once it is ready", () => {
    expect(favoriteHasRoute(unnamed, [drive], [])).toBe(false);
    expect(favoriteHasRoute(unnamed, [drive], [{ udn: "drive", state: "building" }])).toBe(false);
    expect(favoriteHasRoute(unnamed, [drive], [{ udn: "drive", state: "ready" }])).toBe(true);
    // an index whose server isn't there finds nothing to play
    expect(favoriteHasRoute(unnamed, [], [{ udn: "drive", state: "ready" }])).toBe(false);
  });
});

describe("a heart and its undo", () => {
  /** What plays, hearted: its content and nothing of where a library keeps it. */
  const playing = (title: string): Omit<FavoriteMedia, "addedAt"> => ({
    kind: "track",
    title,
    artist: "A Singer",
    album: "Songs",
    artUrl: null,
    serverUdn: null,
    serverName: null,
    objectId: null,
    titlePath: null,
    durationSecs: 200,
  });
  const kept = (title: string, addedAt: number): FavoriteMedia => ({
    ...playing(title),
    serverUdn: "nas",
    objectId: `id-${title}`,
    copy: `nas|id-${title}`,
    addedAt,
  });
  const saved = (): Favorite[] => useStore.getState().favorites;
  const undo = (): boolean => useStore.getState().runUndo();
  const next = (): string | undefined => useStore.getState().undoStack.at(-1)?.label;
  beforeEach(() => {
    vi.useFakeTimers({ now: 5_000 });
    useStore.setState({ undoStack: [] });
    store.set([kept("Newer", 3_000), kept("Older", 1_000)]);
  });

  it("puts back the favorite that was taken away, in its place and with where it is kept", () => {
    const before = saved();
    void toggleFavorite(playing("Older"));
    expect(saved()).toHaveLength(1);
    expect(next()).toBe("Remove “Older” from Favorites");
    undo();
    expect(saved()).toEqual(before);
  });

  it("takes away the one it made, and makes none of one already gone", () => {
    void toggleFavorite(playing("Song"));
    const made = saved()[0];
    void changeFavorites([made], false);
    expect(next()).toBe("Remove “Song” from Favorites");
    undo();
    expect(saved()[0]).toEqual(made);
    undo();
    expect(saved()).toHaveLength(2);
    // taken away on a second screen, which has no undo
    void toggleFavorite(playing("Song"));
    store.set(saved().slice(1));
    undo();
    expect(saved()).toHaveLength(2);
  });

  it("makes no second one of a song hearted again meanwhile, and takes that one away", () => {
    void toggleFavorite(playing("Older"));
    vi.setSystemTime(6_000);
    store.set([{ ...playing("Older"), addedAt: 6_000, copy: "t6000" }, ...saved()]);
    undo();
    expect(saved()).toHaveLength(2);
    // made here, taken away and made again there
    vi.setSystemTime(7_000);
    const rest = saved();
    void toggleFavorite(playing("Song"));
    store.set([{ ...playing("Song"), addedAt: 8_000, copy: "t8000" }, ...rest]);
    undo();
    expect(saved()).toEqual(rest);
  });

  it("puts back one of two copies though the other's heart stands", () => {
    store.set([
      kept("Older", 1_000),
      { ...kept("Older", 900), serverUdn: "drive", copy: "drive|1" },
    ]);
    const before = saved();
    void changeFavorites([before[1]], false);
    undo();
    expect(saved()).toEqual(before);
  });

  it("is one step for many, those already as asked left alone", () => {
    const before = saved();
    void setFavorites([playing("Older"), playing("One"), playing("Two")], true);
    expect(saved()).toHaveLength(4);
    expect(next()).toBe("Add 2 Tracks to Favorites");
    undo();
    expect(saved()).toEqual(before);
    void setFavorites([playing("Older"), playing("Newer")], false);
    expect(saved()).toHaveLength(0);
    undo();
    expect(saved()).toEqual(before);
    void setFavorites([playing("Older")], true);
    expect(useStore.getState().undoStack).toHaveLength(0);
  });

  it("knows a station by its address", () => {
    const station = {
      kind: "station",
      name: "Harbor FM",
      url: "http://harbor.example/live",
      favicon: null,
      radioBrowserUuid: null,
    } as const;
    void toggleFavorite(station);
    expect(saved()).toHaveLength(3);
    const all = saved();
    void toggleFavorite({ ...station, name: "Harbor" });
    expect(next()).toBe("Remove “Harbor FM” from Favorites");
    undo();
    expect(saved()).toEqual(all);
  });

  it("gives a song one row in Favorites however often it is hearted while the screen is open", () => {
    const entered = saved();
    const [newer, older] = entered as [Favorite, Favorite];
    const again: Favorite = { ...playing("Older"), addedAt: 6_000, copy: "t6000" };
    const other: Favorite = { ...playing("Song"), addedAt: 7_000, copy: "t7000" };
    expect(favoritesAsEntered(entered, [newer])).toEqual([newer, older]);
    expect(favoritesAsEntered(entered, [again, newer])).toEqual([newer, again]);
    expect(favoritesAsEntered(entered, [other, again, newer])).toEqual([other, newer, again]);
    // another server's copy of the same song is a favorite of its own
    const copy: Favorite = { ...kept("Older", 8_000), serverUdn: "drive", copy: "drive|1" };
    expect(favoritesAsEntered(entered, [copy, newer])).toEqual([copy, newer, older]);
  });
});
