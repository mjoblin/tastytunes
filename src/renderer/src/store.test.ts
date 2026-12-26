import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PushMessage } from "@shared/ipc";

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
