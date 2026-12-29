import { createElement, useRef } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaNode } from "@shared/model";

vi.stubGlobal("window", globalThis);
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const h = vi.hoisted(() => {
  const api = {
    mediaQueueAdd: vi.fn(() => Promise.resolve()),
    undoLabelSet: () => Promise.resolve(),
  };
  (globalThis as Record<string, unknown>).tastytunes = api;
  return api;
});
const { tracksOnScreen, useLibrarySelection } = await import("./useLibrarySelection");

const track = (id: string, serverUdn?: string): MediaNode =>
  ({ id, title: id, isContainer: false, serverUdn }) as MediaNode;
const said: string[] = [];

/** The selection over these rows, once each of `picks` was ⌘-clicked. */
function picked(
  tracks: MediaNode[],
  picks: MediaNode[],
  serverUdn: string | null,
): ReturnType<typeof useLibrarySelection> {
  let got: ReturnType<typeof useLibrarySelection> | null = null;
  const Rows = (): null => {
    const sel = useLibrarySelection({
      serverUdn,
      path: [],
      lens: null,
      searchMode: true,
      state: "ready",
      tracks,
      nodeUdn: (n) => n.serverUdn ?? serverUdn,
      showToast: (t) => void said.push(t.text),
      showNotice: (text) => void said.push(text),
      setPlaylistPicker: () => {},
      late: { current: {} as never },
    });
    // a click a draw, each drawn again with what it picked
    const next = useRef(0);
    if (next.current < picks.length)
      sel.trackRowClick(picks[next.current++], { metaKey: true } as React.MouseEvent);
    got = sel;
    return null;
  };
  renderToString(createElement(Rows));
  return got!;
}

beforeEach(() => {
  // the wait for the queue's own ids, which an undo is made from, never runs on past a test
  vi.useFakeTimers();
  h.mediaQueueAdd.mockClear();
  said.length = 0;
});
afterEach(async () => {
  await vi.advanceTimersByTimeAsync(10_000);
  vi.useRealTimers();
});

describe("the tracks a selection can hold", () => {
  const [a, b, c] = [track("a", "nas"), track("b", "usb"), track("c", "nas")];
  const at = { searchMode: true, searchScope: "library", atRoot: true, tracks: [] } as const;
  const crossGroups = [{ tracks: [a, c] }, { tracks: [b] }];

  it("are every library's in a search across them, as shown", () => {
    expect(tracksOnScreen({ ...at, tracks: [], crossGroups })).toEqual([a, c, b]);
  });

  it("are the listing's or the results' inside a library", () => {
    const inside = { ...at, atRoot: false, tracks: [a, c], crossGroups };
    expect(tracksOnScreen(inside)).toEqual([a, c]);
    expect(tracksOnScreen({ ...inside, searchMode: false })).toEqual([a, c]);
  });

  it("are none under Everything's results, nor at the root with no search", () => {
    expect(tracksOnScreen({ ...at, tracks: [a], crossGroups, searchScope: "everything" })).toEqual(
      [],
    );
    expect(tracksOnScreen({ ...at, tracks: [], crossGroups, searchMode: false })).toEqual([]);
  });
});

describe("tracks picked across libraries", () => {
  // two libraries can give one id to two tracks
  const [nas, usb, other] = [track("1", "nas"), track("1", "usb"), track("2", "nas")];

  it("are the ones clicked, though another library's shares an id", () => {
    const sel = picked([nas, other, usb], [usb], null);
    expect(sel.selectedNodes()).toEqual([usb]);
    expect([nas, usb].map(sel.isPicked)).toEqual([false, true]);
  });

  it("go to the queue in the order shown, each from its own library", async () => {
    await picked([nas, other, usb], [usb, nas], null).queueSelected("append");
    expect(h.mediaQueueAdd.mock.calls.map((c: unknown[]) => c.slice(0, 3))).toEqual([
      ["nas", "1", "APPEND"],
      ["usb", "1", "APPEND"],
    ]);
  });

  it("are the browsed library's where a row names none", () => {
    const [one, two] = [track("1"), track("2")];
    expect(picked([one, two], [two], "nas").selectedNodes()).toEqual([two]);
  });
});

describe("what an add to the queue says", () => {
  it("counts one track as one, and an album dropped there as an album", async () => {
    const { queueNodes } = picked([], [], "nas");
    const album = (id: string) => ({ ...track(id), isContainer: true });
    for (const nodes of [
      [track("1")],
      [track("1"), track("2")],
      [album("a")],
      [album("a"), album("b")],
    ]) {
      await queueNodes(nodes, "append");
      // this queue never says what it was given, so the next add waits
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(said).toEqual([
      "Added 1 track to the queue",
      "Added 2 tracks to the queue",
      "Added 1 album to the queue",
      "Added 2 albums to the queue",
    ]);
  });
});
