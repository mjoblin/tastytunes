import { describe, expect, it, vi } from "vitest";
import type { MediaIndexPools, MediaNode } from "@shared/model";
import { songsIn, topSongsOf, withSongCopies } from "./topSongs";

// ListenBrainz's answer as it comes (checked against the live service: an array of recordings, each
// with its name, its release's, its artist's, its length in ms and how often everyone played it,
// a song's live takes and remasters recordings of their own).
const row = (name: string, plays: number, over: Record<string, unknown> = {}): object => ({
  recording_name: name,
  release_name: "Parklife",
  artist_name: "Blur",
  length: 183_466,
  total_listen_count: plays,
  total_user_count: 10,
  recording_mbid: "6f42b2ab-8c4c-4d3f-8b9a-6f1f0f0b1a11",
  ...over,
});

describe("an artist's most-played songs", () => {
  it("are the most played first, each once whatever its version, one with no name or plays left out", () => {
    const songs = songsIn([
      row("Girls & Boys", 900),
      row("Song 2", 5000, { release_name: "Blur" }),
      row("Song 2 (2012 Remaster)", 4000),
      row("Parklife", 700, { length: null }),
      row("", 9000),
      row("Unplayed", 0),
    ]);
    expect(songs.map((s) => [s.title, s.plays])).toEqual([
      ["Song 2", 5000],
      ["Girls & Boys", 900],
      ["Parklife", 700],
    ]);
    expect(songs[0]).toEqual({
      title: "Song 2",
      artist: "Blur",
      album: "Blur",
      seconds: 183,
      plays: 5000,
    });
    expect(songs[2]?.seconds).toBeNull();
    expect(songsIn({ code: 401, error: "token" })).toEqual([]);
    expect(
      songsIn(Array.from({ length: 40 }, (_, i) => row(`Song number ${i}`, i + 1))),
    ).toHaveLength(10);
  });

  it("are asked with the token, once an artist, and a failed ask is asked again", async () => {
    const id = "ba853904-ae25-4ebb-89d6-c44cfbd71bd2";
    const ask = vi
      .fn()
      .mockResolvedValueOnce({ kind: "error", status: 401 })
      .mockResolvedValue({ kind: "ok", body: [row("Song 2", 5000)] });
    expect(await topSongsOf(id, "", ask)).toBeNull();
    expect(await topSongsOf("not-an-id", "t", ask)).toBeNull();
    expect(ask).not.toHaveBeenCalled();
    expect(await topSongsOf(id, "t", ask)).toBeNull();
    const both = await Promise.all([topSongsOf(id, "t", ask), topSongsOf(id, "t", ask)]);
    expect(both.map((r) => r?.length)).toEqual([1, 1]);
    await topSongsOf(id, "t", ask);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask.mock.calls[1]).toEqual([
      expect.stringMatching(new RegExp(`/1/popularity/top-recordings-for-artist/${id}$`)),
      "t",
    ]);
  });

  it("have the library's copy, the one on the album named before another, a guest's too", () => {
    const track = (id: string, title: string, over: Partial<MediaNode> = {}): MediaNode =>
      ({ id, title, artist: "Blur", album: "Parklife", ...over }) as MediaNode;
    const pools: MediaIndexPools[] = [
      {
        udn: "u",
        serverName: "S",
        albums: [],
        artists: [],
        tracks: [
          track("best", "Song 2", { album: "The Best Of" }),
          track("own", "Song 2 (2012 Remaster)", { album: "Blur" }),
          track("other", "Girls & Boys", { artist: "Somebody Else" }),
          track("guest", "Parklife", {
            artist: "Blur; Phil Daniels",
            artists: ["Blur", "Phil Daniels"],
          }),
        ],
      },
    ];
    const songs = songsIn([
      row("Song 2", 5000, { release_name: "Blur" }),
      row("Girls & Boys", 900),
      row("Parklife", 700),
    ]);
    expect(withSongCopies(songs, "Blur", pools).map((s) => s.copy?.id ?? null)).toEqual([
      "own",
      null,
      "guest",
    ]);
  });
});
