import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { decodeMessage, encodeMessage, ERROR, RETURN } from "./mpris/wire";
import { trayHost } from "./trayHost";

// The question over a real socket, to a stand-in for the session's bus: who holds the tray's name.
const WATCHER = "org.kde.StatusNotifierWatcher";

describe.skipIf(process.platform === "win32")("who shows tray icons on a Linux desktop", () => {
  let server: Server | null = null;
  let dir = "";
  afterEach(() => {
    server?.close();
    server = null;
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  const REFUSES = Symbol("refuses");
  type Owner = string | null | typeof REFUSES;
  /** A bus where the tray's name is held by `owner`, by no one (null), or where asking fails. */
  async function bus(owner: Owner): Promise<string> {
    dir = mkdtempSync(join(tmpdir(), "tt-tray-"));
    const path = join(dir, "bus");
    server = createServer((s) => {
      let begun = false;
      let buffer = Buffer.alloc(0);
      s.on("error", () => {});
      s.on("data", (d) => {
        buffer = Buffer.concat([buffer, d]);
        if (!begun) {
          const text = buffer.toString("latin1");
          const at = text.indexOf("BEGIN\r\n");
          if (at < 0) {
            if (text.endsWith("\r\n")) s.write("OK 0123456789abcdef\r\n");
            return;
          }
          begun = true;
          buffer = buffer.subarray(at + 7);
        }
        for (let got = decodeMessage(buffer); got; got = decodeMessage(buffer)) {
          buffer = buffer.subarray(got.size);
          const m = got.message;
          const reply = { serial: m.serial, replyTo: m.serial };
          const held = m.body?.[0] === WATCHER ? owner : null;
          if (m.member === "Hello")
            s.write(encodeMessage({ ...reply, type: RETURN, signature: "s", body: [":1.9"] }));
          else if (owner === REFUSES)
            s.write(
              encodeMessage({ ...reply, type: ERROR, error: "x.No", signature: "s", body: ["no"] }),
            );
          else if (m.member === "NameHasOwner")
            s.write(
              encodeMessage({ ...reply, type: RETURN, signature: "b", body: [held !== null] }),
            );
          else s.write(encodeMessage({ ...reply, type: RETURN, signature: "s", body: [held] }));
        }
      });
    });
    await new Promise<void>((r) => server!.listen(path, r));
    return `unix:path=${path}`;
  }
  const ask = async (owner: Owner, session = "wayland") =>
    trayHost({ DBUS_SESSION_BUS_ADDRESS: await bus(owner), XDG_SESSION_TYPE: session }, 501);

  it("is the tray's address on the bus", async () => {
    expect(await ask(":1.42")).toBe(":1.42");
  });

  it("is plainly no one on a Wayland desktop without a tray", async () => {
    expect(await ask(null)).toBeNull();
  });

  it("can't be told under X11, which has a tray the bus knows nothing about", async () => {
    expect(await ask(null, "x11")).toBeUndefined();
  });

  it("can't be told from a bus that refuses, or where there is none", async () => {
    expect(await ask(REFUSES)).toBeUndefined();
    expect(await trayHost({ XDG_SESSION_TYPE: "wayland" }, 501)).toBeUndefined();
    const gone = {
      DBUS_SESSION_BUS_ADDRESS: "unix:path=/no/such/bus",
      XDG_SESSION_TYPE: "wayland",
    };
    expect(await trayHost(gone, 501)).toBeUndefined();
  });
});
