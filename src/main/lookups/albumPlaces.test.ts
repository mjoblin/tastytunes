import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { placesOf } from "./albumPlaces";
import type { MbReleaseAnswer } from "./releaseMatch";

// Where it was made, from a matched release's kept answer: its recordings' and its own links to
// places, as MusicBrainz answers them (Say It Ain't So's: Electric Lady Studios, Greenwich Village,
// recorded and mixed August to September 1993).
type Place = { name: string; area: { name: string } | null };
const electricLady: Place = { name: "Electric Lady Studios", area: { name: "Greenwich Village" } };
const at = (type: string, place: Place = electricLady, begin = "1993-08", end = "1993-09") => ({
  type,
  "target-type": "place",
  begin,
  end,
  place,
});
const track = (n: number, relations: unknown[]) => ({
  position: n,
  title: `Song ${n}`,
  recording: { id: `r${n}`, relations },
});

describe("where it was made, from a real answer", () => {
  // MusicBrainz's answer for the Blue Album's 2004 deluxe edition (asked 2026-11-30): two discs,
  // recorded and mixed at Electric Lady Studios in Greenwich Village, mastered at Sterling Sound
  const deluxe = JSON.parse(
    readFileSync(
      join(__dirname, "__fixtures__", "musicbrainz-release-weezer-blue-album-2004-deluxe.json"),
      "utf8",
    ),
  ) as MbReleaseAnswer;

  it("names its places with their areas and dates, and a set's discs", () => {
    const got = placesOf(deluxe)!;
    expect(got.tracks).toBe(24);
    expect(got.discs).toEqual([10, 14]);
    // the earliest recording is disc 2's live takes, at Loyola Marymount University (1993-04-15);
    // the album proper at Electric Lady
    expect(got.places.find((p) => p.role === "Recorded at")?.place).toBe(
      "Loyola Marymount University",
    );
    const recorded = got.places.find(
      (p) => p.role === "Recorded at" && p.place === "Electric Lady Studios",
    );
    expect(recorded).toMatchObject({
      place: "Electric Lady Studios",
      area: "Greenwich Village",
      begin: "1993-08",
    });
    // the release's own link is on every track
    expect(got.places.find((p) => p.place === "Sterling Sound")?.on).toHaveLength(24);
    // recorded before mixed before mastered
    const order = got.places.map((p) => p.role);
    expect(order.indexOf("Recorded at")).toBeLessThan(order.indexOf("Mastered at"));
  });

  it("names only where a copy's own disc of the set was made", () => {
    const first = placesOf(deluxe, 1)!;
    expect(first.tracks).toBe(10);
    expect(first.discs).toBeUndefined();
    expect(first.places.some((p) => p.place === "Loyola Marymount University")).toBe(false);
    expect(placesOf(deluxe, 2)!.places.map((p) => p.place)).toContain(
      "Loyola Marymount University",
    );
  });
});

describe("where it was made", () => {
  it("is each role a place its dates once, the tracks made there, recorded before mixed before mastered", () => {
    const answer = {
      id: "rel",
      relations: [at("mastered at", { name: "Sterling Sound", area: null }, "1994-02", "1994-02")],
      media: [
        {
          position: 1,
          tracks: [
            track(1, [at("mixed at"), at("recorded at")]),
            track(2, [at("recorded at")]),
            track(3, [at("recorded at", { name: "Other Room", area: null }, "1993-10", "1993-10")]),
          ],
        },
      ],
    } as unknown as MbReleaseAnswer;
    const found = placesOf(answer);
    expect(found?.tracks).toBe(3);
    expect(found?.places.map((p) => [p.role, p.place, p.area, p.begin, p.end, p.on])).toEqual([
      ["Recorded at", "Electric Lady Studios", "Greenwich Village", "1993-08", "1993-09", [0, 1]],
      ["Recorded at", "Other Room", null, "1993-10", "1993-10", [2]],
      ["Mixed at", "Electric Lady Studios", "Greenwich Village", "1993-08", "1993-09", [0]],
      ["Mastered at", "Sterling Sound", null, "1994-02", "1994-02", [0, 1, 2]],
    ]);
  });

  it("is nothing when MusicBrainz links no place", () => {
    const answer = {
      id: "rel",
      media: [{ position: 1, tracks: [track(1, [{ type: "producer", "target-type": "artist" }])] }],
    } as unknown as MbReleaseAnswer;
    expect(placesOf(answer)).toBeNull();
  });
});
