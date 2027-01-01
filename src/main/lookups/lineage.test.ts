import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Fetched } from "./mb";
import type { LineageLine, MediaIndexPools, MediaNode } from "@shared/model";
import { lineageIn, recordingLineage, withLineCopies } from "./lineage";

// A recording's lineage: its links to other recordings read from its side, the ones it comes from
// first, each once; one request by its id, kept, and nothing kept when MusicBrainz didn't answer.
const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const link = (type: string, direction: "forward" | "backward", n: number, title: string) => ({
  type,
  direction,
  "target-type": "recording",
  recording: {
    id: id(n),
    title,
    "artist-credit": [{ name: "Some", joinphrase: " & " }, { name: "One" }],
  },
});

describe("lineage", () => {
  // MusicBrainz's own answer for Blur's "Song 2" (asked 2026-11-30): the original, so its remixes
  // are remixed as, never a remix of, and the recordings that sample or mash it up are where it
  // went
  const song2 = JSON.parse(
    readFileSync(
      join(__dirname, "__fixtures__", "musicbrainz-recording-song-2-recording-rels.json"),
      "utf8",
    ),
  ) as unknown;

  it("reads a real recording's remixes, samples and mash-ups from its own side", () => {
    const lines = lineageIn(song2);
    expect(lines.some((l) => l.kind === "remix-of")).toBe(false);
    expect(lines.filter((l) => l.kind === "remixed-as").map((l) => [l.title, l.artist])).toEqual([
      ["Song 2", "Phil Mac & The Bellinis"],
      ["Song 2", "Shakaboyd"],
      ["Song 2 (Beatsmack Remix)", "Blur"],
    ]);
    // its twelve mash-ups come first in the answer and no longer crowd the rest out
    expect(lines.map((l) => l.kind)).toEqual([
      "remixed-as",
      "remixed-as",
      "remixed-as",
      "sampled-in",
      "mashed-up-in",
      "mashed-up-in",
      "mashed-up-in",
      "mashed-up-in",
    ]);
  });

  it("puts where a recording comes from first, each other recording once a kind", () => {
    // the remix's own side: the link to its original points forward
    const lines = lineageIn({
      relations: [
        link("samples material", "backward", 2, "Later Hit"),
        link("remix", "forward", 1, "Original"),
        link("remix", "forward", 1, "Original"),
        { type: "producer", "target-type": "artist", artist: { name: "Someone" } },
      ],
    });
    expect(lines.map((l) => [l.kind, l.title, l.artist])).toEqual([
      ["remix-of", "Original", "Some & One"],
      ["sampled-in", "Later Hit", "Some & One"],
    ]);
  });

  it("asks once by the recording's id, keeps the answer, and keeps nothing unanswered", async () => {
    let asked = 0;
    const ok = (url: string): Promise<Fetched> => {
      asked++;
      expect(url).toContain("inc=recording-rels+work-rels+artist-credits");
      return Promise.resolve({
        kind: "ok",
        body: { relations: [link("remix", "backward", 3, "Night Mix")] },
      });
    };
    expect((await recordingLineage(id(10), ok))?.map((l) => l.kind)).toEqual(["remixed-as"]);
    await recordingLineage(id(10), ok);
    expect(asked).toBe(1);
    const down = (): Promise<Fetched> => Promise.resolve({ kind: "error" });
    expect(await recordingLineage(id(11), down)).toBeNull();
    expect(await recordingLineage("not-an-id", ok)).toBeNull();
  });
  it("keeps the other recording's artist's id when one artist alone is credited, never a shared credit's", () => {
    const solo = {
      type: "samples material",
      direction: "forward",
      "target-type": "recording",
      recording: {
        id: id(9),
        title: "Alone",
        "artist-credit": [{ name: "Solo", artist: { id: id(90) } }],
      },
    };
    const lines = lineageIn({ relations: [solo, link("remix", "forward", 8, "Shared")] });
    expect(lines.find((l) => l.title === "Alone")?.artistId).toBe(id(90));
    expect(lines.find((l) => l.title === "Shared")?.artistId).toBeNull();
  });

  it("gives a line the library's copy by its whole title and its artist, never the original for a remix", () => {
    const node = (nodeId: string, title: string, artist: string): MediaNode =>
      ({ id: nodeId, title, artist }) as MediaNode;
    const pools = [
      {
        udn: "s",
        albums: [],
        tracks: [
          node("original", "Slack", "Saltmarsh"),
          node("another", "Borrowed Light", "Somebody Else"),
          node("theirs", "Borrowed Light", "Dee Sampler"),
        ],
      },
    ] as unknown as MediaIndexPools[];
    const line = (title: string, artist: string | null): LineageLine => ({
      kind: "sampled-in",
      title,
      artist,
      recording: title,
    });
    const lines = [
      line("Slack (Night Mix)", "Saltmarsh"),
      line("Borrowed Light", "Dee Sampler"),
      line("Slack", null),
    ];
    expect(withLineCopies(lines, pools).map((l) => l.copy?.id ?? null)).toEqual([
      null,
      "theirs",
      null,
    ]);
  });
});
