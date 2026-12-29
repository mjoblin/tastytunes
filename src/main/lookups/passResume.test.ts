import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A quiet pass that ended for the want of the lookups or of a streamer starts again when it has
// them, and only then. What a pass reads first is the listening record, so its reads are the passes.
const read = vi.hoisted(() => vi.fn(() => Promise.resolve({ events: [] })));
const settings = vi.hoisted(() => ({ artistInfo: true }));
vi.mock("../data/listeningRecord", () => ({ listeningRecord: { readAll: read } }));
vi.mock("../data/persist", () => ({ getSettings: () => settings }));
const genres = vi.hoisted(() => vi.fn(() => Promise.resolve({ asked: 0, unanswered: 0 })));
vi.mock("./groupGenres", () => ({ runGenrePass: genres, genrePassDeps: () => ({}) }));

const MINUTE = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  read.mockClear();
  settings.artistInfo = true;
});
afterEach(() => vi.useRealTimers());

describe("a quiet pass that ended early", () => {
  it("matches the albums a minute after a streamer connects, when it had none to read through", async () => {
    const pass = await import("./albumMatchPass");
    let host: string | null = null;
    pass.startAlbumMatchPass(
      () => host,
      () => undefined,
    );
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(read).not.toHaveBeenCalled();
    host = "192.168.1.5";
    // the lookups turned on is not what it waits for
    pass.albumMatchPassResume("lookups");
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(read).not.toHaveBeenCalled();
    pass.albumMatchPassResume("streamer");
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(read).toHaveBeenCalledTimes(1);
    // whole now: a streamer back again is no reason for another
    pass.albumMatchPassResume("streamer");
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("goes again in an hour for the genres MusicBrainz didn't answer for, and no more once it has", async () => {
    genres.mockResolvedValueOnce({ asked: 0, unanswered: 5 });
    const pass = await import("./albumMatchPass");
    pass.startAlbumMatchPass(
      () => "192.168.1.5",
      () => undefined,
    );
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(120 * MINUTE);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("matches the albums and fetches the artists a minute after the lookups are turned on", async () => {
    settings.artistInfo = false;
    const albums = await import("./albumMatchPass");
    const artists = await import("./artistPrefetch");
    albums.startAlbumMatchPass(
      () => "192.168.1.5",
      () => undefined,
    );
    artists.startArtistPrefetch();
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(read).not.toHaveBeenCalled();
    settings.artistInfo = true;
    albums.albumMatchPassResume("lookups");
    artists.artistPrefetchResume();
    await vi.advanceTimersByTimeAsync(2 * MINUTE);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
