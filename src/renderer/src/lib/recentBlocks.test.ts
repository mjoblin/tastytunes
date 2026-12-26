import { describe, expect, it } from "vitest";
import type { RecentTrack } from "@shared/model";
import { buildBlocks, byDay, songText } from "./recentBlocks";

const NOON = new Date(2026, 5, 10, 12).getTime();
const HOUR = 3_600_000;
const play = (title: string | null, more: Partial<RecentTrack> = {}): RecentTrack => ({
  at: NOON,
  title,
  artist: "The Band",
  album: null,
  station: null,
  artUrl: null,
  source: null,
  sourceId: null,
  queueId: null,
  isRadio: false,
  radioId: null,
  session: null,
  ...more,
});
const onAir = (title: string | null, at = NOON): RecentTrack =>
  play(title, { at, artist: null, station: "Harbour FM", isRadio: true, session: "radio:h" });

describe("the recent list in groups", () => {
  it("keeps a session together and each queued track on its own", () => {
    const blocks = buildBlocks([play("Two"), play("One"), onAir("Song B"), onAir("Song A")]);
    expect(blocks.map((b) => b.entries.map((e) => e.title))).toEqual([
      ["Two"],
      ["One"],
      ["Song B", "Song A"],
    ]);
  });

  it("starts a session again when something else played between", () => {
    const blocks = buildBlocks([onAir("C"), play("Between"), onAir("A", NOON - HOUR)]);
    expect(blocks).toHaveLength(3);
    expect(new Set(blocks.map((b) => b.id)).size).toBe(3);
  });

  it("leaves a session's songless lines out once it has a song, and keeps one when it has none", () => {
    expect(buildBlocks([onAir(null), onAir("A")])[0].entries.map((e) => e.title)).toEqual(["A"]);
    expect(buildBlocks([onAir(null), onAir(null)])[0].entries).toHaveLength(1);
  });

  it("files each block under the day its newest was played", () => {
    const days = byDay(
      buildBlocks([
        play("Now"),
        play("This morning", { at: NOON - 3 * HOUR }),
        play("Last night", { at: NOON - 14 * HOUR }),
      ]),
      NOON,
    );
    expect(days.map((d) => [d.label, d.blocks.length])).toEqual([
      ["Today", 2],
      ["Yesterday", 1],
    ]);
  });

  it("says a station's song as it was sent, a track with its artist", () => {
    expect(songText(onAir("Band - Song"))).toBe("Band - Song");
    expect(songText(play("Song"))).toBe("Song — The Band");
    expect(songText(play(null, { artist: null }))).toBeNull();
  });
});
