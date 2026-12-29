import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PushMessage, Snapshot } from "@shared/ipc";

const h = vi.hoisted(() => ({ years: [] as number[] }));
vi.mock("@/api", () => ({
  tt: {
    listeningYears: () => Promise.resolve(h.years),
    undoLabelSet: () => Promise.resolve(),
  },
}));

import { useStore } from "./store";

const push = (msg: unknown): void => useStore.getState().applyPush(msg as PushMessage);
const history = (): ReturnType<typeof useStore.getState>["history"] => useStore.getState().history;

describe("a play as it is recorded, in the years History reads", () => {
  const event = (at: Date): Record<string, unknown> => ({
    kind: "play",
    at: at.getTime(),
    title: "Song",
    artist: "Band",
    album: "Record",
    playedSeconds: 200,
    duration: 200,
  });
  const play = (at: Date): void => push({ kind: "playEvent", event: event(at) });

  beforeEach(() => {
    useStore.setState({ history: { years: null, loaded: {}, streamers: null } });
  });

  it("brings the record's first year to a History opened while the record was empty", async () => {
    await useStore.getState().loadHistoryYears();
    expect(history().years).toEqual([]);
    play(new Date(2026, 11, 25, 12));
    expect(history().years).toEqual([2026]);
    // its file is still to be read, by the views that list it
    expect(history().loaded).toEqual({});
  });

  it("brings the new year to an app left running past midnight on New Year's Eve", () => {
    const last = event(new Date(2026, 11, 31, 23));
    useStore.setState({
      history: { years: [2025, 2026], loaded: { 2026: [last] as never }, streamers: null },
    });
    play(new Date(2027, 0, 1, 0, 5));
    expect(history().years).toEqual([2025, 2026, 2027]);
    expect(history().loaded).toEqual({ 2026: [last] });
  });

  it("adds to a year already read, and leaves a list nobody has asked for unasked", () => {
    const first = event(new Date(2026, 5, 1));
    const loaded = { 2026: [first] as never };
    useStore.setState({ history: { years: [2026], loaded, streamers: null } });
    play(new Date(2026, 5, 2));
    expect(history().years).toEqual([2026]);
    expect(history().loaded[2026]).toHaveLength(2);
    useStore.setState({ history: { years: null, loaded: {}, streamers: null } });
    play(new Date(2026, 5, 3));
    expect(history()).toEqual({ years: null, loaded: {}, streamers: null });
  });
});

describe("the streamer the state came from", () => {
  const connection = (state: unknown): void => push({ kind: "connection", state });
  const connect = (host: string): void => {
    connection({ phase: "connecting", host, attempt: 1 });
    connection({ phase: "connected", host });
  };
  const queue = { items: [{ id: 1 }, { id: 2 }] };
  const presets = { presets: [{ id: 1, name: "Evening" }] };
  const kept = (): unknown => {
    const s = useStore.getState();
    return { queue: s.queue, presets: s.presets, undos: s.undoStack.map((e) => e.label) };
  };
  const all = { queue, presets, undos: ["Delete Playlist", "Move"] };
  const cleared = { queue: null, presets: null, undos: ["Delete Playlist"] };
  /** A streamer's queue and presets, one undo of its queue, one of something of the app's own. */
  const fill = (): void =>
    useStore.setState({
      queue: queue as never,
      presets: presets as never,
      undoStack: [
        { id: 1, label: "Delete Playlist", run: () => {} },
        { id: 2, label: "Move", run: () => {}, queue: true },
      ],
    });

  beforeEach(() => {
    connect("10.0.0.5");
    fill();
  });

  it("goes when another is connected, straight away or after a Disconnect", () => {
    connect("10.0.0.9");
    expect(kept()).toEqual(cleared);
    fill();
    connection({ phase: "idle" });
    connect("10.0.0.5");
    expect(kept()).toEqual(cleared);
  });

  it("stays when the same one comes back, from a drop or a Disconnect", () => {
    connection({ phase: "disconnected", host: "10.0.0.5", reason: "gone", reconnecting: true });
    connect("10.0.0.5");
    expect(kept()).toEqual(all);
    connection({ phase: "idle" });
    connect("10.0.0.5");
    expect(kept()).toEqual(all);
  });

  it("is known in a window opened with the streamer already connected", () => {
    const snap = { connection: { phase: "connected", host: "10.0.0.7" }, queue, presets };
    useStore.getState().init(snap as unknown as Snapshot);
    connection({ phase: "idle" });
    connect("10.0.0.9");
    expect(kept()).toEqual(cleared);
  });
});

describe("news, said in the app's own time, and an offer to undo", () => {
  const text = (): string | undefined => useStore.getState().toast?.text;
  const say = (t: string) => () => ({ kind: "success" as const, text: t });
  const offer = (t: string): void =>
    useStore.getState().showToast({ ...say(t)(), action: { label: "Undo", undo: () => {} } });

  beforeEach(() => {
    useStore.setState({ toast: null, news: [] });
  });

  it("shows at once with no offer up, in the place of a plain notice", () => {
    useStore.getState().showToast(say("Copied.")());
    useStore.getState().showNews(say("Library indexed"));
    expect(text()).toBe("Library indexed");
  });

  it("waits for the offer to go, one after another, then leaves nothing", () => {
    offer("Removed “Song”");
    useStore.getState().showNews(say("Library indexed"));
    useStore.getState().showNews(say("Album analyzed"));
    expect(text()).toBe("Removed “Song”");
    useStore.getState().dismissToast();
    expect(text()).toBe("Library indexed");
    // news still on its way behind the first joins the end
    useStore.getState().showNews(say("Track analyzed"));
    useStore.getState().dismissToast();
    expect(text()).toBe("Album analyzed");
    useStore.getState().dismissToast();
    expect(text()).toBe("Track analyzed");
    useStore.getState().dismissToast();
    expect(useStore.getState().toast).toBeNull();
  });

  it("waits through a second offer, which takes the first one's place", () => {
    offer("Removed “One”");
    useStore.getState().showNews(say("Library indexed"));
    offer("Removed “Two”");
    expect(text()).toBe("Removed “Two”");
    useStore.getState().dismissToast();
    expect(text()).toBe("Library indexed");
  });

  it("is asked as its turn comes, and passed over with nothing left to say", () => {
    offer("Removed “Song”");
    useStore.getState().showNews(() => null);
    useStore.getState().showNews(say("Album analyzed"));
    useStore.getState().dismissToast();
    expect(text()).toBe("Album analyzed");
  });
});
