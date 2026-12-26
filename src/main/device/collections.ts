import type { PushMessage } from "@shared/ipc";
import { favoriteKey, type Playlist, type RecentTrack } from "@shared/model";
import type { ZoneNowPlaying, ZonePlayState } from "@shared/smoip";
import { isRadioMetadata, radioTrackTitle, trackTitle } from "@shared/smoip";
import { getSettings } from "../data/persist";
import { clearRecents, getRecents, recentKey, recordRecent, restoreRecents } from "../data/recents";
import { addFavorite, getFavorites, removeFavorite, updateFavorite } from "../data/favorites";
import {
  appendToPlaylist,
  createPlaylist,
  deletePlaylist,
  getPlaylists,
  renamePlaylist,
  restorePlaylist,
  setPlaylistItems,
} from "../data/playlists";
import {
  CAPTURE_DELAY_MS,
  RECAPTURE_MS,
  captureRecentArt,
  decorateRecents,
} from "../lookups/recentArt";
import { artHostTrust } from "../lookups/artFetch";
import { heartChanged } from "../lookups/lbHearts";

/** What the recents log reads off the device besides the play_state: the source and the streamer. */
export interface PlayContext {
  nowPlaying: ZoneNowPlaying | null;
  streamer: string | null;
}

/**
 * THE COLLECTIONS' WRITES (split out of DeviceManager in the 0.11.0 sweep): the recently
 * played log, favorites and playlists. Each mutates its bounded local file and pushes the
 * whole list, so every window sees it; the caller gets the list back. They were the device
 * manager's only for its push relay, which they borrow here.
 */
export class Collections {
  constructor(
    private readonly push: (msg: PushMessage) => void,
    /** The streamer connected now, whose pictures a capture may fetch (lookups/artFetch). */
    private readonly host: () => string | null = () => null,
  ) {}

  // ------------------------------------------------------------- recently played

  /**
   * Log each track that plays. recordRecent() collapses consecutive repeats and
   * merges in late-arriving art, so this can fire on every play_state push.
   */
  recordRecentlyPlayed(ps: ZonePlayState, ctx: PlayContext): void {
    // the Recent list can be switched off (Settings › History); what it holds stays until cleared
    if (!getSettings().recents) return;
    // Only log active playback: on connect (or wake) the device re-announces a
    // paused/stopped track's metadata, which must not become a phantom row.
    if (ps.state !== "play" && ps.state !== "buffering") return;
    const md = ps.metadata;
    if (!md) return;
    const isRadio = isRadioMetadata(md);
    const station = md.station ?? null;
    // Radio titles normalize through the shared helper (absent / station-echo
    // "songs" become null) so recording and matching can never drift.
    const title = isRadio ? radioTrackTitle(md) : trackTitle(md);
    if (!title && !station) return; // nothing identifiable to log

    const sourceId = md.source ?? ctx.nowPlaying?.source?.id ?? null;
    // Continuous sources (radio, AirPlay, Spotify, …) group into one session; a
    // queued local track has a queue_id and stays a discrete row of its own.
    const session =
      ps.queue_id != null
        ? null
        : isRadio
          ? `radio:${station ?? sourceId ?? ""}`
          : `src:${sourceId ?? "stream"}`;

    const entry: RecentTrack = {
      at: Date.now(),
      title,
      artist: md.artist ?? null,
      album: md.album ?? null,
      station,
      artUrl: md.art_url ?? null,
      source: ctx.nowPlaying?.source?.name ?? md.source ?? null,
      sourceId,
      queueId: ps.queue_id ?? null,
      isRadio,
      radioId: md.radio_id ?? null,
      session,
      streamer: ctx.streamer,
    };
    const { list, changed } = recordRecent(entry);
    // a transient picture (AirPlay, casting) is captured while its URL lives,
    // a beat on: the log can wait, and the streamer's small HTTP server
    // should not be asked for the same picture by the capture, the accent
    // and the hero at once (the startup burst, 2026-09-06). ONE second, not
    // three (2026-09-15): the URL dies with the app's session, and a restart
    // five seconds after a track change lost the capture to this wait plus
    // the cache's write delay — the user's AirPlay cover gone after a dev
    // restart while the streamer showed it. A second still clears the burst.
    if (changed) {
      // capture the head AS IT IS when the timer fires, not as it was: a second
      // frame for the same track may have replaced the cover URL meanwhile
      // (the AirPlay first-frame case), and the merge now takes the newer one
      // and again while it hasn't landed and the play is still the latest: the streamer can refuse
      // a passing cover for a whole track and come good partway through (RECAPTURE_MS)
      const key = recentKey(list[0]);
      const ask = (wait: number, next: number): void => {
        setTimeout(() => {
          const head = getRecents()[0];
          if (!head || recentKey(head) !== key) return;
          void captureRecentArt(head, artHostTrust(this.host())).then((kept) => {
            if (!kept && next < RECAPTURE_MS.length) ask(RECAPTURE_MS[next], next + 1);
          });
        }, wait);
      };
      ask(CAPTURE_DELAY_MS, 0);
    }
    if (changed) this.push({ kind: "recents", data: decorateRecents(list) });
  }

  /** The log again, with any picture captured since. */
  repushRecents(): void {
    this.push({ kind: "recents", data: decorateRecents(getRecents()) });
  }

  /** A passing cover's copy landed (the art cache's notifier): the log again, and the cover told
   *  (coverFound), so the streamer's picture wins (lib/bestArt). */
  captured(key: string): void {
    this.repushRecents();
    this.coverFound(key);
  }

  /** A better cover for a passing play is kept (its copy landed, or the archive answered an ask
   *  again, lookups/passingCover): every window and second screen told, so a big surface showing
   *  that play asks again. */
  coverFound(key: string): void {
    this.push({ kind: "coverCaptured", key });
  }

  clearRecents(): void {
    this.push({ kind: "recents", data: clearRecents() });
  }

  recentsRestore(list: Parameters<typeof restoreRecents>[0]): void {
    this.push({ kind: "recents", data: decorateRecents(restoreRecents(list)) });
  }

  /** The favorites and playlists changed on disk (a backup restored): every window hears both. A
   *  restored heart isn't one just given, so ListenBrainz isn't told of it (favoriteAdd). */
  restored(): void {
    this.push({ kind: "favorites", data: getFavorites() });
    this.push({ kind: "playlists", data: getPlaylists() });
  }

  // ------------------------------------------------------------------ favorites

  /** Favorites mutations live here so every window sees the push. */
  favoriteAdd(fav: Parameters<typeof addFavorite>[0]): ReturnType<typeof getFavorites> {
    const list = addFavorite(fav);
    heartChanged(fav, list);
    this.push({ kind: "favorites", data: list });
    return list;
  }

  // Playlist writes mirror the favorites verbs: mutate the bounded local file,
  // push the whole list, return it to the caller that asked.
  private pushPlaylists(list: ReturnType<typeof getPlaylists>): ReturnType<typeof getPlaylists> {
    this.push({ kind: "playlists", data: list });
    return list;
  }

  /** Returns the CREATED playlist (its stored name may have been uniquified). */
  playlistCreate(name: string, items: Parameters<typeof createPlaylist>[1]): Playlist {
    const { list, created } = createPlaylist(name, items);
    this.pushPlaylists(list);
    return created;
  }

  playlistRename(id: string, name: string): ReturnType<typeof getPlaylists> {
    return this.pushPlaylists(renamePlaylist(id, name));
  }

  playlistDelete(id: string): ReturnType<typeof getPlaylists> {
    return this.pushPlaylists(deletePlaylist(id));
  }

  playlistRestore(
    playlist: Parameters<typeof restorePlaylist>[0],
  ): ReturnType<typeof getPlaylists> {
    return this.pushPlaylists(restorePlaylist(playlist));
  }

  playlistSetItems(
    id: string,
    items: Parameters<typeof setPlaylistItems>[1],
  ): ReturnType<typeof getPlaylists> {
    return this.pushPlaylists(setPlaylistItems(id, items));
  }

  playlistAppend(
    id: string,
    items: Parameters<typeof appendToPlaylist>[1],
  ): ReturnType<typeof getPlaylists> {
    return this.pushPlaylists(appendToPlaylist(id, items));
  }

  favoriteRemove(key: string): ReturnType<typeof getFavorites> {
    const gone = getFavorites().find((f) => favoriteKey(f) === key);
    const list = removeFavorite(key);
    heartChanged(gone, list);
    this.push({ kind: "favorites", data: list });
    return list;
  }

  favoriteUpdate(
    key: string,
    patch: Parameters<typeof updateFavorite>[1],
  ): ReturnType<typeof getFavorites> {
    const list = updateFavorite(key, patch);
    this.push({ kind: "favorites", data: list });
    return list;
  }
}
