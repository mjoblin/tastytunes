import { afterEach, describe, expect, it, vi } from "vitest";
import { ART_MAX_BYTES } from "@shared/artUrl";
import { NOT_PLAYING } from "@shared/pageReads";
import { READ_BUSY_WAITS_MS, pageArt, pageRead, webBridge } from "./webBridge";

const ID = "/art/0123456789abcdef01234567";

function serve(body: Uint8Array, type = "image/png", length: number | null = body.length) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", (url: string) => {
    asked.push(url);
    const headers = new Headers({ "content-type": type });
    if (length != null) headers.set("content-length", String(length));
    return Promise.resolve(new Response(body.buffer as ArrayBuffer, { status: 200, headers }));
  });
  return asked;
}

afterEach(() => vi.unstubAllGlobals());

describe("the page's cover, for the scenes' colors", () => {
  it("hands back the server's own picture as a data URL", async () => {
    const asked = serve(new Uint8Array([137, 80, 78, 71]), "image/png; charset=binary");
    expect(await pageArt(ID)).toEqual({ dataUrl: "data:image/png;base64,iVBORw==" });
    expect(asked).toEqual([ID]);
  });

  it("asks its own server alone: /art/<id>, or an address a read named through /api/picture", async () => {
    const asked = serve(new Uint8Array([1]));
    for (const url of [
      "//evil.example/art/0123456789abcdef01234567",
      "/art/../api/snapshot",
      "/art/0123456789abcdef01234567?x=1",
      "data:image/png;base64,AAAA",
    ])
      expect(await pageArt(url)).toBeNull();
    expect(asked).toEqual([]);
    // a picture a Liner Notes read named: asked of the page's own server, never of the address
    // (the server serves it only when a read handed it out)
    await pageArt("http://10.0.0.5:9790/aa/1/cover.jpg");
    expect(asked).toEqual([
      `/api/picture?u=${encodeURIComponent("http://10.0.0.5:9790/aa/1/cover.jpg")}`,
    ]);
  });

  it("takes a cover of several MB, as a service sends one", async () => {
    serve(new Uint8Array(4_000_000), "image/jpeg");
    expect((await pageArt(ID))?.dataUrl.length).toBeGreaterThan(5_000_000);
  });

  it("refuses what isn't a picture, and a picture past the window's cap", async () => {
    serve(new Uint8Array([1]), "text/html");
    expect(await pageArt(ID)).toBeNull();
    serve(new Uint8Array([1]), "image/jpeg", ART_MAX_BYTES + 1);
    expect(await pageArt(ID)).toBeNull();
    // a server that names no length is counted as it arrives
    serve(new Uint8Array(ART_MAX_BYTES + 1), "image/jpeg", null);
    expect(await pageArt(ID)).toBeNull();
  });
});

describe("a Liner Notes read the app answers busy", () => {
  const answering = (statuses: number[]) => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      asked.push(url);
      const status = statuses.shift() ?? 200;
      return Promise.resolve(
        new Response(status === 200 ? JSON.stringify([{ id: "rg" }]) : '{"refused":"busy"}', {
          status,
          headers: { "content-type": "application/json" },
        }),
      );
    });
    return asked;
  };
  const waited: number[] = [];
  const wait = (ms: number): Promise<void> => {
    waited.push(ms);
    return Promise.resolve();
  };

  it("waits and asks again until it is answered, a busy refusal never the answer", async () => {
    waited.length = 0;
    const asked = answering([429, 429, 200]);
    expect(await pageRead("artistAlbums", ["Joe Satriani", null], wait)).toEqual([{ id: "rg" }]);
    expect(asked).toHaveLength(3);
    expect(waited).toEqual([READ_BUSY_WAITS_MS[0], READ_BUSY_WAITS_MS[1]]);
  });

  it("gives up after its waits, and rejects any other failure at once", async () => {
    answering(Array.from({ length: READ_BUSY_WAITS_MS.length + 1 }, () => 429));
    await expect(pageRead("artistAlbums", [], wait)).rejects.toThrow("artistAlbums: 429");
    const asked = answering([403]);
    await expect(pageRead("listening", [], wait)).rejects.toThrow("listening: 403");
    expect(asked).toHaveLength(1);
  });
});

describe("a second screen's lyrics", () => {
  const words = { plain: "words", synced: null, instrumental: false };
  const q = { artist: "Band", title: "Song", album: null, duration: 200 };
  const answering = (byRoute: unknown) => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", (url: string, init?: { body?: string }) => {
      asked.push(init?.body ?? url.split("?")[0]);
      return Promise.resolve(Response.json(url === "/api/read" ? words : byRoute));
    });
    return asked;
  };

  it("are the playing track's by its own route, none counted against the screen", async () => {
    const asked = answering(words);
    expect(await webBridge().fetchLyrics(q)).toEqual(words);
    expect(asked).toEqual(["/api/lyrics"]);
  });

  it("are a read for a track that isn't playing, and none found is no such track", async () => {
    const asked = answering(NOT_PLAYING);
    expect(await webBridge().fetchLyrics(q)).toEqual(words);
    expect(asked).toEqual(["/api/lyrics", JSON.stringify({ m: "fetchLyrics", a: [q] })]);
    const none = answering(null);
    expect(await webBridge().fetchLyrics(q)).toBeNull();
    expect(none).toEqual(["/api/lyrics"]);
  });
});
