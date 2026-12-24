import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StreamerCommand } from "@shared/ipc";
import type { ZoneNowPlaying, ZonePlayState } from "@shared/smoip";
import { HELLO_MS, NowPlayingBridge, type StreamerView } from "./nowPlayingBridge";
import { spawnHelper } from "./nowPlayingLink";
import { HOLD_MS, PENDING_MS } from "./nowPlayingRules";

const FAKE = join(__dirname, "__fixtures__", "fakeNowPlayingHelper.mjs");
const CONTROLS: ZoneNowPlaying = {
  controls: ["play_pause", "track_next", "track_previous", "seek"],
} as unknown as ZoneNowPlaying;
const playing = (over: Record<string, unknown> = {}, state = "play"): ZonePlayState =>
  ({
    state,
    queue_id: 7,
    metadata: {
      class: "md.track",
      source: "MEDIA_PLAYER",
      title: "Song",
      artist: "Band",
      album: "LP",
      duration: 240,
      art_url: null,
      ...over,
    },
  }) as unknown as ZonePlayState;

/** Another app's play, or a streaming service's: no queue. */
const other = (source: string, title: string | null, state = "play"): ZonePlayState => ({
  ...playing({ source, title }, state),
  queue_id: null,
});

let bridge: NowPlayingBridge | null = null;
afterEach(() => {
  bridge?.stop();
  bridge = null;
});

function rig(opts: {
  hello?: string;
  then?: string;
  on?: string;
  quiet?: boolean;
  die?: string;
  exit?: number;
  view?: Partial<StreamerView>;
  external?: boolean;
  claimDemo?: boolean;
  waits?: boolean;
  artFile?: (url: string) => Promise<string | null>;
}) {
  const clock = { offset: 0 };
  /** Where the keys go, as app/mediaKeys reads it each time the bridge says it changed. */
  const routes: string[] = [];
  const record = join(mkdtempSync(join(tmpdir(), "tt-np-")), "lines");
  const view: StreamerView = {
    connected: true,
    powerOn: true,
    demo: false,
    playState: playing(),
    nowPlaying: CONTROLS,
    position: 10,
    ...opts.view,
  };
  const fired: StreamerCommand[] = [];
  const logs: string[] = [];
  const counted: string[] = [];
  const args = [FAKE, "--record", record];
  if (opts.hello) args.push("--hello", opts.hello);
  if (opts.then) args.push("--then", opts.then);
  if (opts.on) args.push("--on", opts.on);
  if (opts.quiet) args.push("--quiet");
  if (opts.die) args.push("--die", opts.die);
  if (opts.exit != null) args.push("--exit", String(opts.exit));
  const made: NowPlayingBridge = new NowPlayingBridge({
    helper: spawnHelper(process.execPath, args),
    view: () => view,
    claimExternal: () => opts.external ?? false,
    claimDemo: opts.claimDemo,
    waitsForMusicAsked: opts.waits,
    fire: (c) => fired.push(c),
    activate: () => logs.push("activated"),
    artFile: opts.artFile ?? (() => Promise.resolve(null)),
    fallbackArt: "/icon.png",
    log: (t, c) => (c ? counted : logs).push(t),
    now: () => Date.now() + clock.offset,
    routeChanged: () => routes.push(made.gaveUp ? "given up" : made.running ? "up" : "down"),
  });
  bridge = made;
  const lines = (): Array<Record<string, unknown>> =>
    existsSync(record)
      ? readFileSync(record, "utf8")
          .trim()
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l) as Record<string, unknown>)
      : [];
  return { bridge: made, view, fired, logs, counted, lines, clock, args, routes };
}

/** A claim made: the first info is in. */
async function claimed(r: ReturnType<typeof rig>) {
  r.bridge.start();
  await vi.waitFor(() => expect(r.lines().length).toBe(1), { timeout: 5_000 });
}

/** The helper is up, nothing claimed yet. */
async function up(r: ReturnType<typeof rig>) {
  r.bridge.start();
  await vi.waitFor(() => expect(r.logs).toContain("the helper is up"), { timeout: 5_000 });
}

/** The claims made so far, as the log says them (written as each is made). */
const claims = (r: ReturnType<typeof rig>) =>
  r.logs.filter((l) => l.startsWith("claimed Now Playing"));

describe("the Now Playing bridge", () => {
  it("claims a queue play once the helper says hello, with what a reader sees", async () => {
    const r = rig({});
    r.bridge.start();
    await vi.waitFor(() => expect(r.lines().length).toBe(1), { timeout: 5_000 });
    expect(r.lines()[0]).toMatchObject({
      t: "info",
      title: "Song",
      artist: "Band",
      album: "LP",
      duration: 240,
      elapsed: 10,
      playing: true,
      live: false,
      art: "/icon.png",
      can: { toggle: true, next: true, previous: true, seek: true, stop: false },
    });
    // nothing changed: nothing sent again
    r.bridge.update();
    r.bridge.update();
    expect(r.lines().length).toBe(1);
  });

  it("refuses a helper that doesn't speak its protocol", async () => {
    const r = rig({ hello: "hello something-else 9" });
    r.bridge.start();
    await vi.waitFor(() => expect(r.logs.join(" ")).toContain("not one this app speaks to"), {
      timeout: 5_000,
    });
    expect(r.bridge.running).toBe(false);
    expect(r.lines()).toEqual([]);
  });

  it("turns a key press into the play button's toggle", async () => {
    const r = rig({ then: "cmd toggle" });
    r.bridge.start();
    await vi.waitFor(() => expect(r.fired).toEqual([{ type: "togglePlayback" }]), {
      timeout: 5_000,
    });
  });

  it("sends one pause however many the system says at once, and a press after another as its own", async () => {
    const r = rig({
      then: ["pause", "pause", "pause", "next", "toggle", "toggle", "pause"]
        .map((c) => `cmd ${c}`)
        .join("\n"),
    });
    r.bridge.start();
    // the streamer hasn't answered yet: its state still reads play throughout
    await vi.waitFor(
      () =>
        expect(r.fired.map((c) => c.type)).toEqual([
          "pause",
          "nextTrack",
          "togglePlayback",
          "togglePlayback",
          "pause",
        ]),
      { timeout: 5_000 },
    );
  });

  it("lets go at once on standby", async () => {
    const r = rig({});
    r.bridge.start();
    await vi.waitFor(() => expect(r.lines().length).toBe(1), { timeout: 5_000 });
    r.view.powerOn = false;
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toEqual({ t: "release" }), { timeout: 5_000 });
  });

  it("leaves another app's play alone, even with a preset recalled over it, and claims the play the recall starts", async () => {
    const r = rig({ view: { playState: other("TIDAL", "Song") } });
    await up(r);
    r.bridge.update();
    expect(claims(r)).toEqual([]);
    // what played as the recall went out is not the recall's play
    r.bridge.recalled();
    r.view.position = 30;
    r.bridge.update();
    expect(claims(r)).toEqual([]);
    r.view.playState = other("TIDAL", "Mix Track");
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines()[0]).toMatchObject({ t: "info", title: "Mix Track" }), {
      timeout: 5_000,
    });
    expect(claims(r)).toEqual(["claimed Now Playing (external on TIDAL)"]);
  });

  it.each([
    ["on its own source, over a paused album", "TIDAL", "pause"],
    ["on the album's source, over a playing album", "MEDIA_PLAYER", "play"],
  ])("claims the play a preset recalled here starts %s", async (_, source, albumState) => {
    const r = rig({ view: { playState: playing({}, albumState) } });
    // the album is the streamer's own queue, claimed as such
    await claimed(r);
    r.bridge.recalled();
    // the recall's first moment names nothing; then the preset's play, another app's by kind
    r.view.playState = other(source, null, "connecting");
    r.bridge.update();
    r.view.playState = other(source, "Mix Track");
    r.bridge.update();
    await vi.waitFor(
      () => expect(r.lines().at(-1)).toMatchObject({ t: "info", title: "Mix Track" }),
      { timeout: 5_000 },
    );
  });

  it("leaves a phone's AirPlay alone through a recall, and claims the recall's own play when it comes", async () => {
    const r = rig({ view: { playState: other("AIRPLAY", "Phone Song") } });
    await up(r);
    r.bridge.recalled();
    r.view.position = 30;
    r.bridge.update();
    expect(claims(r)).toEqual([]);
    r.view.playState = other("TIDAL", "Mix Track");
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines()[0]).toMatchObject({ t: "info", title: "Mix Track" }), {
      timeout: 5_000,
    });
  });

  it("claims the play of a preset recalled a second time, never another app's in between", async () => {
    const r = rig({ view: { playState: playing({}, "pause") } });
    await claimed(r);
    r.bridge.recalled();
    r.view.playState = other("TIDAL", "Mix Track");
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toMatchObject({ title: "Mix Track" }), {
      timeout: 5_000,
    });
    // a phone takes over: another app's play, let go
    r.view.playState = other("AIRPLAY", "Phone Song");
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toEqual({ t: "release" }), { timeout: 5_000 });
    // the same preset again: not the phone's play, but the one it starts
    const made = claims(r).length;
    r.bridge.recalled();
    r.bridge.update();
    expect(claims(r).length).toBe(made);
    r.view.playState = other("TIDAL", "Mix Track");
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toMatchObject({ title: "Mix Track" }), {
      timeout: 5_000,
    });
    expect(claims(r).at(-1)).toBe("claimed Now Playing (external on TIDAL)");
  });

  it("claims nothing for a recall that came to nothing, once its wait is over", async () => {
    const r = rig({ view: { playState: other("AIRPLAY", "Phone Song") } });
    await up(r);
    r.bridge.recalled();
    r.clock.offset = PENDING_MS + 1;
    r.view.playState = other("AIRPLAY", "Another Phone Song");
    r.bridge.update();
    expect(claims(r)).toEqual([]);
  });

  it("claims a preset recalled from standby when its play comes, never on the pause a wake re-announces", async () => {
    const r = rig({
      view: {
        powerOn: false,
        playState: { state: "not_ready" } as unknown as ZonePlayState,
        nowPlaying: { controls: [] } as unknown as ZoneNowPlaying,
      },
    });
    await up(r);
    // noted before the wake re-announces what the streamer held (frames that come late)
    r.bridge.recalled();
    r.view.powerOn = true;
    r.view.playState = playing({ title: null }, "stop");
    r.bridge.update();
    r.view.playState = playing({}, "pause");
    r.view.nowPlaying = CONTROLS;
    r.bridge.update();
    // the held album is the streamer's own queue, claimed as such
    await vi.waitFor(() => expect(r.lines()[0]).toMatchObject({ title: "Song", playing: false }), {
      timeout: 5_000,
    });
    r.view.playState = other("TIDAL", "Mix Track");
    r.bridge.update();
    await vi.waitFor(
      () => expect(r.lines().at(-1)).toMatchObject({ title: "Mix Track", playing: true }),
      { timeout: 5_000 },
    );
  });

  it("claims another app's play at once when the preset recalled over it is the one playing", async () => {
    const r = rig({ view: { playState: other("TIDAL", "Mix Track") } });
    await up(r);
    r.bridge.update();
    expect(claims(r)).toEqual([]);
    // the caller saw the preset lit: the play there is the preset's own
    r.bridge.recalled(true);
    await vi.waitFor(() => expect(r.lines()[0]).toMatchObject({ t: "info", title: "Mix Track" }), {
      timeout: 5_000,
    });
    expect(claims(r)).toEqual(["claimed Now Playing (external on TIDAL)"]);
  });

  it("claims a preset recalled from standby over a held station that the wake brings back after the recall went out", async () => {
    const station = (state: string) =>
      ({
        state,
        queue_id: null,
        metadata: { class: "md.radio.airable", station: "FIP", radio_id: 42, source: "IR" },
      }) as unknown as ZonePlayState;
    const r = rig({
      view: {
        powerOn: false,
        playState: { state: "not_ready" } as unknown as ZonePlayState,
        nowPlaying: { controls: [] } as unknown as ZoneNowPlaying,
      },
    });
    await up(r);
    r.bridge.recalled();
    // the wake: the held station, the radio class alone, then connecting, then playing on its own
    r.view.powerOn = true;
    r.view.playState = {
      state: "ready",
      metadata: { class: "md.radio" },
    } as unknown as ZonePlayState;
    r.bridge.update();
    r.view.playState = station("connecting");
    r.bridge.update();
    r.view.playState = station("play");
    r.view.nowPlaying = { controls: ["play_pause"] } as unknown as ZoneNowPlaying;
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toMatchObject({ title: "FIP", live: true }), {
      timeout: 5_000,
    });
    // the recall lands: connecting with no words, then the preset's play
    r.view.playState = other("TIDAL", null, "connecting");
    r.view.nowPlaying = { controls: [] } as unknown as ZoneNowPlaying;
    r.bridge.update();
    r.view.playState = other("TIDAL", "Mix Track");
    r.view.nowPlaying = CONTROLS;
    r.bridge.update();
    await vi.waitFor(
      () => expect(r.lines().at(-1)).toMatchObject({ title: "Mix Track", playing: true }),
      { timeout: 5_000 },
    );
    expect(claims(r).at(-1)).toBe("claimed Now Playing (external on TIDAL)");
  });

  it("shows radio as live, with no length and no skipping", async () => {
    const r = rig({
      view: {
        playState: {
          state: "play",
          queue_id: null,
          metadata: { class: "stream.radio", station: "FIP", title: "A Song", source: "IR" },
        } as unknown as ZonePlayState,
        nowPlaying: { controls: ["play_pause", "stop"] } as unknown as ZoneNowPlaying,
      },
    });
    r.bridge.start();
    await vi.waitFor(() => expect(r.lines().length).toBe(1), { timeout: 5_000 });
    expect(r.lines()[0]).toMatchObject({
      title: "A Song",
      artist: "FIP",
      live: true,
      can: { next: false, seek: false, stop: true },
    });
    expect(r.lines()[0]).not.toHaveProperty("duration");
  });

  it("shows a station's own line between songs under its name, never the last song's artist", async () => {
    const line = "The Hits Hawkes Bay - All the Hits from the 90s 'til Now";
    const r = rig({
      view: {
        playState: {
          state: "play",
          queue_id: null,
          metadata: {
            class: "stream.radio",
            station: "The Hits",
            title: line,
            artist: "Post Malone feat. Morgan Wallen",
            source: "IR",
          },
        } as unknown as ZonePlayState,
        nowPlaying: { controls: ["play_pause", "stop"] } as unknown as ZoneNowPlaying,
      },
    });
    r.bridge.start();
    await vi.waitFor(() => expect(r.lines().length).toBe(1), { timeout: 5_000 });
    expect(r.lines()[0]).toMatchObject({ title: "The Hits", artist: line, live: true });
  });

  it("keeps a station it claimed through the stop a toggle makes, shown paused, and resumes it", async () => {
    const station = (state: string) =>
      ({
        state,
        queue_id: null,
        metadata: { class: "md.radio.airable", station: "FIP", title: "A Song", source: "IR" },
      }) as unknown as ZonePlayState;
    const r = rig({
      view: {
        playState: station("play"),
        nowPlaying: { controls: ["play_pause"] } as unknown as ZoneNowPlaying,
      },
    });
    r.bridge.start();
    await vi.waitFor(() => expect(r.lines().length).toBe(1), { timeout: 5_000 });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      // the toggle: the station stops, its source kept, play and play_pause still offered
      r.view.playState = station("stop");
      r.view.nowPlaying = { controls: ["play", "play_pause"] } as unknown as ZoneNowPlaying;
      r.bridge.update();
      vi.advanceTimersByTime(HOLD_MS + 1_000);
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(
      () => expect(r.lines().at(-1)).toMatchObject({ title: "A Song", playing: false }),
      {
        timeout: 5_000,
      },
    );
    expect(r.lines()).not.toContainEqual({ t: "release" });
    // the toggle back: connecting with no controls, then playing again
    r.view.playState = station("connecting");
    r.view.nowPlaying = { controls: [] } as unknown as ZoneNowPlaying;
    r.bridge.update();
    r.view.playState = station("play");
    r.view.nowPlaying = { controls: ["play_pause"] } as unknown as ZoneNowPlaying;
    r.bridge.update();
    await vi.waitFor(
      () => expect(r.lines().at(-1)).toMatchObject({ title: "A Song", playing: true }),
      {
        timeout: 5_000,
      },
    );
    expect(r.lines()).not.toContainEqual({ t: "release" });
  });

  it("claims a stopped station again after a reconnect, and forgets it on a switch of streamer", async () => {
    const station = (state: string) =>
      ({
        state,
        queue_id: null,
        metadata: { class: "md.radio.airable", station: "FIP", title: "A Song", source: "IR" },
      }) as unknown as ZonePlayState;
    const stopped = { controls: ["play", "play_pause"] } as unknown as ZoneNowPlaying;
    const r = rig({
      view: {
        playState: station("play"),
        nowPlaying: { controls: ["play_pause"] } as unknown as ZoneNowPlaying,
      },
    });
    r.bridge.start();
    await vi.waitFor(() => expect(r.lines().length).toBe(1), { timeout: 5_000 });
    r.view.playState = station("stop");
    r.view.nowPlaying = stopped;
    r.bridge.update();
    // the Mac sleeps: the connection goes, the claim with it
    r.view.connected = false;
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toEqual({ t: "release" }), { timeout: 5_000 });
    // the reconnect: the same station, still stopped, is claimed again once the streamer has said so
    r.view.connected = true;
    r.bridge.connected();
    r.bridge.heardFrom("playState");
    r.bridge.heardFrom("power");
    await vi.waitFor(
      () => expect(r.lines().at(-1)).toMatchObject({ title: "A Song", playing: false }),
      {
        timeout: 5_000,
      },
    );
    // a switch of streamer forgets it
    r.view.connected = false;
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toEqual({ t: "release" }), { timeout: 5_000 });
    r.bridge.forgetRecall();
    r.view.connected = true;
    r.bridge.connected();
    r.bridge.heardFrom("playState");
    r.bridge.heardFrom("power");
    await new Promise((res) => setTimeout(res, 300));
    expect(r.lines().at(-1)).toEqual({ t: "release" });
  });

  it("gives up on a helper that ends before its hello, says why, and hands the keys back", async () => {
    const r = rig({ die: "error: Windows' media controls aren't available here (0x80040154)" });
    r.bridge.start();
    await vi.waitFor(() => expect(r.routes).toEqual(["given up"]), { timeout: 5_000 });
    expect(r.bridge.gaveUp).toBe(true);
    expect(r.logs.join(" ")).toContain("ended before its hello (2: error: Windows' media controls");
    // not started again until the setting is turned off and on
    r.bridge.start();
    expect(r.bridge.running).toBe(false);
    r.bridge.stop();
    expect(r.bridge.gaveUp).toBe(false);
  });

  it("holds a claim through a lagging title without blanking the tile, and only for a while", async () => {
    const r = rig({});
    r.bridge.start();
    await vi.waitFor(() => expect(r.lines().length).toBe(1), { timeout: 5_000 });
    r.view.playState = playing({ title: null });
    r.bridge.update();
    expect(r.lines().length).toBe(1);
    r.clock.offset = HOLD_MS;
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toEqual({ t: "release" }), { timeout: 5_000 });
  });

  it("lets go at the hold's check even when the timer fires before the clock says it's time", async () => {
    const r = rig({});
    r.bridge.start();
    await vi.waitFor(() => expect(r.lines().length).toBe(1), { timeout: 5_000 });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      r.view.playState = playing({ title: null });
      r.bridge.update();
      // a busy main process: the callback reads a little less wall time than its delay
      r.clock.offset = -50;
      vi.advanceTimersByTime(HOLD_MS);
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(r.lines().at(-1)).toEqual({ t: "release" }), { timeout: 5_000 });
    expect(r.logs.join(" ")).toContain("let go of Now Playing");
  });

  it("lets go when the streamer moves to an input with nothing to steer", async () => {
    const r = rig({});
    r.bridge.start();
    await vi.waitFor(() => expect(r.lines().length).toBe(1), { timeout: 5_000 });
    r.view.playState = playing({ title: null, source: "AIRPLAY", class: null }, "ready");
    r.view.nowPlaying = { controls: [] } as unknown as ZoneNowPlaying;
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toEqual({ t: "release" }), { timeout: 5_000 });
  });

  it("never claims a preset for an input, even one recalled here", async () => {
    const r = rig({
      view: {
        playState: playing({ title: null, source: "ANALOG", class: null }),
        nowPlaying: { controls: [] } as unknown as ZoneNowPlaying,
      },
    });
    r.bridge.start();
    await vi.waitFor(() => expect(r.logs).toContain("the helper is up"), { timeout: 5_000 });
    r.bridge.recalled();
    r.bridge.update();
    expect(r.lines()).toEqual([]);
  });

  it("waits a moment for a new track's sleeve rather than showing the icon first", async () => {
    const r = rig({
      view: { playState: playing({ art_url: "http://h/a.jpg" }) },
      artFile: () => new Promise((done) => setTimeout(() => done("/sleeve.jpg"), 150)),
    });
    r.bridge.start();
    await vi.waitFor(() => expect(r.lines().length).toBe(1), { timeout: 5_000 });
    expect(r.lines()[0]).toMatchObject({ art: "/sleeve.jpg" });
  });

  it("shows a track without its sleeve when the picture can't be had", async () => {
    const r = rig({
      view: { playState: playing({ art_url: "http://h/a.jpg" }) },
      artFile: () => Promise.reject(new Error("timed out")),
    });
    r.bridge.start();
    await vi.waitFor(() => expect(r.lines().length).toBe(1), { timeout: 5_000 });
    expect(r.lines()[0]).toMatchObject({ art: "/icon.png" });
  });

  it("claims a disc as the streamer's own play, its track named by now_playing", async () => {
    const r = rig({
      view: {
        playState: {
          state: "play",
          queue_id: null,
          metadata: {
            class: "md.track.cd",
            source: "CD",
            title: "Tracks: 10 Length: 37:39",
            artist: "Band",
            album: "LP",
            duration: 200,
          },
        } as unknown as ZonePlayState,
        nowPlaying: {
          controls: ["play_pause", "track_next", "track_previous", "seek"],
          display: { class: "digital.cd", line1: "Side One", line2: "Band", line3: "LP" },
        } as unknown as ZoneNowPlaying,
      },
    });
    await claimed(r);
    expect(r.lines()[0]).toMatchObject({ title: "Side One", artist: "Band", album: "LP" });
    expect(r.logs.join(" ")).toContain("claimed Now Playing (queue on CD)");
  });

  it("keeps the tile playing, with its buttons, through a skip's buffering", async () => {
    const r = rig({});
    await claimed(r);
    r.view.playState = playing({ title: "Next" }, "buffering");
    r.view.nowPlaying = { controls: ["play_pause"] } as unknown as ZoneNowPlaying;
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().length).toBe(2), { timeout: 5_000 });
    expect(r.lines()[1]).toMatchObject({
      title: "Next",
      playing: true,
      can: { toggle: true, next: true, previous: true, seek: true },
    });
    // a pause is shown as one
    r.view.playState = playing({ title: "Next" }, "pause");
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toMatchObject({ playing: false }), {
      timeout: 5_000,
    });
    expect(r.lines().at(-1)).toMatchObject({ can: { next: false, seek: false } });
  });

  it("claims nothing on a new connection until the streamer has said what plays and whether it is on", async () => {
    const r = rig({});
    await claimed(r);
    r.view.connected = false;
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toEqual({ t: "release" }), { timeout: 5_000 });
    // the socket's own reconnect: the cache still holds what played before the drop
    r.view.connected = true;
    r.bridge.connected();
    r.bridge.heardFrom("playState");
    r.bridge.update();
    expect(r.lines().length).toBe(2);
    r.bridge.heardFrom("power");
    await vi.waitFor(() => expect(r.lines().at(-1)).toMatchObject({ t: "info" }), {
      timeout: 5_000,
    });
  });

  it("starts a helper slow to say hello again, on the restart ladder, rather than giving up", async () => {
    const r = rig({ quiet: true });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      r.bridge.start();
      // the next start says hello
      r.args.splice(r.args.indexOf("--quiet"), 1);
      vi.advanceTimersByTime(HELLO_MS);
      vi.advanceTimersByTime(1_000);
    } finally {
      vi.useRealTimers();
    }
    await vi.waitFor(() => expect(r.logs).toContain("the helper is up"), { timeout: 5_000 });
    expect(r.logs).toContain("the helper didn't say hello in time: starting it again");
    // the keys kept their old route through the slow start, and the hello takes them
    expect(r.routes).toEqual(["up"]);
    expect(r.bridge.gaveUp).toBe(false);
  });

  it("says where the keys go: up at its hello, down when it exits, up again at the restart's hello", async () => {
    const r = rig({ exit: 300 });
    await up(r);
    expect(r.routes).toEqual(["up"]);
    // the next start stays up
    r.args.splice(r.args.indexOf("--exit"), 2);
    await vi.waitFor(() => expect(r.routes).toEqual(["up", "down"]), { timeout: 5_000 });
    expect(r.logs).toContain("the helper exited (1)");
    expect(r.bridge.running).toBe(false);
    await vi.waitFor(() => expect(r.routes).toEqual(["up", "down", "up"]), { timeout: 5_000 });
    expect(r.bridge.running).toBe(true);
  });

  it("keeps a restart's wait when started again while the helper is down", () => {
    const r = rig({ quiet: true });
    const late = () =>
      r.logs.filter((l) => l === "the helper didn't say hello in time: starting it again").length;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      r.bridge.start();
      vi.advanceTimersByTime(HELLO_MS);
      expect(late()).toBe(1);
      // asked again inside the ladder's first second: the restart keeps its time
      r.bridge.start();
      vi.advanceTimersByTime(HELLO_MS);
      expect(late()).toBe(1);
      vi.advanceTimersByTime(1_000);
      expect(late()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
    expect(r.routes).toEqual([]);
  });

  it("starts a new track at play_state's position, not the last track's, and follows the push again once it moves", async () => {
    const r = rig({});
    await claimed(r);
    r.view.position = 238;
    r.view.playState = { ...playing({ title: "Next" }), position: 0 };
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().length).toBe(2), { timeout: 5_000 });
    expect(r.lines()[1]).toMatchObject({ title: "Next", elapsed: 0 });
    r.view.position = 30;
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toMatchObject({ elapsed: 30 }), {
      timeout: 5_000,
    });
  });

  it("sends nothing for a key that comes after letting go", async () => {
    const r = rig({ then: "cmd pause", on: "release" });
    await claimed(r);
    r.view.powerOn = false;
    r.bridge.update();
    await vi.waitFor(
      () => expect(r.logs).toContain("pause from the system: not claimed, nothing sent"),
      {
        timeout: 5_000,
      },
    );
    expect(r.fired).toEqual([]);
  });

  it("logs the helper's own lines, at most one a second", async () => {
    const r = rig({ then: "log error The parameter is incorrect.\nlog error again" });
    await claimed(r);
    await vi.waitFor(
      () => expect(r.counted).toEqual(["the helper says: error The parameter is incorrect."]),
      { timeout: 5_000 },
    );
  });

  it("claims nothing playing at the opening where that takes the headphones, until it is asked for music", async () => {
    const r = rig({ waits: true });
    await up(r);
    r.bridge.update();
    await new Promise((res) => setTimeout(res, 300));
    expect(r.lines()).toEqual([]);
    r.bridge.musicAsked();
    await vi.waitFor(() => expect(r.lines().at(-1)).toMatchObject({ playing: true }), {
      timeout: 5_000,
    });
    // asked once, the next play is claimed whoever starts it
    r.view.playState = playing({}, "pause");
    r.bridge.update();
    r.view.playState = playing({ title: "Next" });
    r.bridge.update();
    await vi.waitFor(
      () => expect(r.lines().at(-1)).toMatchObject({ title: "Next", playing: true }),
      { timeout: 5_000 },
    );
  });

  it("claims a paused play at the opening, and lets go when it is resumed from elsewhere", async () => {
    const r = rig({ waits: true, view: { playState: playing({}, "pause") } });
    await claimed(r);
    expect(r.lines()[0]).toMatchObject({ t: "info", playing: false });
    r.view.playState = playing();
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toEqual({ t: "release" }), { timeout: 5_000 });
    expect(r.lines().some((l) => l["playing"] === true)).toBe(false);
  });

  it("shows playing when the key resumes a play claimed paused at the opening", async () => {
    const r = rig({ waits: true, view: { playState: playing({}, "pause") } });
    await claimed(r);
    r.bridge.musicAsked();
    r.view.playState = playing();
    r.bridge.update();
    await vi.waitFor(() => expect(r.lines().at(-1)).toMatchObject({ playing: true }), {
      timeout: 5_000,
    });
  });

  it("waits to be asked again after the computer slept, but not after a dropped connection", async () => {
    const r = rig({ waits: true });
    await up(r);
    r.bridge.musicAsked();
    const drop = async () => {
      await vi.waitFor(() => expect(r.lines().at(-1)).toMatchObject({ playing: true }), {
        timeout: 5_000,
      });
      r.view.connected = false;
      r.bridge.update();
      await vi.waitFor(() => expect(r.lines().at(-1)).toEqual({ t: "release" }), {
        timeout: 5_000,
      });
      r.view.connected = true;
      r.bridge.connected();
      r.bridge.heardFrom("playState");
      r.bridge.heardFrom("power");
    };
    await drop();
    // claimed again after the network's blip; then the computer sleeps, the claim standing
    await vi.waitFor(() => expect(r.lines().at(-1)).toMatchObject({ playing: true }), {
      timeout: 5_000,
    });
    r.bridge.slept();
    r.bridge.update();
    await drop();
    await new Promise((res) => setTimeout(res, 300));
    expect(r.lines().at(-1)).toEqual({ t: "release" });
  });

  it("leaves the built-in demo alone, unless told to claim it", async () => {
    const r = rig({ view: { demo: true } });
    r.bridge.start();
    await vi.waitFor(() => expect(r.logs).toContain("the helper is up"), { timeout: 5_000 });
    r.bridge.update();
    expect(r.lines()).toEqual([]);
    r.bridge.stop();
    const told = rig({ view: { demo: true }, claimDemo: true });
    await claimed(told);
    expect(told.lines()[0]).toMatchObject({ t: "info", title: "Song" });
  });
});
