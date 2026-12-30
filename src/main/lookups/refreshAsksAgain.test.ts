import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Fetched, MbLane } from "./mb";
import { releaseAnswer } from "./releaseAnswers";

// Refresh details pressed soon after the notes arrive: the gate (lookups/mb) shares each answer
// with an identical ask for a minute, so every request of a refresh has to say it is one, or the
// refresh is handed back the answer it was pressed to get past. Any other look shares it.

const ARTIST = "3b0c1a2e-0000-4000-8000-0000000000a1";
const GROUP = "3b0c1a2e-0000-4000-8000-0000000000a2";
const REC = "3b0c1a2e-0000-4000-8000-0000000000a3";
const WORK = "3b0c1a2e-0000-4000-8000-0000000000a4";

let asked: Array<{ url: string; fresh: boolean }> = [];
let finds = true;
const credit = [{ name: "Band", artist: { id: ARTIST, name: "Band" } }];

const answer = (url: string): Fetched => {
  const ok = (body: unknown): Fetched => ({ kind: "ok", body });
  if (url.includes("/ws/2/artist?"))
    return ok({ artists: [{ id: ARTIST, name: "Band", score: 100 }] });
  if (url.includes(`/ws/2/artist/${ARTIST}?`)) return ok({ id: ARTIST, name: "Band" });
  if (url.includes("/ws/2/release-group?"))
    return ok({
      "release-groups": finds
        ? [{ id: GROUP, title: "LP", score: 100, "artist-credit": credit }]
        : [],
    });
  if (url.includes(`/ws/2/release-group/${GROUP}?`))
    return ok({ id: GROUP, title: "LP", relations: [], releases: [] });
  if (url.includes("/ws/2/recording?"))
    return ok({
      recordings: finds
        ? [{ id: REC, title: "Song", score: 100, "artist-credit": credit, releases: [] }]
        : [],
    });
  if (url.includes(`/ws/2/recording/${REC}?`))
    return ok({ relations: [{ type: "performance", "target-type": "work", work: { id: WORK } }] });
  if (url.includes(`/ws/2/work/${WORK}?`)) return ok({ relations: [] });
  return { kind: "missing" };
};
vi.mock("./mb", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./mb")>()),
  mbFetch: (url: string, _lane?: boolean | MbLane, fresh = false) => {
    asked.push({ url, fresh });
    return Promise.resolve(answer(url));
  },
  getJson: () => Promise.resolve({ kind: "missing" }),
}));

const { fetchArtistInfo } = await import("./artistInfo");
const { fetchAlbumInfo, fetchAlbumInfoOfGroup } = await import("./albumInfo");
const { fetchTrackInfo } = await import("./trackInfo");

const track = { artist: "Band", album: "LP", title: "Song", duration: 200 };
const looks: Array<[string, (force: boolean) => Promise<unknown>, number]> = [
  ["an artist by name", (f) => fetchArtistInfo("Band", f), 2],
  ["an artist by their id", (f) => fetchArtistInfo("Band", f, "urgent", ARTIST), 1],
  ["an album by its names", (f) => fetchAlbumInfo("Band", "LP", f, true), 3],
  ["an album by its release group", (f) => fetchAlbumInfoOfGroup(GROUP, f), 2],
  ["a track by its names", (f) => fetchTrackInfo(track, f, null), 3],
];

beforeEach(() => {
  asked = [];
  finds = true;
  vi.stubGlobal("fetch", () => Promise.reject(new Error("nothing past the fake")));
});

describe("a refresh asks MusicBrainz again", () => {
  it.each(looks)(
    "%s: every request past the last minute's answer",
    async (_what, look, requests) => {
      await look(false);
      expect(asked.length).toBe(requests);
      expect(asked.some((a) => a.fresh)).toBe(false);
      asked = [];
      // held: asks nothing
      await look(false);
      expect(asked).toEqual([]);
      await look(true);
      expect(asked.length).toBe(requests);
      expect(asked.every((a) => a.fresh)).toBe(true);
    },
  );

  // (and after it the one by an edition's name, asked where neither finds the album)
  it("a shared credit's second search, by its lead artist, too", async () => {
    finds = false;
    await fetchAlbumInfo("Band & Guest", "Other", true, true);
    await fetchTrackInfo({ ...track, artist: "Band & Guest", title: "Other" }, true, null);
    expect(asked.length).toBe(5);
    expect(asked.every((a) => a.fresh)).toBe(true);
  });

  it("a matched copy's release, for its track's notes", async () => {
    const got: Array<boolean | undefined> = [];
    const ask = (_url: string, _urgent: boolean, fresh?: boolean): Promise<Fetched> => {
      got.push(fresh);
      return Promise.resolve({ kind: "missing" });
    };
    await releaseAnswer("3b0c1a2e-0000-4000-8000-0000000000a5", true, ask, true);
    await releaseAnswer("3b0c1a2e-0000-4000-8000-0000000000a5", true, ask);
    expect(got).toEqual([true, false]);
  });
});
