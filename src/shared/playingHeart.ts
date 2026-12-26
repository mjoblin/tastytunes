import { nameKey } from "./keys";
import { favoriteContentKey, type Favorite, type FavoriteMedia, type HeartItem } from "./model";
import { deriveNowPlaying } from "./nowPlaying";
import type { ZoneNowPlaying, ZonePlayState } from "./smoip";

/** A station TastyTunes started: the only record of the stream behind what plays, since play_state
 *  never carries its address. */
export interface StartedStation {
  url: string;
  name: string;
  favicon: string | null;
  radioBrowserUuid: string | null;
}

/** A favorite before the moment it is made. */
type Unmade<T> = Omit<T, "addedAt">;

/** What plays, as something that may be a favorite: a track or a station. */
export type PlayingHeart = {
  /** What it is, by its content: what a second screen sends back, so a tap made as the track
   *  changes never lands on the next one. */
  key: string;
} & (
  | { kind: "track"; favorite: FavoriteMedia | null; make: Unmade<FavoriteMedia> }
  | {
      kind: "station";
      favorite: Favorite | null;
      /** Null for a station TastyTunes didn't start: its heart can only be taken away. */
      make: Unmade<Extract<Favorite, { kind: "station" }>> | null;
    }
);

/**
 * THE HEART OF WHAT PLAYS, ONE RULE for the window's hearts (hooks/useNowPlayingHeart) and a second
 * screen's (main/app/display); null where there is nothing to make a favorite of.
 *
 * - A TRACK needs a title and an artist. play_state carries no object id for what the streamer is
 *   playing, so the favorite is its content and its copy's facts, found on a server again when it
 *   is played.
 * - A STATION needs an address to play it by, and play_state never carries one. So a stream has a
 *   heart only when TastyTunes started it (`started`) or it is already a favorite, when the heart
 *   is there to be taken away. That asymmetry is the whole subtlety here.
 */
export function playingHeart({
  playState,
  nowPlaying,
  favorites,
  started,
  carried,
}: {
  playState: ZonePlayState | null;
  nowPlaying: ZoneNowPlaying | null;
  favorites: readonly Favorite[];
  started: StartedStation | null;
  /** The favorite this copy carries (shared/model heartOf, against the library as the asker has it). */
  carried(item: HeartItem): FavoriteMedia | null;
}): PlayingHeart | null {
  const meta = deriveNowPlaying(playState, nowPlaying);
  const md = playState?.metadata;
  if (meta.track?.artist) {
    const make: Unmade<FavoriteMedia> = {
      kind: "track",
      title: meta.track.title,
      artist: meta.track.artist,
      album: meta.track.album,
      artUrl: meta.artUrl ?? null,
      serverUdn: null,
      serverName: null,
      objectId: null,
      titlePath: null,
      durationSecs: md?.duration ?? null,
      // which copy is playing (0.13.0): a heart is per copy
      rate: md?.sample_rate ?? null,
      bits: md?.bit_depth ?? null,
    };
    return { kind: "track", key: favoriteContentKey(make), favorite: carried(make), make };
  }
  const name = meta.isRadio ? ((md?.station ?? md?.name)?.trim() ?? null) : null;
  if (!name) return null;
  const same = (n: string): boolean => nameKey(n) === nameKey(name);
  const favorite = favorites.find((f) => f.kind === "station" && same(f.name)) ?? null;
  const make = started && same(started.name) ? { kind: "station" as const, ...started } : null;
  if (!favorite && !make) return null;
  return { kind: "station", key: `station:${nameKey(name)}`, favorite, make };
}
