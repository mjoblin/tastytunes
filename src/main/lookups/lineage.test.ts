import { describe, expect, it } from "vitest";
import type { Fetched } from "./mb";
import { lineageIn, recordingLineage } from "./lineage";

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
  it("reads remixes, samples and mash-ups from the recording's side, where it comes from first", () => {
    const lines = lineageIn({
      relations: [
        link("samples material", "backward", 2, "Later Hit"),
        link("remix", "backward", 1, "Original"),
        link("remix", "backward", 1, "Original"),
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
      expect(url).toContain("inc=recording-rels+artist-credits");
      return Promise.resolve({
        kind: "ok",
        body: { relations: [link("remix", "forward", 3, "Night Mix")] },
      });
    };
    expect((await recordingLineage(id(10), ok))?.map((l) => l.kind)).toEqual(["remixed-as"]);
    await recordingLineage(id(10), ok);
    expect(asked).toBe(1);
    const down = (): Promise<Fetched> => Promise.resolve({ kind: "error" });
    expect(await recordingLineage(id(11), down)).toBeNull();
    expect(await recordingLineage("not-an-id", ok)).toBeNull();
  });
});
