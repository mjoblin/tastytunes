import { protocol } from "electron";
import { isArtTier, isDeviceArt } from "@shared/artUrl";
import { readKeptArt } from "../lookups/keptArt";
import { artTrustFor } from "../lookups/artFetch";
import { artThumb } from "../lookups/artThumbs";
import { wholeArt } from "../lookups/wholeArt";
import { deviceManager } from "./runtime";

const streamer = (): string | null => {
  const conn = deviceManager.connectionNow;
  return conn.phase === "connected" ? conn.host : null;
};

/** Serves the tt-art scheme app/boot registered (split out of index.ts in the 0.11.0 sweep);
 *  called once, in whenReady. */
export function serveArtProtocol(): void {
  // tt-art://thumb/<tier>/<key>?u=<origin>: the cache answers, or makes the
  // thumbnail from the origin once; our own responses carry a long lifetime
  // so the browser cache answers re-draws without asking main
  protocol.handle("tt-art", async (req) => {
    const url = new URL(req.url);
    // tt-art://picked/<file> and tt-art://logo/<file>: a picture file chosen for an artist, or an
    // artist logo's larger copy, read only from the folder the app keeps it in, by a name the app
    // made (lookups/keptArt)
    if (url.host === "picked" || url.host === "logo") {
      const got = await readKeptArt(req.url);
      if (!got) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(got.bytes), {
        headers: {
          "content-type": got.type,
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    const origin = url.searchParams.get("u");
    if (!origin) return new Response(null, { status: 400 });
    // the origin comes from the renderer, so it is checked like every picture fetch
    const trusted = await artTrustFor(origin, streamer);
    // tt-art://whole/?u=<origin>: a picture as it is. No lifetime of its own: main keeps what may be
    // kept (lookups/wholeArt), and an address on the local network can come to name another picture
    if (url.host === "whole") {
      const got = await wholeArt(origin, trusted);
      if (!got) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(got.bytes), { headers: { "content-type": got.type } });
    }
    const [, tier, key] = url.pathname.split("/");
    if (!isArtTier(tier) || !key) return new Response(null, { status: 400 });
    // the streamer's own art server is fetched one picture at a time
    const device = isDeviceArt(origin, streamer());
    const got = await artThumb(decodeURIComponent(key), tier, origin, trusted, device);
    if (!got) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(got.bytes), {
      headers: {
        "content-type": got.type,
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
  });
}
