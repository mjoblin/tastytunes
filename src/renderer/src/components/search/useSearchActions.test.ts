import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FavoriteMedia, MediaNode } from "@shared/model";

vi.stubGlobal("window", globalThis);
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const h = vi.hoisted(() => {
  const undoLabelSet = (): Promise<void> => Promise.resolve();
  const api = { mediaQueueAdd: vi.fn(), favoriteAct: vi.fn(), undoLabelSet };
  (globalThis as Record<string, unknown>).tastytunes = api;
  return api;
});
const { useStore } = await import("@/store");
const { QueueDeclined } = await import("@/api");
const { useSearchActions } = await import("./useSearchActions");

/** What Search's clicks and menus act with. */
function actions(): ReturnType<typeof useSearchActions> {
  let got: ReturnType<typeof useSearchActions> | null = null;
  const Part = (): null => {
    got = useSearchActions();
    return null;
  };
  renderToString(createElement(Part));
  return got!;
}
const track = { id: "t1", title: "Plainsong", isContainer: false, serverUdn: "nas" } as MediaNode;
/** What the app says once the ask has settled. */
const said = async (): Promise<string | null> => {
  await new Promise((r) => setTimeout(r));
  return useStore.getState().toast?.text ?? null;
};

beforeEach(() => {
  // the streamer's queue has what it was given at once: an add waits for the one before it
  let id = 0;
  h.mediaQueueAdd.mockReset().mockImplementation(() => {
    const items = [...(useStore.getState().queue?.items ?? []), { id: ++id }];
    useStore.setState({ queue: { items } as never });
    return Promise.resolve();
  });
  h.favoriteAct.mockReset();
  useStore.setState({ toast: null, mediaIndex: [], queue: null });
});

describe("a search result played or queued", () => {
  it("says a library that is away at once, and asks it nothing", async () => {
    useStore.setState({ mediaIndex: [{ udn: "nas", serverName: "NAS", gone: true }] as never });
    actions().playNode(track);
    expect(await said()).toBe("NAS is not on the network right now. Nothing was queued.");
    expect(h.mediaQueueAdd).not.toHaveBeenCalled();
  });

  it("says a write that didn't land, from a click and from the menu", async () => {
    h.mediaQueueAdd.mockRejectedValue(new Error("no answer"));
    actions().playNode(track);
    expect(await said()).toBe("Couldn't reach the streamer. Nothing was queued.");
    useStore.setState({ toast: null });
    actions().queueNode(track, "APPEND");
    expect(await said()).toBe("Couldn't reach the streamer. Nothing was queued.");
  });

  it("says nothing of one that landed, or of a large queue declined", async () => {
    actions().queueNode(track, "PLAY_NEXT");
    expect(await said()).toBeNull();
    expect(h.mediaQueueAdd.mock.calls[0].slice(0, 3)).toEqual(["nas", "t1", "PLAY_NEXT"]);
    h.mediaQueueAdd.mockRejectedValue(new QueueDeclined());
    actions().queueNode(track, "REPLACE");
    expect(await said()).toBeNull();
  });

  it("says a favorite no library has, queued as well as played", async () => {
    const fav = { kind: "track", title: "Plainsong" } as FavoriteMedia;
    h.favoriteAct.mockResolvedValue({ result: "missing" });
    actions().queueFavorite(fav, "APPEND");
    expect(await said()).toBe("Couldn't find “Plainsong”");
    useStore.setState({ toast: null });
    h.favoriteAct.mockRejectedValue(new QueueDeclined());
    actions().queueFavorite(fav, "REPLACE");
    expect(await said()).toBeNull();
  });
});
