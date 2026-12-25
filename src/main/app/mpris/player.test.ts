import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { busSockets, type Answer } from "./bus";
import { mprisHelper, MprisPlayer, NAME, type PlayerBus, type PlayerInfo } from "./player";
import { CALL, decodeMessage, encodeMessage, RETURN, type Message, type Variant } from "./wire";

// Linux's media controls: the player a desktop sees, by the MPRIS specification, from the bridge's
// own messages, and the desktop's buttons as the bridge's own commands.
const PATH = "/org/mpris/MediaPlayer2";
const PLAYER = "org.mpris.MediaPlayer2.Player";
const PROPS = "org.freedesktop.DBus.Properties";
const info = (over: Partial<PlayerInfo> = {}): PlayerInfo => ({
  title: "Song",
  artist: "Band",
  album: "LP",
  duration: 200,
  elapsed: 10,
  playing: true,
  live: false,
  can: { toggle: true, next: true, previous: true, seek: true, stop: true },
  ...over,
});

function rig(taken: string[] = []) {
  const clock = { now: 1_000 };
  const said: string[] = [];
  const signals: Array<{ member: string; body: unknown[] }> = [];
  const names = new Set<string>();
  const asked: string[] = [];
  const bus: PlayerBus = {
    onCall: () => null,
    ask: (member, _sig, body = []) => {
      const name = String(body[0]);
      asked.push(`${member} ${name}`);
      if (member === "ReleaseName") names.delete(name);
      else if (taken.includes(name)) return Promise.resolve([3]);
      else names.add(name);
      return Promise.resolve([1]);
    },
    signal: (_path, _iface, member, _sig, body) => void signals.push({ member, body }),
    close: () => {},
  };
  const player = new MprisPlayer(
    bus,
    (l) => said.push(l),
    () => clock.now,
    42,
  );
  const call = (member: string, body: unknown[] = [], iface: string | undefined = PLAYER): Answer =>
    bus.onCall({ type: CALL, serial: 1, path: PATH, iface, member, body });
  const get = (name: string): unknown => {
    const a = call("Get", [PLAYER, name], PROPS) as { body: Variant[] };
    return a.body[0].value;
  };
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  return { clock, said, signals, names, asked, player, call, get, settle };
}

describe("the player a Linux desktop sees", () => {
  it("is there while something of ours plays, and gone at a release", async () => {
    const r = rig();
    r.player.show(info());
    await r.settle();
    expect([...r.names]).toEqual([NAME]);
    r.player.release();
    await r.settle();
    expect(r.names.size).toBe(0);
    // let go and claimed again at once: there, asked for only after it was given up
    r.player.show(info());
    r.player.release();
    r.player.show(info({ title: "Next" }));
    await r.settle();
    expect([...r.names]).toEqual([NAME]);
  });

  it("takes a name of its own when another copy of the app has the plain one", async () => {
    const r = rig([NAME]);
    r.player.show(info());
    await r.settle();
    expect([...r.names]).toEqual([`${NAME}.instance42`]);
  });

  it("names the track, its length and its picture, and a station has no length", () => {
    const r = rig();
    r.player.show(info({ art: "/tmp/a b.png" }));
    const of = r.get("Metadata") as Record<string, Variant>;
    expect(of["xesam:title"].value).toBe("Song");
    expect(of["xesam:artist"].value).toEqual(["Band"]);
    expect(of["mpris:length"].value).toBe(200_000_000);
    expect(of["mpris:artUrl"].value).toMatch(/^file:\/\/.*a%20b\.png$/);
    r.player.show(info({ live: true, album: "" }));
    const station = r.get("Metadata") as Record<string, Variant>;
    expect(station).not.toHaveProperty("mpris:length");
    expect(station).not.toHaveProperty("xesam:album");
    // another track to the desktop, though the title is the same
    expect(station["mpris:trackid"].value).not.toBe(of["mpris:trackid"].value);
  });

  it("says only what changed, and a new position only when the clock wouldn't have it", async () => {
    const r = rig();
    r.player.show(info());
    await r.settle();
    expect(r.signals).toEqual([]);
    r.clock.now += 5_000;
    expect(r.get("Position")).toBe(15_000_000);
    // the same play said again, where the clock has it: nothing to tell
    r.player.show(info({ elapsed: 15.2 }));
    expect(r.signals).toEqual([]);
    r.player.show(info({ elapsed: 15.2, playing: false }));
    expect(r.signals).toHaveLength(1);
    expect(r.signals[0].body[1]).toEqual({ PlaybackStatus: { sig: "s", value: "Paused" } });
    r.clock.now += 60_000;
    expect(r.get("Position")).toBe(15_200_000);
    r.player.show(info({ elapsed: 90, playing: false }));
    expect(r.signals[1]).toEqual({ member: "Seeked", body: [90_000_000] });
  });

  it("never runs the clock past the track's end", () => {
    const r = rig();
    r.player.show(info());
    r.clock.now += 1_000_000;
    expect(r.get("Position")).toBe(200_000_000);
  });

  it("sends each button on in the bridge's own words", () => {
    const r = rig();
    r.player.show(info());
    for (const m of ["PlayPause", "Play", "Pause", "Stop", "Next", "Previous"]) r.call(m);
    r.call("Raise", [], "org.mpris.MediaPlayer2");
    expect(r.said).toEqual([
      ...["cmd toggle", "cmd play", "cmd pause", "cmd stop", "cmd next", "cmd previous"],
      "activate",
    ]);
  });

  it("seeks on and back from where it is, past the end to the next track, never on another track", () => {
    const r = rig();
    r.player.show(info());
    r.call("Seek", [5_000_000n]);
    r.call("Seek", [-60_000_000n]);
    r.call("Seek", [500_000_000n]);
    const id = (r.get("Metadata") as Record<string, Variant>)["mpris:trackid"].value;
    r.call("SetPosition", [id, 100_000_000n]);
    r.call("SetPosition", ["/another", 100_000_000n]);
    r.call("SetPosition", [id, 900_000_000n]);
    expect(r.said).toEqual(["cmd seek 15.000", "cmd seek 0.000", "cmd next", "cmd seek 100.000"]);
    r.player.show(info({ can: { ...info().can, seek: false } }));
    expect(r.call("Seek", [5_000_000n])).toEqual({});
    expect(r.said).toHaveLength(4);
  });

  it("refuses what it isn't: another property, another method, a volume set from there", () => {
    const r = rig();
    r.player.show(info());
    expect(r.call("Get", [PLAYER, "Nothing"], PROPS)).toMatchObject({
      error: "org.freedesktop.DBus.Error.UnknownProperty",
    });
    expect(r.call("Set", [PLAYER, "Volume", { sig: "d", value: 1 }], PROPS)).toMatchObject({
      error: "org.freedesktop.DBus.Error.PropertyReadOnly",
    });
    expect(r.call("Dance")).toBeNull();
    expect(r.said).toEqual([]);
  });
});

describe("where the session's bus is", () => {
  it("is its address, or its usual place without one", () => {
    expect(busSockets({ DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/1000/bus" })).toEqual([
      "/run/user/1000/bus",
    ]);
    expect(
      busSockets({
        DBUS_SESSION_BUS_ADDRESS: "tcp:host=x;unix:abstract=/tmp/dbus-a%2cb,guid=0f;unix:path=/b",
      }),
    ).toEqual(["\0/tmp/dbus-a,b", "/b"]);
    expect(busSockets({ XDG_RUNTIME_DIR: "/run/user/7" })).toEqual(["/run/user/7/bus"]);
    expect(busSockets({})).toEqual([]);
  });
});

// a bus's own side over a real socket: the handshake, its Hello, a name, and a caller's button
describe.skipIf(process.platform === "win32")("on the session's bus", () => {
  let server: Server | null = null;
  let dir = "";
  afterEach(() => {
    server?.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("says who it is, says hello, takes its name, answers a button, and ends when the bus goes", async () => {
    dir = mkdtempSync(join(tmpdir(), "tt-bus-"));
    const path = join(dir, "bus");
    const heard: Message[] = [];
    let auth = "";
    let peer: Socket | null = null;
    server = createServer((s) => {
      peer = s;
      let begun = false;
      let buffer = Buffer.alloc(0);
      s.on("data", (d) => {
        buffer = Buffer.concat([buffer, d]);
        if (!begun) {
          const text = buffer.toString("latin1");
          if (!auth && text.includes("\r\n")) {
            auth = text;
            s.write("OK 0123456789abcdef\r\n");
            buffer = Buffer.alloc(0);
            return;
          }
          const at = text.indexOf("BEGIN\r\n");
          if (at < 0) return;
          begun = true;
          buffer = buffer.subarray(at + 7);
        }
        for (let got = decodeMessage(buffer); got; got = decodeMessage(buffer)) {
          buffer = buffer.subarray(got.size);
          const m = got.message;
          heard.push(m);
          const answer =
            m.member === "Hello" ? ["s", [":1.9"]] : m.member === "RequestName" ? ["u", [1]] : null;
          if (answer)
            s.write(
              encodeMessage({
                type: RETURN,
                serial: 50 + heard.length,
                replyTo: m.serial,
                signature: answer[0] as string,
                body: answer[1] as unknown[],
              }),
            );
        }
      });
    });
    await new Promise<void>((r) => server!.listen(path, r));
    const lines: string[] = [];
    const ends: Array<number | null> = [];
    const link = mprisHelper({ DBUS_SESSION_BUS_ADDRESS: `unix:path=${path}` })({
      line: (l) => lines.push(l),
      aside: () => {},
      failed: () => {},
      exit: (c) => ends.push(c),
    });
    await vi.waitFor(() => expect(lines).toEqual(["hello tastytunes-nowplaying 1"]));
    const uid = Buffer.from(String(process.getuid!())).toString("hex");
    expect(auth).toBe(`\0AUTH EXTERNAL ${uid}\r\n`);
    link.send(JSON.stringify({ t: "info", ...info() }));
    await vi.waitFor(() => expect(heard.map((m) => m.member)).toEqual(["Hello", "RequestName"]));
    expect(heard[1].body).toEqual([NAME, 4]);
    peer!.write(
      encodeMessage({
        type: CALL,
        serial: 77,
        path: PATH,
        iface: PLAYER,
        member: "Next",
        sender: ":1.3",
      }),
    );
    await vi.waitFor(() => expect(heard[2]).toMatchObject({ type: RETURN, replyTo: 77 }));
    expect(heard[2].destination).toBe(":1.3");
    expect(lines[1]).toBe("cmd next");
    peer!.destroy();
    await vi.waitFor(() => expect(ends).toEqual([1]));
    expect(link.ended).toBe(true);
  });

  it("ends before its hello where there is no bus", async () => {
    const said: string[] = [];
    const ends: Array<number | null> = [];
    mprisHelper({})({
      line: (l) => said.push(l),
      aside: (t) => said.push(t),
      failed: () => {},
      exit: (c) => ends.push(c),
    });
    await vi.waitFor(() => expect(ends).toEqual([1]));
    expect(said).toEqual(["no session bus here"]);
  });
});
