import { rmSync } from "node:fs";
import { join } from "node:path";
import { app, nativeImage } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The picture an album's own files hold, read from the media server: only files that were read say
// there is none, so a server that was asleep or failing is asked again.

const be32 = (n: number): number[] => [n >>> 24, n >>> 16, n >>> 8, n].map((b) => b & 255);
/** A FLAC with one metadata block of the type given: 6 is a picture, 4 its written tags. */
function flac(type: number, body: number[]): Uint8Array {
  return Uint8Array.from([
    ...Buffer.from("fLaC"),
    0x80 | type,
    ...be32(body.length).slice(1),
    ...body,
  ]);
}
const mime = [...Buffer.from("image/png")];
const PICTURED = flac(6, [
  ...be32(3),
  ...be32(mime.length),
  ...mime,
  ...be32(0),
  ...be32(500),
  ...be32(500),
  ...be32(24),
  ...be32(0),
  ...be32(70),
  ...Array.from({ length: 70 }, () => 7),
]);
const BARE = flac(4, [...be32(0), ...be32(0)]);

let file = PICTURED;
/** How the media server answers for the file, and for its address. */
let status = 206;
let address: string | null | undefined = "http://192.0.2.5/a.flac";
let reads = 0;

vi.mock("../netlog", async (original) => ({
  ...(await original<typeof import("../netlog")>()),
  loggedFetch: () => {
    reads++;
    return Promise.resolve(new Response(status === 206 ? Buffer.from(file) : "", { status }));
  },
}));
vi.mock("../media/upnpBrowser", () => ({ audioResUrl: () => Promise.resolve(address) }));
vi.mock("../media/resolveContent", () => ({ resolveContent: () => Promise.resolve(null) }));
vi.mock("../media/mediaIndex", () => ({ pools: () => [] }));
vi.mock("../data/persist", () => ({ getSettings: () => ({ artFromFiles: true }) }));

let art: typeof import("./embeddedArt");
beforeEach(async () => {
  Object.assign(nativeImage, {
    createFromBuffer: () => ({
      isEmpty: () => false,
      getSize: () => ({ width: 500, height: 500 }),
      toJPEG: () => Buffer.from("jpeg"),
    }),
  });
  rmSync(join(app.getPath("userData"), "cache"), { recursive: true, force: true });
  file = PICTURED;
  status = 206;
  address = "http://192.0.2.5/a.flac";
  reads = 0;
  vi.resetModules();
  art = await import("./embeddedArt");
});
const ask = (): Promise<unknown> =>
  art.embeddedArtFor("192.0.2.1", { serverUdn: "udn-1", objectId: "track-1" });

describe("the picture in an album's files", () => {
  it("is asked for again after the media server failed to give the file", async () => {
    status = 503;
    expect(await ask()).toBeNull();
    status = 206;
    expect(await ask()).toMatchObject({ width: 500, height: 500 });
  });

  it("is asked for again after the media server couldn't say where the file is", async () => {
    address = undefined;
    expect(await ask()).toBeNull();
    expect(reads).toBe(0);
    address = "http://192.0.2.5/a.flac";
    expect(await ask()).toMatchObject({ width: 500, height: 500 });
  });

  it("is settled as none by a file that was read and holds none, and by one with no audio address", async () => {
    file = BARE;
    expect(await ask()).toBeNull();
    expect(reads).toBe(1);
    file = PICTURED;
    expect(await ask()).toBeNull();
    expect(reads).toBe(1);

    address = null;
    const other = { serverUdn: "udn-1", objectId: "track-2" };
    expect(await art.embeddedArtFor("192.0.2.1", other)).toBeNull();
    address = "http://192.0.2.5/a.flac";
    expect(await art.embeddedArtFor("192.0.2.1", other)).toBeNull();
    expect(reads).toBe(1);
  });
});
