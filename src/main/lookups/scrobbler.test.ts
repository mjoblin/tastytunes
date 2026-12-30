import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ZonePlayState } from "@shared/smoip";

// What ListenBrainz is told: a listen once half a track (or four minutes) has really played, once
// however long it goes on, never radio, and one it couldn't be told of when it next answers.
interface Sent {
  listen_type: "single" | "import" | "playing_now";
  payload: Array<{
    listened_at?: number;
    track_metadata: { track_name: string; additional_info?: { duration_ms?: number } };
  }>;
}
let sent: Sent[] = [];
let up = true;
let on = true;
/** ListenBrainz's answer to a listen it refuses, null when it takes them. */
let refuses: string | null = null;
/** The song whose listen it takes for a bad one, with every listen sent beside it. */
let bad: string | null = null;
vi.mock("../netlog", () => ({
  loggedFetch: (_service: string, _url: string, init: RequestInit) => {
    if (!up) return Promise.reject(new TypeError("fetch failed"));
    const said = JSON.parse(init.body as string) as Sent;
    sent.push(said);
    if (said.payload.some((l) => l.track_metadata.track_name === bad))
      return Promise.resolve(new Response(JSON.stringify({ code: 400 }), { status: 400 }));
    return Promise.resolve(
      refuses
        ? new Response(JSON.stringify({ code: 401, error: refuses }), { status: 401 })
        : new Response("{}", { status: 200 }),
    );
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

const waitingFile = (): string => join(app.getPath("userData"), "listenbrainz-waiting.json");
/** The app quit and started again: nothing it held in memory is left. */
const startAgain = async (): Promise<void> => {
  scrobbler.reset();
  vi.resetModules();
  ({ scrobbler } = await import("./scrobbler"));
  sent = [];
};

beforeEach(async () => {
  rmSync(waitingFile(), { force: true });
  sent = [];
  up = true;
  on = true;
  refuses = null;
  bad = null;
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

  it("is a song played whole, whatever length came with its title before its own", async () => {
    // the title first, with the last track's nine minutes or no length, and its own a moment later
    for (const [title, first] of [
      ["Behind a long one", 540],
      ["With none", null],
    ] as const) {
      scrobbler.onPlayState(playing(title, { duration: first }));
      await pass(1);
      scrobbler.onPlayState(playing(title));
      await pass(199);
    }
    expect(listens()).toEqual(["single Behind a long one", "single With none"]);
    expect(
      sent
        .filter((s) => s.listen_type === "single")
        .map((s) => s.payload[0].track_metadata.additional_info?.duration_ms),
    ).toEqual([200_000, 200_000]);
  });

  it("stays one listen as it was sent when a length comes after it", async () => {
    scrobbler.onPlayState(playing("Song"));
    await pass(105);
    expect(listens()).toEqual(["single Song"]);
    scrobbler.onPlayState(playing("Song", { duration: 400 }));
    await pass(250);
    expect(listens()).toEqual(["single Song"]);
  });

  it("keeps a song's length through a push that names none", async () => {
    scrobbler.onPlayState(playing("Song"));
    await pass(50);
    scrobbler.onPlayState(playing("Song", { duration: null }));
    await pass(55);
    expect(listens()).toEqual(["single Song"]);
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

/** Played while ListenBrainz is out of reach, so each waits. */
const missed = async (titles: string[]): Promise<void> => {
  up = false;
  for (const title of titles) {
    scrobbler.onPlayState(playing(title));
    await pass(110);
  }
  up = true;
  sent = [];
};

describe("a listen that couldn't be sent", () => {
  it("outlasts the app: sent as it next starts, with the time it was heard, and once", async () => {
    const began = Math.floor(Date.now() / 1000);
    await missed(["One", "Two"]);
    await startAgain();
    scrobbler.sendWaiting();
    await pass(20);
    expect(listens()).toEqual(["import One", "import Two"]);
    expect(sent[0].payload[0].listened_at).toBe(began);
    await startAgain();
    scrobbler.sendWaiting();
    await pass(20);
    expect(sent).toEqual([]);
  });

  it("goes with the next one heard, or in a while with nothing playing", async () => {
    await missed(["One"]);
    scrobbler.pause();
    await pass(11 * 60);
    expect(listens()).toEqual(["import One"]);
    await missed(["Two"]);
    scrobbler.onPlayState(playing("Heard"));
    await pass(120);
    expect(listens()).toEqual(["single Heard", "import Two"]);
  });

  it("waits while the account is refused, and while listens aren't sent", async () => {
    refuses = "Invalid authorization token.";
    scrobbler.onPlayState(playing("Song"));
    await pass(110);
    refuses = null;
    on = false;
    await startAgain();
    scrobbler.sendWaiting();
    await pass(20);
    expect(sent).toEqual([]);
    on = true;
    scrobbler.sendWaiting();
    await pass(20);
    expect(listens()).toEqual(["import Song"]);
  });

  it("is kept to the newest thousand, a row that isn't one left out", async () => {
    const row = (n: number): object => ({
      listened_at: n,
      track_metadata: { artist_name: "Band", track_name: `Song ${n}` },
    });
    const rows = Array.from({ length: 1000 }, (_, n) => row(n));
    writeFileSync(waitingFile(), JSON.stringify({ listens: [{ listened_at: "no" }, ...rows] }));
    await startAgain();
    await missed(["Newest"]);
    const kept = (
      JSON.parse(readFileSync(waitingFile(), "utf8")) as { listens: Array<{ listened_at: number }> }
    ).listens;
    expect(kept).toHaveLength(1000);
    expect(kept[0].listened_at).toBe(1);
  });
});

describe("a listen ListenBrainz won't take", () => {
  /** The songs of the listens it took. */
  const taken = (): string[] =>
    sent
      .filter((s) => s.listen_type !== "playing_now")
      .map((s) => s.payload.map((l) => l.track_metadata.track_name))
      .filter((names) => !names.includes(bad ?? ""))
      .flat();

  it("is let go, and those that waited with it all land", async () => {
    await missed(["One", "Two", "Bad", "Three", "Four"]);
    bad = "Bad";
    scrobbler.onPlayState(playing("Heard"));
    await pass(120);
    expect(taken()).toEqual(["Heard", "One", "Two", "Three", "Four"]);
    sent = [];
    scrobbler.onPlayState(playing("Another"));
    await pass(120);
    expect(listens()).toEqual(["single Another"]);
  });

  it("is an answer all the same: those that waited are sent after it", async () => {
    await missed(["One", "Two"]);
    bad = "Bad";
    scrobbler.onPlayState(playing("Bad"));
    await pass(120);
    expect(taken()).toEqual(["One", "Two"]);
    sent = [];
    scrobbler.onPlayState(playing("Another"));
    await pass(120);
    expect(listens()).toEqual(["single Another"]);
  });
});

describe("an account whose email isn't verified", () => {
  const UNVERIFIED =
    "The listens were rejected because your MetaBrainz account does not have a verified email address. Please check your inbox for a verification email.";

  it("is said from the first refusal until a listen is taken, those refused then sent", async () => {
    const said: boolean[] = [];
    scrobbler.onEmailNeeded((needed) => said.push(needed));
    refuses = UNVERIFIED;
    scrobbler.onPlayState(playing("Song"));
    await pass(1);
    expect(scrobbler.emailNeeded()).toBe(true);
    await pass(110);
    expect(said).toEqual([true]);
    refuses = null;
    sent = [];
    scrobbler.onPlayState(playing("Another"));
    await pass(110);
    expect(said).toEqual([true, false]);
    expect(scrobbler.emailNeeded()).toBe(false);
    expect(listens()).toEqual(["single Another", "import Song"]);
  });

  it("is never said of another refusal, or of ListenBrainz being out of reach", async () => {
    refuses = "Invalid authorization token.";
    scrobbler.onPlayState(playing("Song"));
    await pass(1);
    up = false;
    scrobbler.onPlayState(playing("Another"));
    await pass(1);
    expect(scrobbler.emailNeeded()).toBe(false);
  });

  it("is forgotten with the token it was said of", async () => {
    refuses = UNVERIFIED;
    scrobbler.onPlayState(playing("Song"));
    await pass(1);
    scrobbler.forgetEmailNeeded();
    expect(scrobbler.emailNeeded()).toBe(false);
  });
});
