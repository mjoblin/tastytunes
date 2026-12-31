import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { fetchDiscTracks } from "../lookups/discTracks";
import { DISC } from "./demo/demoDisc";
import { startDemoStreamer, stopDemoStreamer } from "./demoStreamer";

interface Frame {
  path?: string;
  params?: { data?: unknown };
}

/** A socket to the demo, keeping the latest data pushed for each path. */
async function openSocket(host: string): Promise<{ ws: WebSocket; seen: Map<string, unknown> }> {
  const ws = new WebSocket(`ws://${host}/smoip`, { headers: { Origin: `http://${host}` } });
  const seen = new Map<string, unknown>();
  ws.on("message", (raw) => {
    try {
      const f = JSON.parse(String(raw)) as Frame;
      if (f.path) seen.set(f.path, f.params?.data);
    } catch {
      // not a frame
    }
  });
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  return { ws, seen };
}

/** Whatever `read` gives once `done` holds of it, or its last reading after four seconds. */
async function until<T>(read: () => T, done: (v: T) => boolean): Promise<T> {
  for (let i = 0; i < 40; i++) {
    const v = read();
    if (done(v)) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  return read();
}

interface Preset {
  id: number;
  name: string;
}

describe("startDemoStreamer: every preset write the app posts is answered", () => {
  let host: string;
  let socket: { ws: WebSocket; seen: Map<string, unknown> };
  let before: Preset[];
  const presets = (): Preset[] | null =>
    (socket.seen.get("/presets/list") as { presets?: Preset[] } | undefined)?.presets ?? null;
  const post = (path: string, body: unknown): Promise<Response> =>
    fetch(`http://${host}/smoip${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    host = await startDemoStreamer();
    socket = await openSocket(host);
    socket.ws.send(JSON.stringify({ path: "/presets/list", params: {} }));
    before = (await until(presets, (l) => l != null && l.length >= 3)) ?? [];
  });

  afterAll(() => {
    socket.ws.close();
    stopDemoStreamer();
  });

  it("moves a preset to an empty slot, and onto a filled one erases what was there", async () => {
    const [a, b] = before;
    await post("/presets/move", { from: a?.id, to: 90 });
    const out = await until(presets, (l) => !!l?.some((x) => x.id === 90));
    expect(out?.find((x) => x.id === 90)?.name).toBe(a?.name);
    expect([out?.length, out?.some((x) => x.id === a?.id)]).toEqual([before.length, false]);
    await post("/presets/move", { from: 90, to: b?.id });
    const onto = await until(presets, (l) => l?.length === before.length - 1);
    expect(onto?.find((x) => x.id === b?.id)?.name).toBe(a?.name);
    expect(onto?.some((x) => x.name === b?.name)).toBe(false);
    before = onto ?? [];
  });

  it("deletes a preset, its slot leaving the list", async () => {
    const gone = before[1];
    const res = await post("/presets/delete", { preset: gone?.id });
    const after = await until(presets, (l) => l != null && !l.some((x) => x.id === gone?.id));
    expect(res.ok).toBe(true);
    expect(after?.length).toBe(before.length - 1);
    expect(after?.some((x) => x.id === gone?.id)).toBe(false);
  });
});

interface PlayState {
  state?: string;
  metadata?: { class?: string; title?: string | null };
}
interface NowPlaying {
  display?: { context?: string | null };
  queue?: { position?: number | null };
}

describe("startDemoStreamer: a skip while playing", () => {
  it("buffers on the old title, then the new, then plays it, and a second skip on the way counts", async () => {
    const host = await startDemoStreamer();
    const frames: PlayState[] = [];
    const ws = new WebSocket(`ws://${host}/smoip`);
    await new Promise((resolve) => ws.once("open", resolve));
    ws.on("message", (raw) => {
      const f = JSON.parse(String(raw)) as { path?: string; params?: { data?: unknown } };
      if (f.path === "/zone/play_state") frames.push(f.params?.data as PlayState);
    });
    const send = (path: string, params: object): void => ws.send(JSON.stringify({ path, params }));
    const settled = (n: number): Promise<PlayState | undefined> =>
      until(
        () => frames.at(-1),
        (p) => p?.state === "play" && frames.length >= n,
      );
    send("/zone/play_state", { update: 1 });
    const was = await settled(1);
    frames.length = 0;
    send("/zone/play_control", { skip_track: 1 });
    const next = await settled(3);
    expect(frames.map((p) => p.state)).toEqual(["buffering", "buffering", "play"]);
    expect(frames[0].metadata?.title).toBe(was?.metadata?.title);
    expect(frames[1].metadata?.title).toBe(next?.metadata?.title);
    expect(next?.metadata?.title).not.toBe(was?.metadata?.title);
    frames.length = 0;
    send("/zone/play_control", { skip_track: -1 });
    send("/zone/play_control", { skip_track: 1 });
    const back = await settled(3);
    expect(back?.metadata?.title).toBe(next?.metadata?.title);
    ws.close();
    stopDemoStreamer();
  });

  it("gives the controls back when it is paused, or another track picked, on the way", async () => {
    const host = await startDemoStreamer();
    const { ws, seen } = await openSocket(host);
    const send = (path: string, params: object): void => ws.send(JSON.stringify({ path, params }));
    const play = (): PlayState | undefined => seen.get("/zone/play_state") as PlayState | undefined;
    const controls = (): string[] =>
      (seen.get("/zone/now_playing") as { controls?: string[] } | undefined)?.controls ?? [];
    send("/zone/play_state", { update: 1 });
    send("/zone/now_playing", { update: 1 });
    send("/queue/list", {});
    const whole = await until(controls, (c) => c.length > 0);
    expect(whole).toEqual(expect.arrayContaining(["play_pause", "seek"]));
    await until(play, (p) => p?.state === "play");
    // the new title is up and still buffering
    const midSkip = async (): Promise<void> => {
      const was = play()?.metadata?.title;
      send("/zone/play_control", { skip_track: 1 });
      await until(play, (p) => p?.state === "buffering" && p.metadata?.title !== was);
      expect(play()?.state).toBe("buffering");
      expect(controls()).not.toContain("play_pause");
    };
    await midSkip();
    send("/zone/play_control", { action: "pause" });
    expect(await until(controls, (c) => c.includes("play_pause"))).toEqual(whole);
    expect(play()?.state).toBe("pause");

    send("/zone/play_control", { action: "play" });
    await until(play, (p) => p?.state === "play");
    await midSkip();
    const items = (seen.get("/queue/list") as { items: { id: number }[] }).items;
    send("/zone/play_control", { queue_id: items[0].id });
    expect(await until(controls, (c) => c.includes("play_pause"))).toEqual(whole);
    expect(play()?.state).toBe("play");
    ws.close();
    stopDemoStreamer();
  });
});

describe("startDemoStreamer: music started from paused", () => {
  it("plays a paused track from where it is sought, and a queue replaced while paused or stopped from its first track", async () => {
    const host = await startDemoStreamer();
    const { ws, seen } = await openSocket(host);
    const send = (path: string, params: object): void => ws.send(JSON.stringify({ path, params }));
    const play = (): PlayState | undefined => seen.get("/zone/play_state") as PlayState | undefined;
    const reads = (state: string): Promise<PlayState | undefined> =>
      until(play, (p) => p?.state === state);
    send("/zone/play_state", { update: 1 });
    send("/zone/play_state/position", { update: 1 });
    await reads("play");
    send("/zone/play_control", { action: "pause" });
    expect((await reads("pause"))?.state).toBe("pause");
    send("/zone/play_control", { position: 60 });
    expect((await reads("play"))?.state).toBe("play");
    const reached = (): number | undefined =>
      (seen.get("/zone/play_state/position") as { position?: number } | undefined)?.position;
    for (const how of ["pause", "stop"]) {
      send("/zone/play_control", { position: 60 });
      expect(await until(reached, (at) => (at ?? 0) >= 60)).toBeGreaterThanOrEqual(60);
      send("/zone/play_control", { action: how });
      expect((await reads(how))?.state).toBe(how);
      const didl = encodeURIComponent('<container id="lib-singles">');
      const res = await fetch(`http://${host}/smoip/queue/add?action=REPLACE&didl=${didl}`);
      expect(res.ok).toBe(true);
      expect((await reads("play"))?.state).toBe("play");
      expect(await until(reached, (at) => (at ?? 60) < 30)).toBeLessThan(30);
    }
    ws.close();
    stopDemoStreamer();
  });
});

describe("startDemoStreamer: the disc", () => {
  let host: string;
  let socket: { ws: WebSocket; seen: Map<string, unknown> };
  const playState = (): PlayState | undefined =>
    socket.seen.get("/zone/play_state") as PlayState | undefined;
  const send = (path: string, params: object): void =>
    socket.ws.send(JSON.stringify({ path, params }));

  beforeAll(async () => {
    host = await startDemoStreamer();
    socket = await openSocket(host);
  });

  afterAll(() => {
    socket.ws.close();
    stopDemoStreamer();
  });

  it("lists the CD among its sources", async () => {
    send("/system/sources", { update: 1 });
    const listed = await until(
      () =>
        socket.seen.get("/system/sources") as
          { sources?: Array<{ id?: string; class?: string; ui_selectable?: boolean }> } | undefined,
      (s) => s != null,
    );
    expect(
      (listed?.sources ?? []).some(
        (x) => x.id === "CD" && x.class === "digital.cd" && x.ui_selectable,
      ),
    ).toBe(true);
  });

  it("shows the disc stopped as the owner's readout does, and next plays track 2 with its place in now_playing", async () => {
    send("/zone/state", { source: "CD" });
    const stopped = await until(playState, (p) => p?.metadata?.class === "md.track.cd");
    expect(stopped?.state).toBe("stop");
    expect(stopped?.metadata?.title ?? "").toMatch(/^Tracks: 10 Length: \d+:\d{2}$/);
    expect("queue_index" in (stopped ?? {})).toBe(false);

    send("/zone/play_control", { skip_track: 1 });
    const playing = await until(playState, (p) => p?.state === "play");
    const np = socket.seen.get("/zone/now_playing") as NowPlaying | undefined;
    expect(playing?.metadata?.title).toBe(DISC.tracks[1][0]);
    expect(np?.display?.context).toBe("2/10");
    expect(np?.queue?.position).toBe(1);
  });

  it("answers the disc's release itself when the app asks it in MusicBrainz's place", async () => {
    const named = await fetchDiscTracks(DISC.release, 10, null, `http://${host}`);
    expect(named?.tracks.length).toBe(10);
    expect(named?.tracks[0].title).toBe(DISC.tracks[0][0]);
  });

  it("gives the Media Library back on the way out", async () => {
    send("/zone/state", { source: "CD" });
    await until(playState, (p) => p?.metadata?.class === "md.track.cd");
    send("/zone/state", { source: "MEDIA_PLAYER" });
    const back = await until(playState, (p) => p?.metadata?.class !== "md.track.cd");
    expect(back?.metadata?.class).not.toBe("md.track.cd");
    expect(back?.metadata?.title).not.toBeNull();
    expect(back?.metadata?.title).toBeDefined();
  });
});
