import { describe, expect, it } from "vitest";
import type { MediaIndexPools, MediaNode, TrackOnCopy } from "@shared/model";
import { fromNode } from "@/lib/mediaRef";
import type { LinerHold } from "@/store";
import { copyOfHold, holdPlays } from "./heldCopy";
import type { LinerSubject } from "./useLinerSubject";

const track = (id: string, title: string, discNumber: number, durationSecs = 200): MediaNode =>
  ({
    id,
    title,
    artist: "Saltmarsh",
    album: "Tide Tables",
    serverUdn: "nas",
    discNumber,
    durationSecs,
  }) as MediaNode;
// two discs the library has as one album, a title on each
const tracks = [track("1", "Low Water", 1), track("2", "Slack", 1), track("3", "Low Water", 2)];
const album = {
  id: "a",
  title: "Tide Tables",
  artist: "Saltmarsh",
  serverUdn: "nas",
  copy: { key: "saltmarsh|tide tables|3|44100|16", tracks: 3, secs: 600 },
} as MediaNode;
const pools = [{ udn: "nas", albums: [album], tracks }] as unknown as MediaIndexPools[];
const on = (at: number): TrackOnCopy => ({ album, tracks, at });
const hold = (t: MediaNode): LinerHold => ({ track: fromNode(t) });
const plays = (title: string, album: string, more: Partial<LinerSubject> = {}): LinerSubject =>
  ({ title, artist: "Saltmarsh", album, playing: true, isRadio: false, ...more }) as LinerSubject;

describe("whether the track held is the one playing", () => {
  it("goes by its place on the album, whatever disc the streamer adds to the name", () => {
    const now = plays("Slack", "Tide Tables [Disc 1]");
    expect(holdPlays(hold(tracks[1]), on(1), now, on(1))).toBe(true);
    expect(holdPlays(hold(tracks[0]), on(0), now, on(1))).toBe(false);
  });

  it("tells two of one title apart", () => {
    const now = plays("Low Water", "Tide Tables");
    expect(holdPlays(hold(tracks[2]), on(2), now, on(2))).toBe(true);
    expect(holdPlays(hold(tracks[2]), on(2), now, on(0))).toBe(false);
  });

  it("goes by the names where the library has no one copy of both", () => {
    const now = plays("Slack", "Tide Tables");
    expect(holdPlays(hold(tracks[1]), null, now, null)).toBe(true);
    expect(holdPlays(hold(tracks[1]), null, plays("Slack", "Another"), null)).toBe(false);
  });

  it("is never so for a track no longer playing, a station, or an artist", () => {
    const at = [hold(tracks[1]), on(1)] as const;
    expect(holdPlays(...at, plays("Slack", "Tide Tables", { playing: false }), on(1))).toBe(false);
    expect(holdPlays(...at, plays("Slack", "Tide Tables", { isRadio: true }), on(1))).toBe(false);
    expect(holdPlays({ artist: "Saltmarsh" }, null, plays("Slack", "Tide Tables"), on(1))).toBe(
      false,
    );
  });

  it("is so for an album by its copy, whichever of its tracks plays", () => {
    const held = { album } as LinerHold;
    expect(holdPlays(held, on(-1), plays("Slack", "Tide Tables [Disc 1]"), on(1))).toBe(true);
    expect(holdPlays(held, on(-1), plays("Slack", "Tide Tables"), null)).toBe(false);
  });
});

describe("the library's copy of a track held", () => {
  it("has the track opened, not the first of its title", () => {
    expect(copyOfHold(hold(tracks[0]), pools)?.at).toBe(0);
    expect(copyOfHold(hold(tracks[2]), pools)?.at).toBe(2);
  });

  it("is found by its names where its id is another's", () => {
    expect(copyOfHold(hold({ ...tracks[1], id: "browsed" }), pools)?.at).toBe(1);
    expect(copyOfHold(hold({ ...tracks[1], serverUdn: "other" }), pools)?.at).toBe(1);
  });
});
