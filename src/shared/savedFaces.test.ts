import { describe, expect, it } from "vitest";
import {
  type MediaIndexPools,
  type MediaNode,
  type PlaylistItem,
  playAlbum,
  playKey,
  presetVolumeKey,
} from "@shared/model";
import type { PresetItem } from "@shared/smoip";
import { isAlbumPreset, playlistFaces, presetArtKey } from "@shared/savedFaces";

const node = (title: string, artist: string, more: Partial<MediaNode> = {}): MediaNode =>
  ({ id: title, title, artist, albumArtist: null, album: null, ...more }) as MediaNode;
const library = (albums: MediaNode[], tracks: MediaNode[] = []): MediaIndexPools => ({
  udn: "lib",
  serverName: "Library",
  albums,
  tracks,
  artists: [],
});
const preset = (name: string | null, more: Partial<PresetItem> = {}): PresetItem => ({
  id: 4,
  name,
  type: "UPnP",
  class: "stream.media.upnp",
  state: "OK",
  is_playing: false,
  art_url: null,
  airable_radio_id: null,
  ...more,
});
const kept = (artist: string): Record<string, string> => ({ [presetVolumeKey("evo", 4)]: artist });
/** Whose album the key is, in the words it was made of. */
const album = (key: string | null): unknown => key && playAlbum(key);

describe("presetArtKey", () => {
  const pools = [
    library([node("Amber Nights", "Neon Harbor"), node("Greatest Hits", "The Foxes")]),
  ];

  it("is the album's, by the artist kept when it was saved", () => {
    const key = presetArtKey(preset("Greatest Hits"), kept("The Hounds"), "evo", pools);
    expect(album(key)).toEqual(playAlbum(playKey(null, "The Hounds", "Greatest Hits")));
  });

  it("takes the library's artist where none was kept", () => {
    const key = presetArtKey(preset("Amber Nights"), {}, "evo", pools);
    expect(key).toBe(playKey(null, "Neon Harbor", "Amber Nights"));
  });

  it("goes by the album's own artist, not a guest's", () => {
    const guest = [library([node("Duets", "A Guest", { albumArtist: "Neon Harbor" })])];
    expect(presetArtKey(preset("Duets"), {}, "evo", guest)).toBe(
      playKey(null, "Neon Harbor", "Duets"),
    );
  });

  it("is one artist's in two libraries, and nobody's between two artists", () => {
    const twice = [...pools, library([node("Amber Nights", "Neon Harbor")])];
    expect(presetArtKey(preset("Amber Nights"), {}, "evo", twice)).not.toBeNull();
    const two = [...pools, library([node("Greatest Hits", "The Hounds")])];
    expect(presetArtKey(preset("Greatest Hits"), {}, "evo", two)).toBeNull();
  });

  it("is a track's album's, for a track saved to a preset", () => {
    const tracks = [
      node("Low Tide", "Someone Else", { album: "Elsewhere" }),
      node("Low Tide", "Neon Harbor", { album: "Amber Nights" }),
    ];
    const key = presetArtKey(preset("Low Tide"), kept("Neon Harbor"), "evo", [
      library(pools[0].albums, tracks),
    ]);
    expect(key).toBe(playKey("Low Tide", "Neon Harbor", "Amber Nights"));
  });

  it("goes by the slot of its own streamer", () => {
    expect(presetArtKey(preset("Unheard"), kept("The Hounds"), "another", pools)).toBeNull();
  });

  it("is none for a station, an input, a saved queue, one with no name, or a library not read", () => {
    const named = "Amber Nights";
    expect(
      presetArtKey(preset(named, { type: "Radio", class: "stream.radio" }), {}, "evo", pools),
    ).toBeNull();
    expect(
      presetArtKey(preset(named, { type: "Input", class: "digital.arc" }), {}, "evo", pools),
    ).toBeNull();
    expect(presetArtKey(preset(named, { type: "MediaQueue" }), {}, "evo", pools)).toBeNull();
    expect(presetArtKey(preset(null), {}, "evo", pools)).toBeNull();
    expect(presetArtKey(preset(named), kept("Neon Harbor"), "evo", null)).toBeNull();
  });
});

describe("isAlbumPreset", () => {
  it("is not a collage of covers", () => {
    expect(isAlbumPreset(preset("Amber Nights"))).toBe(true);
    expect(isAlbumPreset(preset("A queue", { art_urls: ["a", "b"] }))).toBe(false);
  });
});

describe("playlistFaces", () => {
  const item = (title: string, album: string | null, artUrl: string | null): PlaylistItem => ({
    title,
    artist: "Neon Harbor",
    album,
    artUrl,
    serverUdn: null,
    serverName: null,
    objectId: null,
  });
  const titles = (items: PlaylistItem[], most = 3): string[] =>
    playlistFaces(items, most).map((i) => i.title);

  it("is one track for each cover, in the playlist's order", () => {
    const items = [
      item("1", "A", "a"),
      item("2", "A", "a"),
      item("3", "B", "b"),
      item("4", "C", "c"),
      item("5", "D", "d"),
    ];
    expect(titles(items)).toEqual(["1", "3", "4"]);
    expect(titles(items, 1)).toEqual(["1"]);
  });

  it("puts albums saved with no cover after those with one, each once", () => {
    const items = [
      item("1", "A", null),
      item("2", "A", null),
      item("3", "B", "b"),
      item("4", "B", null),
      item("5", "C", null),
    ];
    expect(titles(items)).toEqual(["3", "1", "5"]);
  });

  it("passes over a track that names no album", () => {
    expect(titles([item("1", null, null)])).toEqual([]);
  });
});
