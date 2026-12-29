import { nameKey } from "@shared/keys";
import {
  type MediaIndexPools,
  type MediaNode,
  type PlaylistItem,
  playAlbumKey,
  playKey,
  presetVolumeKey,
  savedArtKey,
} from "@shared/model";
import type { PresetItem } from "@shared/smoip";
import { trackIndexFor } from "@shared/queuePerformer";

/** A library album's preset, by its class: the streamer calls a library album's preset type
 *  "UPnP" (read 2026-10-17; the mock had "MEDIA"), a station "Radio", an input "Input", and a
 *  saved queue is a "MediaQueue" with a collage of covers. One home: the ⋯ menu's library verbs,
 *  the repair's fallbacks past the picture and the key its cover is looked for by. */
export function isAlbumPreset(preset: PresetItem): boolean {
  return (
    /^stream\.media/.test(preset.class ?? "") &&
    preset.type !== "MediaQueue" &&
    !(preset.art_urls && preset.art_urls.length > 1)
  );
}

const byTitle = new WeakMap<MediaIndexPools[], Map<string, Map<string, string>>>();
/** The artists with an album of each title, once per pools snapshot. */
function artistsOfTitle(pools: MediaIndexPools[], title: string): Map<string, string> | undefined {
  let made = byTitle.get(pools);
  if (!made) {
    made = new Map();
    for (const g of pools)
      for (const a of g.albums) {
        const artist = a.albumArtist ?? a.artist;
        if (!artist) continue;
        const k = nameKey(a.title);
        const of = made.get(k) ?? new Map<string, string>();
        of.set(nameKey(artist), artist);
        made.set(k, of);
      }
    byTitle.set(pools, made);
  }
  return made.get(nameKey(title));
}

/**
 * WHAT A PRESET'S COVER IS LOOKED FOR BY where its own is gone (libraryArtByKeys, then its album's from
 * elsewhere). The streamer's list says an album preset's name, the album's, and no artist: that is the
 * one the app kept when it saved the preset (settings.presetArtists), else the library's, where one
 * artist alone has an album so named. Null for a station, an input and a saved queue, whose name is no
 * album's, where nothing says whose album it is, and until the library is read (null pools).
 */
export function presetArtKey(
  preset: PresetItem,
  kept: Readonly<Record<string, string>>,
  streamer: string | null | undefined,
  pools: MediaIndexPools[] | null,
): string | null {
  if (!pools || !isAlbumPreset(preset) || !preset.name || preset.id == null) return null;
  const said = kept[presetVolumeKey(streamer, preset.id)] as string | undefined;
  const artists = artistsOfTitle(pools, preset.name);
  if (said && !artists?.has(nameKey(said))) {
    // a track's preset has the track's name: its cover is its album's
    const by = (n: MediaNode): boolean =>
      nameKey(n.artist) === nameKey(said) || nameKey(n.albumArtist) === nameKey(said);
    const track = trackIndexFor(pools).get(preset.name)?.find(by);
    if (track?.album)
      return savedArtKey({ kind: "track", title: track.title, artist: said, album: track.album });
  }
  const artist = said ?? (artists?.size === 1 ? [...artists.values()][0] : null);
  return artist ? savedArtKey({ kind: "album", title: preset.name, artist, album: null }) : null;
}

/**
 * The tracks a playlist's pictures are taken from: one for each of its first covers, in its order,
 * then, short of `most`, one of each album whose tracks were saved with none. A list draws the first,
 * the Playlists screen a stack of three.
 */
export function playlistFaces(items: readonly PlaylistItem[], most: number): PlaylistItem[] {
  const albumOf = (i: PlaylistItem): string | null =>
    playAlbumKey(playKey(i.title, i.artist, i.album));
  const urls = new Set<string>();
  const albums = new Set<string | null>([null]);
  const pictured: PlaylistItem[] = [];
  for (const i of items) {
    if (!i.artUrl) continue;
    albums.add(albumOf(i));
    if (urls.has(i.artUrl)) continue;
    urls.add(i.artUrl);
    pictured.push(i);
  }
  const bare = items.filter((i) => {
    const album = albumOf(i);
    if (i.artUrl || albums.has(album)) return false;
    albums.add(album);
    return true;
  });
  return [...pictured, ...bare].slice(0, most);
}
