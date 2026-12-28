import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Fetched } from "./mb";

const known = vi.hoisted(() => ({ group: null as string | null, artist: null as string | null }));
vi.mock("electron", () => ({ app: { getPath: () => "/nonexistent", on: () => {} } }));
vi.mock("./albumInfo", () => ({ knownAlbumGroup: () => known.group }));
vi.mock("./artistInfo", () => ({ knownArtistId: () => known.artist }));

const { streamingLinksIn, streamingPlacesFor } = await import("./streamingLinks");

const SPOT = "6vQB3ZBxnQPP3jQcGV2qzg";
let n = 0;
/** A new id each time, since answers are kept by it. */
const fresh = (): string => `1e9f1b52-3d5a-4c55-9a1f-${String(++n).padStart(12, "0")}`;
const rel = (resource: string, ended = false) => ({ type: "streaming", ended, url: { resource } });
const releases = (...rows: Array<[string, ReturnType<typeof rel>[]]>): Fetched => ({
  kind: "ok",
  body: { releases: rows.map(([title, relations]) => ({ title, relations })) },
});
const album = (id: string | null) =>
  ({ kind: "album", artist: "Neon Owls", title: "Slow Tide", id }) as const;
const pages = (places: Awaited<ReturnType<typeof streamingPlacesFor>>): string[] =>
  places.filter((p) => p.page).map((p) => p.url);

beforeEach(() => {
  known.group = null;
  known.artist = null;
});

describe("the streaming services' links from MusicBrainz", () => {
  it("reads an album's from its releases, leaving out one that has ended", () => {
    const got = streamingLinksIn(
      {
        releases: [
          { title: "Slow Tide", relations: [rel(`https://open.spotify.com/album/${SPOT}`)] },
          { title: "Slow Tide", relations: [rel("https://tidal.com/album/7", true)] },
          { title: "Slow Tide" },
          null,
        ],
      },
      "album",
    );
    expect(got).toEqual([{ service: "spotify", id: SPOT, country: null, title: "Slow Tide" }]);
    for (const body of [null, "x", {}, { releases: "x" }, { relations: [null, {}] }])
      expect(streamingLinksIn(body, "album")).toEqual([]);
  });

  it("asks once for an album and keeps the answer, two asks at once sharing it", async () => {
    const id = fresh();
    const ask = vi.fn(() =>
      Promise.resolve(releases(["Slow Tide", [rel("https://tidal.com/album/7")]])),
    );
    const both = await Promise.all([
      streamingPlacesFor(album(id), "US", true, ask),
      streamingPlacesFor(album(id), "US", true, ask),
    ]);
    const again = await streamingPlacesFor(album(id), "US", true, ask);
    for (const got of [...both, again]) expect(pages(got)).toEqual(["https://tidal.com/album/7"]);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith(
      expect.stringContaining(`/ws/2/release?release-group=${id}&status=official&inc=url-rels`),
      true,
    );
  });

  it("gives the four searches when MusicBrainz doesn't answer, and asks again next time", async () => {
    const id = fresh();
    const ask = vi.fn<() => Promise<Fetched>>().mockResolvedValueOnce({ kind: "error" });
    ask.mockResolvedValue(releases(["Slow Tide", [rel("https://tidal.com/album/7")]]));
    const first = await streamingPlacesFor(album(id), "US", true, ask);
    expect(first).toHaveLength(4);
    expect(pages(first)).toEqual([]);
    expect(pages(await streamingPlacesFor(album(id), "US", true, ask))).toHaveLength(1);
  });

  it("finds the id its notes were kept under when the asker has none, and asks nothing without one", async () => {
    const ask = vi.fn(() =>
      Promise.resolve<Fetched>({
        kind: "ok",
        body: { relations: [rel("https://tidal.com/artist/9")] },
      }),
    );
    const artist = { kind: "artist", artist: "Neon Owls", title: "", id: null } as const;
    expect(pages(await streamingPlacesFor(artist, "US", true, ask))).toEqual([]);
    expect(pages(await streamingPlacesFor(album(null), "US", true, ask))).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
    known.artist = fresh();
    expect(pages(await streamingPlacesFor(artist, "US", true, ask))).toEqual([
      "https://tidal.com/artist/9",
    ]);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("asks nothing for a track, nor with Liner notes off", async () => {
    const ask = vi.fn(() => Promise.resolve<Fetched>({ kind: "missing" }));
    const track = { kind: "track", artist: "Neon Owls", title: "Harbor", id: fresh() } as const;
    expect(await streamingPlacesFor(track, "US", true, ask)).toHaveLength(4);
    expect(await streamingPlacesFor(album(fresh()), "US", false, ask)).toHaveLength(4);
    expect(ask).not.toHaveBeenCalled();
  });
});
