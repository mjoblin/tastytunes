import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { coversIn, songCovers, type CoverArtist } from "./covers";
import { bestKnownFirst, listenersIn, listenersOf } from "./listenbrainz";
import type { Fetched } from "./mb";

// Who covered a song: its other recordings read for the ones MusicBrainz marks as covers, each
// artist once, the best known first, never the artist whose recording is showing; asked once a song.
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const recordingOf = (n: number, name: string, attributes: string[], by = n) => ({
  type: "performance",
  direction: "backward",
  attributes,
  recording: {
    id: id(900 + n),
    title: "A Song",
    "artist-credit": [{ name, artist: { id: id(by), name } }],
  },
});
const sameOrder = (l: CoverArtist[]) => Promise.resolve(l);

describe("who covered a song", () => {
  // MusicBrainz's own answer for "Boys Don't Cry", a dozen of its 285 recordings
  const song = JSON.parse(
    readFileSync(
      join(__dirname, "__fixtures__", "musicbrainz-work-boys-dont-cry-recordings.json"),
      "utf8",
    ),
  ) as unknown;

  it("are the artists of a real song's covers, each once, most recordings first, never the band's own", () => {
    const names = coversIn(song).map((c) => c.name);
    expect(names[0]).toBe("Tekno Mafia");
    expect(names).toContain("The Smashing Pumpkins");
    expect(names).not.toContain("The Cure");
    // credited "Natty U feat. Pacman": the first of them
    expect(names).toContain("Natty U");
    expect(new Set(names).size).toBe(names.length);
  });

  it("leaves out a few lines quoted live, a medley, a backing track, and MusicBrainz's stand-ins", () => {
    const relations = [
      recordingOf(1, "Kept", ["cover", "live"]),
      recordingOf(2, "Quoted", ["cover", "live", "partial"]),
      recordingOf(3, "Medley", ["cover", "medley"]),
      recordingOf(4, "Backing", ["cover", "karaoke"]),
      recordingOf(5, "[unknown]", ["cover"]),
      recordingOf(6, "Its Own", []),
    ];
    expect(coversIn({ relations }).map((c) => c.name)).toEqual(["Kept"]);
    expect(coversIn({ error: "busy" })).toEqual([]);
  });

  it("asks for the song once for all its recordings, and leaves each one's own artist out of it", async () => {
    const asked: string[] = [];
    const ask = (url: string): Promise<Fetched> => {
      asked.push(url);
      const rec = /recording\/([0-9a-f-]+)/.exec(url)?.[1];
      return Promise.resolve({
        kind: "ok",
        body: rec
          ? {
              "artist-credit": [{ artist: { id: rec === id(101) ? id(1) : id(2) } }],
              relations: [{ type: "performance", "target-type": "work", work: { id: id(77) } }],
            }
          : { relations: [recordingOf(1, "One", ["cover"]), recordingOf(2, "Two", ["cover"])] },
      });
    };
    expect((await songCovers(id(101), ask, sameOrder))?.map((c) => c.name)).toEqual(["Two"]);
    expect((await songCovers(id(102), ask, sameOrder))?.map((c) => c.name)).toEqual(["One"]);
    expect(asked.filter((u) => u.includes("/work/"))).toHaveLength(1);
  });

  it("is none for a medley, and unknown when MusicBrainz didn't answer, asked again the next time", async () => {
    const medley = (): Promise<Fetched> =>
      Promise.resolve({
        kind: "ok",
        body: {
          relations: [
            { type: "performance", work: { id: id(71) } },
            { type: "performance", work: { id: id(72) } },
          ],
        },
      });
    expect(await songCovers(id(103), medley, sameOrder)).toEqual([]);
    let up = false;
    const work = (url: string): Promise<Fetched> =>
      Promise.resolve(
        url.includes("/recording/")
          ? {
              kind: "ok",
              body: { relations: [{ type: "performance", work: { id: id(73) } }] },
            }
          : up
            ? { kind: "ok", body: { relations: [recordingOf(4, "Four", ["cover"])] } }
            : { kind: "error" },
      );
    expect(await songCovers(id(104), work, sameOrder)).toBeNull();
    up = true;
    expect((await songCovers(id(104), work, sameOrder))?.map((c) => c.name)).toEqual(["Four"]);
  });
});

describe("the best known first", () => {
  // the answer as ListenBrainz gives it (checked against the live service)
  const answer = [
    { artist_mbid: id(1), total_listen_count: 742, total_user_count: 94 },
    { artist_mbid: id(2), total_listen_count: 36_259_681, total_user_count: 325_441 },
    { artist_mbid: id(3), total_listen_count: null, total_user_count: null },
  ];
  const list = [1, 3, 2].map((n) => ({ mbid: id(n) }));

  it("orders by how many people have played them, one no one has after the rest", async () => {
    const got = await bestKnownFirst(list, () => Promise.resolve(listenersIn(answer)));
    expect(got.map((a) => a.mbid)).toEqual([id(2), id(1), id(3)]);
  });

  it("keeps the order it was given when ListenBrainz doesn't answer, and asks nothing of one", async () => {
    expect(await bestKnownFirst(list, () => Promise.resolve(null))).toEqual(list);
    const never = (): Promise<null> => Promise.reject(new Error("asked"));
    expect(await bestKnownFirst(list.slice(0, 1), never)).toEqual(list.slice(0, 1));
  });

  it("names them all in one request, sent as JSON", async () => {
    const asked: Array<{ url: string; body: unknown }> = [];
    const n = await listenersOf([id(1), id(2), id(1)], (url, body) => {
      asked.push({ url, body });
      return Promise.resolve({ kind: "ok", body: answer });
    });
    expect(asked).toHaveLength(1);
    expect(asked[0].url).toMatch(/\/1\/popularity\/artist$/);
    expect(asked[0].body).toEqual({ artist_mbids: [id(1), id(2)] });
    expect(n?.get(id(2))).toBe(325_441);
  });
});
