import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ZonePlayState } from "@shared/smoip";

const sent: Array<{ listen_type: string; payload: Array<Record<string, unknown>> }> = [];
vi.mock("../netlog", () => ({
  loggedFetch: (_service: string, _url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body) as (typeof sent)[number]);
    return Promise.resolve({ ok: true });
  },
}));
vi.mock("../data/secrets", () => ({
  hasSecret: () => true,
  getSecret: () => Promise.resolve("a-token"),
}));
vi.mock("../data/persist", () => ({ getSettings: () => ({ lbEnabled: true }) }));

import { scrobbler } from "./scrobbler";

const song = {
  state: "play",
  queue_id: 7,
  metadata: { title: "Low Water", artist: "Glass Orchard", album: "Paper Moons", duration: 200 },
} as unknown as ZonePlayState;
const of = (type: string): typeof sent => sent.filter((b) => b.listen_type === type);

beforeEach(() => {
  sent.length = 0;
  vi.useFakeTimers();
});
afterEach(() => {
  scrobbler.reset();
  vi.useRealTimers();
});

describe("a track on repeat", () => {
  it("is a listen each time round, each from its own start, and playing now again", async () => {
    scrobbler.onPlayState(song);
    const first = Math.floor(Date.now() / 1000);
    await vi.advanceTimersByTimeAsync(200_000);
    scrobbler.playedAgain();
    scrobbler.onPlayState(song);
    await vi.advanceTimersByTimeAsync(200_000);
    expect(of("single").map((b) => b.payload[0]?.listened_at)).toEqual([first, first + 200]);
    expect(of("playing_now")).toHaveLength(2);
  });

  it("is no second listen until it has played as long as any other", async () => {
    scrobbler.onPlayState(song);
    await vi.advanceTimersByTimeAsync(200_000);
    scrobbler.playedAgain();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(of("single")).toHaveLength(1);
  });
});
