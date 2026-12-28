import { describe, expect, it } from "vitest";
import { isInputPreset, isStationPreset, litPresetIds, type LitInput } from "./litPresets";
import type { PresetItem, ZonePlayState } from "./smoip";

const radio = (id: number, rid: number): PresetItem =>
  ({
    id,
    name: `Station ${id}`,
    type: "Radio",
    class: "stream.radio",
    airable_radio_id: rid,
    is_playing: false,
  }) as PresetItem;
const album = (id: number, name: string, art: string): PresetItem =>
  ({
    id,
    name,
    type: "UPnP",
    class: "stream.media.upnp",
    art_url: art,
    is_playing: false,
  }) as PresetItem;

const base = (
  playState: Partial<ZonePlayState> | null,
  more: Partial<LitInput> = {},
): LitInput => ({
  zoneState: null,
  nowPlaying: null,
  playState: playState as ZonePlayState | null,
  queue: null,
  systemInfo: null,
  systemPower: { power: "ON" },
  waking: false,
  lastRecalledPresetId: null,
  deadPresets: [],
  queueSignatures: {},
  ...more,
});

describe("which presets are playing (one rule, the window's and another screen's)", () => {
  const items = [radio(1, 100), radio(2, 200), album(3, "Amber Nights", "http://nas/a.jpg")];

  it("lights a station by its radio id, and an album by its picture", () => {
    expect([...litPresetIds(items, base({ metadata: { radio_id: 200 } as never }))]).toEqual([2]);
    expect([
      ...litPresetIds(
        items,
        base({ metadata: { art_url: "http://nas/a.jpg?x=1", album: "Other" } as never }),
      ),
    ]).toEqual([3]);
  });

  it("lights nothing while the streamer sleeps or wakes", () => {
    const ps = { metadata: { radio_id: 200 } as never };
    expect(litPresetIds(items, base(ps, { systemPower: { power: "NETWORK" } })).size).toBe(0);
    expect(litPresetIds(items, base(ps, { waking: true })).size).toBe(0);
  });

  it("never lights a preset whose recall came to nothing", () => {
    expect(
      litPresetIds(items, base({ metadata: { radio_id: 200 } as never }, { deadPresets: [2] }))
        .size,
    ).toBe(0);
  });

  it("lights the app's own last recall while what plays still matches it", () => {
    const twin = [radio(1, 100), radio(4, 100)];
    expect([
      ...litPresetIds(
        twin,
        base({ metadata: { radio_id: 100 } as never }, { lastRecalledPresetId: 4 }),
      ),
    ]).toEqual([4]);
  });
});

describe("an album preset with the queue around the track", () => {
  const items = [album(3, "Amber Nights", "http://nas/a.jpg")];
  const track = (id: number, albumName: string, art: string) => ({
    id,
    position: id,
    metadata: { title: `Track ${id}`, album: albumName, art_url: art },
  });
  const playing = { queue_id: 2, metadata: { album: "Amber Nights", art_url: "http://nas/a.jpg" } };

  it("lights while the queue around the track is that album", () => {
    const queue = {
      play_id: 2,
      items: [
        track(1, "Amber Nights", "http://nas/a.jpg"),
        track(2, "Amber Nights", "http://nas/a.jpg"),
      ],
    };
    expect([...litPresetIds(items, base(playing as never, { queue: queue as never }))]).toEqual([
      3,
    ]);
  });

  it("stays dark for a track of it dropped into another queue", () => {
    const queue = {
      play_id: 2,
      items: [
        track(1, "Other Album", "http://nas/o.jpg"),
        track(2, "Amber Nights", "http://nas/a.jpg"),
        track(3, "Other Album", "http://nas/o.jpg"),
      ],
    };
    expect(litPresetIds(items, base(playing as never, { queue: queue as never })).size).toBe(0);
  });

  it("lights for the track alone in the queue, or a queue it can't read", () => {
    const alone = { play_id: 2, items: [track(2, "Amber Nights", "http://nas/a.jpg")] };
    expect([...litPresetIds(items, base(playing as never, { queue: alone as never }))]).toEqual([
      3,
    ]);
    expect([...litPresetIds(items, base(playing as never))]).toEqual([3]);
  });
});

describe("a streaming service's preset", () => {
  it("lights by its flag only while its own service is what plays", () => {
    const spotify = {
      ...album(2, "Spotify: Good Songs", "https://covers.test/a"),
      type: "Spotify",
      class: "stream.service.spotify",
      is_playing: true,
    } as PresetItem;
    const on = (source: string) =>
      litPresetIds([spotify], base({ metadata: null }, { zoneState: { source } as never }));
    expect([...on("SPOTIFY")]).toEqual([2]);
    // the flag the streamer leaves on when it goes to another source
    for (const other of ["AIRPLAY", "TIDAL", "IR", "HDMI1", "MEDIA_PLAYER"])
      expect(on(other).size, other).toBe(0);
  });
});

describe("a station's preset", () => {
  it("is one with an airable id, or saved from the Radio screen, never an album's", () => {
    expect(isStationPreset(radio(1, 100))).toBe(true);
    const byUrl = { ...radio(2, 0), airable_radio_id: null, type: "Radio", class: null };
    expect(isStationPreset(byUrl as PresetItem)).toBe(true);
    expect(isStationPreset(album(3, "Amber Nights", "http://nas/a.jpg"))).toBe(false);
    const tidal = { ...album(4, "Mix", "x"), type: "TIDAL", class: "stream.service.tidal" };
    expect(isStationPreset(tidal as PresetItem)).toBe(false);
  });
});

describe("an input's preset", () => {
  it("is the streamer's Input type or an input's class, never an album's, a station's or a service's", () => {
    const tv = { id: 1, name: "TV ARC", type: "Input", class: "digital.arc", art_url: null };
    expect(isInputPreset(tv as PresetItem)).toBe(true);
    expect(isInputPreset({ ...tv, type: null, class: "analogue.rca" } as PresetItem)).toBe(true);
    expect(isInputPreset(album(3, "Amber Nights", "http://nas/a.jpg"))).toBe(false);
    expect(isInputPreset(radio(1, 100))).toBe(false);
    const tidal = { ...album(4, "Mix", "x"), type: "TIDAL", class: "stream.service.tidal" };
    expect(isInputPreset(tidal as PresetItem)).toBe(false);
  });
});
