import { describe, expect, it } from "vitest";
import type { ZonePlayState } from "@shared/smoip";
import { PlayheadWatch } from "./playheadWatch";

const track = (queueId: number, title: string, duration = 200): ZonePlayState =>
  ({
    state: "play",
    queue_id: queueId,
    metadata: { title, artist: "Glass Orchard", duration },
  }) as unknown as ZonePlayState;

/** The positions fed in order; which of them were a start over. */
const over = (w: PlayheadWatch, ps: ZonePlayState, positions: number[]): number[] =>
  positions.filter((p) => w.startedOver(ps, p));

describe("a track that starts over on its own", () => {
  it("is told once each time, from the playhead alone", () => {
    const w = new PlayheadWatch();
    const song = track(7, "Low Water");
    expect(over(w, song, [0, 1, 2, 100, 197, 198, 199, 0, 1, 2, 3, 100])).toEqual([1]);
    expect(over(w, song, [198, 199, 200, 1, 2])).toEqual([1]);
  });

  it("is not a change of track, whichever of the playhead and the title comes first", () => {
    const w = new PlayheadWatch();
    expect(over(w, track(7, "Low Water"), [198, 199, 0])).toEqual([]);
    expect(over(w, track(8, "High Water"), [1, 2, 3])).toEqual([]);
    expect(over(w, track(8, "High Water"), [198, 199])).toEqual([]);
    expect(over(w, track(9, "Slack Water"), [0, 1, 2])).toEqual([]);
  });

  it("is not a seek back to the start from the middle, nor one from the end to the middle", () => {
    const w = new PlayheadWatch();
    const song = track(7, "Low Water");
    expect(over(w, song, [120, 0, 1, 2])).toEqual([]);
    expect(over(w, song, [197, 60, 61])).toEqual([]);
    expect(over(w, song, [1, 2])).toEqual([]);
  });

  it("is never told of what has no length or no position (a station, a blind AirPlay session)", () => {
    const w = new PlayheadWatch();
    const station = { state: "play", metadata: { title: "News", station: "One" } };
    expect(over(w, station as unknown as ZonePlayState, [10, 0, 1])).toEqual([]);
    expect(w.startedOver(track(7, "Low Water"), null)).toBe(false);
    expect(w.startedOver(null, 3)).toBe(false);
  });
});
