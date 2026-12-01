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
