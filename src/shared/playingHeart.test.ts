import { describe, expect, it } from "vitest";
import type { Favorite, FavoriteMedia } from "./model";
import { playingHeart, type StartedStation } from "./playingHeart";
import type { ZonePlayState } from "./smoip";

const plays = (metadata: object, state = "play"): ZonePlayState =>
  ({ state, queue_id: 1, metadata }) as unknown as ZonePlayState;
const heart = (
  playState: ZonePlayState | null,
  more: {
    favorites?: Favorite[];
    started?: StartedStation | null;
    carried?: FavoriteMedia | null;
  } = {},
) =>
  playingHeart({
    playState,
    nowPlaying: null,
    favorites: more.favorites ?? [],
    started: more.started ?? null,
    carried: () => more.carried ?? null,
  });

const song = { title: "Song", artist: "Band", album: "Record", duration: 200, sample_rate: 96000 };
const harbour: StartedStation = {
  url: "http://radio.example/harbour",
  name: "Harbour FM",
  favicon: null,
  radioBrowserUuid: "st-1",
};
const radio = plays({ class: "stream.radio", station: "harbour fm", title: "Someone - Tune" });

describe("the heart of what plays", () => {
  it("is a track's by its names and its copy's facts, and its key changes with the track", () => {
    const h = heart(plays(song));
    expect(h).toMatchObject({
      kind: "track",
      favorite: null,
      make: { title: "Song", artist: "Band", album: "Record", durationSecs: 200, rate: 96000 },
    });
    expect(heart(plays({ ...song, title: "Next" }))?.key).not.toBe(h?.key);
    const carried = { kind: "track", title: "Song" } as FavoriteMedia;
    expect(heart(plays(song), { carried })?.favorite).toBe(carried);
  });

  it("is a station's only when the app started it or it is a favorite already", () => {
    expect(heart(radio)).toBeNull();
    expect(heart(radio, { started: { ...harbour, name: "Another" } })).toBeNull();
    const started = heart(radio, { started: harbour });
    expect(started).toMatchObject({ kind: "station", favorite: null, make: harbour });
    const fav: Favorite = { kind: "station", addedAt: 1, ...harbour };
    // one the app didn't start can only be taken away
    const held = heart(radio, { favorites: [fav] });
    expect(held).toMatchObject({ kind: "station", favorite: fav, make: null });
    expect(held?.key).toBe(started?.key);
  });

  it("is none for nothing playing, a track with no artist, a stopped disc or a wired input", () => {
    expect(heart(null)).toBeNull();
    expect(heart(plays({ title: "Field Recording" }))).toBeNull();
    const disc = { class: "md.track.cd", title: "Tracks: 10 Length: 42:10", artist: "Band" };
    expect(heart(plays({ ...disc, album: "Record" }, "stop"))).toBeNull();
  });
});
