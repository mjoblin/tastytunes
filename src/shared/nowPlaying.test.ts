import { describe, expect, it } from "vitest";
import { deriveNowPlaying } from "./nowPlaying";
import { framePlay, passingPlay } from "./passingPlay";
import type { ZoneNowPlaying, ZonePlayState } from "./smoip";

// The lines themselves are lib/format.test's, from before this had the display server and the
// covers for readers; here, whether what plays is a track, which every reader takes from it.
const ps = (metadata: object, state = "play"): ZonePlayState =>
  ({ state, queue_id: 1, metadata }) as unknown as ZonePlayState;
const track = (metadata: object, state?: string): unknown =>
  deriveNowPlaying(ps(metadata, state), null).track;

describe("whether what plays is a track", () => {
  it("is by its names, an artist or an album it lacks said as none", () => {
    const names = { title: "Song", artist: "Band", album: "Record" };
    expect(track({ ...names, class: "stream.media.upnp" })).toEqual(names);
    expect(track({ title: "Field Recording" })).toEqual({
      title: "Field Recording",
      artist: null,
      album: null,
    });
  });

  it("is never a station, a stopped disc, a wired input or nothing at all", () => {
    expect(track({ class: "stream.radio", station: "FM", title: "Band - Song" })).toBeNull();
    const disc = {
      class: "md.track.cd",
      title: "Tracks: 10 Length: 42:10",
      artist: "Band",
      album: "Record",
    };
    expect(track(disc, "stop")).toBeNull();
    expect(track(disc)).toMatchObject({ artist: "Band", album: "Record" });
    expect(track({})).toBeNull();
    expect(deriveNowPlaying(null, null).track).toBeNull();
  });
});

describe("the play the covers are kept for", () => {
  it("is read by the same lines, so a disc's table of contents never keys one", () => {
    const np = { display: { line1: "Tracks: 10 Length: 42:10" } } as unknown as ZoneNowPlaying;
    const p = framePlay(
      ps({
        class: "md.track.cd",
        source: "CD",
        title: "Tracks: 10 Length: 42:10",
        album: "Record",
      }),
      np,
    );
    expect(p).toMatchObject({ isRadio: false, sourceId: "CD", title: "Record", album: "Record" });
    expect(passingPlay(p)).toBe(true);
  });
});
