import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ZonePlayState } from "@shared/smoip";

// What ListenBrainz is told: a listen once half a track (or four minutes) has really played, once
// however long it goes on, never radio, and one it couldn't be told of when it next answers.
interface Sent {
  listen_type: "single" | "import" | "playing_now";
  payload: Array<{ listened_at?: number; track_metadata: { track_name: string } }>;
}
let sent: Sent[] = [];
let up = true;
let on = true;
vi.mock("../netlog", () => ({
  loggedFetch: (_service: string, _url: string, init: RequestInit) => {
    if (!up) return Promise.reject(new TypeError("fetch failed"));
    sent.push(JSON.parse(init.body as string) as Sent);
    return Promise.resolve(new Response("{}", { status: 200 }));
  },
}));
vi.mock("../data/persist", () => ({ getSettings: () => ({ lbEnabled: on }) }));
vi.mock("../data/secrets", () => ({
  hasSecret: () => true,
  getSecret: () => Promise.resolve("token"),
}));
vi.mock("../app/devOverride", () => ({ devOverride: () => undefined }));

let scrobbler: typeof import("./scrobbler").scrobbler;
const playing = (title: string, more: object = {}, state = "play"): ZonePlayState =>
  ({
    state,
    queue_id: title.length,
    metadata: {
      class: "stream.media.upnp",
      artist: "Band",
      title,
      album: "Record",
      duration: 200,
      ...more,
    },
  }) as unknown as ZonePlayState;
const listens = (): string[] =>
  sent
    .filter((s) => s.listen_type !== "playing_now")
    .flatMap((s) => s.payload.map((l) => `${s.listen_type} ${l.track_metadata.track_name}`));
const pass = (secs: number): Promise<unknown> => vi.advanceTimersByTimeAsync(secs * 1000);

beforeEach(async () => {
  sent = [];
  up = true;
  on = true;
  vi.useFakeTimers({ now: Date.UTC(2026, 0, 1, 20) });
  vi.resetModules();
  ({ scrobbler } = await import("./scrobbler"));
});
afterEach(() => {
  scrobbler.reset();
  vi.useRealTimers();
});

describe("what ListenBrainz is told", () => {
  it("is one listen a track, once half of it has played, however long it goes on", async () => {
    const began = Math.floor(Date.now() / 1000);
    scrobbler.onPlayState(playing("Song"));
    await pass(95);
    expect(listens()).toEqual([]);
    await pass(10);
    expect(listens()).toEqual(["single Song"]);
    expect(sent.find((s) => s.listen_type === "single")?.payload[0].listened_at).toBe(began);
    await pass(90);
    scrobbler.onPlayState(playing("Song"));
    await pass(30);
    expect(listens()).toEqual(["single Song"]);
  });

  it("counts the time it played, never the time it was paused", async () => {
    scrobbler.onPlayState(playing("Song"));
    await pass(60);
    scrobbler.onPlayState(playing("Song", {}, "pause"));
    await pass(600);
    expect(listens()).toEqual([]);
    scrobbler.onPlayState(playing("Song"));
    await pass(35);
    expect(listens()).toEqual([]);
    await pass(10);
    expect(listens()).toEqual(["single Song"]);
  });

  it("is nothing for radio, a source that names no artist, or with ListenBrainz off", async () => {
    scrobbler.onPlayState(playing("News", { class: "stream.radio", station: "Radio" }));
    await pass(1_000);
    scrobbler.onPlayState(playing("Side A", { artist: null }));
    await pass(1_000);
    on = false;
    scrobbler.onPlayState(playing("Song"));
    await pass(1_000);
    expect(sent).toEqual([]);
  });

  it("is a second listen for a track that plays again on repeat", async () => {
    scrobbler.onPlayState(playing("Song"));
    await pass(200);
    scrobbler.playedAgain();
    await pass(95);
    expect(listens()).toEqual(["single Song"]);
    await pass(10);
    expect(listens()).toEqual(["single Song", "single Song"]);
  });

  it("is told of a listen it missed after the next one it hears, once", async () => {
    up = false;
    scrobbler.onPlayState(playing("Missed"));
    await pass(105);
    up = true;
    scrobbler.onPlayState(playing("Heard"));
    await pass(105);
    expect(listens()).toEqual(["single Heard", "import Missed"]);
    scrobbler.onPlayState(playing("Another"));
    await pass(105);
    expect(listens()).toEqual(["single Heard", "import Missed", "single Another"]);
  });
});
