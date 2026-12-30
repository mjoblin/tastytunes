import { mbidOf } from "@shared/mbid";
import { isRecord } from "@shared/guards";
import {
  favoriteContentKey,
  heartFacts,
  type Favorite,
  type FavoriteMedia,
  type MediaIndexPools,
} from "@shared/model";
import { matchOf } from "../data/albumMatches";
import { getSettings } from "../data/persist";
import { getSecret, hasSecret } from "../data/secrets";
import { pools as indexPools } from "../media/mediaIndex";
import { heartsWaiting, holdHeart, letHeartGo, letHeartsGo, type WaitingHeart } from "./lbWaiting";
import { LB, postWithToken, refusedForGood, TELL_AGAIN_MS } from "./listenbrainz";
import { getJson } from "./mb";
import { matchedTrackOf } from "./releaseTrack";

/**
 * HEARTS, TOLD TO LISTENBRAINZ (0.20.0): a track hearted here is marked as loved there, and a heart
 * taken back is taken back there, with the listener's token and behind a switch of its own that
 * starts off. Tracks alone, since ListenBrainz loves recordings, and only the hearts made from then
 * on. A recording is named by its MusicBrainz id: the one the library's matched album already says,
 * else ListenBrainz's own answer for the track's names; a track neither knows is not sent.
 * One goes at a time and the last word on a track is the one sent, so a heart taken straight back
 * never lands the wrong way round. One ListenBrainz couldn't be told of is kept (lookups/lbWaiting)
 * and tried again; one it refuses is let go.
 */
let sending = false;
/** A heart changed since the sending under way began. */
let changed = false;
let retry: NodeJS.Timeout | null = null;

const enabled = (): boolean => getSettings().lbHearts && hasSecret("lbToken");

/** The recording's id by the library's own copy of the track, from its album's kept release alone:
 *  nothing is asked of MusicBrainz for a heart. */
async function recordingHeld(
  track: FavoriteMedia,
  pools: readonly MediaIndexPools[],
): Promise<string | null> {
  if (!track.artist) return null;
  const { title, artist, album, durationSecs } = track;
  const on = await matchedTrackOf(
    { title, artist, album, duration: durationSecs ?? null, facts: heartFacts(track) },
    false,
    null,
    {
      pools: () => pools,
      match: (album) => Promise.resolve((album.copy && matchOf(album.copy)) ?? null),
      ask: () => Promise.resolve({ kind: "error" }),
    },
  );
  return mbidOf(on?.track.recording?.id);
}

/** The recording ListenBrainz finds by the names; null when it knows none, undefined when it
 *  couldn't be asked. */
async function recordingNamed(track: FavoriteMedia): Promise<string | null | undefined> {
  const token = await getSecret("lbToken");
  if (!token || !track.artist) return null;
  const names = new URLSearchParams({ artist_name: track.artist, recording_name: track.title });
  if (track.album) names.set("release_name", track.album);
  const got = await getJson(
    "listenbrainz",
    `${LB}/1/metadata/lookup/?${names.toString()}`,
    undefined,
    undefined,
    token,
  );
  if (got.kind === "error") return refusedForGood(got.status) ? null : undefined;
  return got.kind === "ok" && isRecord(got.body) ? mbidOf(got.body.recording_mbid) : null;
}

/** Whether the heart is settled: told, refused, or not a track ListenBrainz knows. */
async function told({ track, loved }: WaitingHeart): Promise<boolean> {
  const id = (await recordingHeld(track, indexPools())) ?? (await recordingNamed(track));
  if (id === undefined) return false;
  if (id === null) return true;
  const res = await postWithToken("/1/feedback/recording-feedback", {
    recording_mbid: id,
    score: loved ? 1 : 0,
  });
  return res != null && (res.ok || refusedForGood(res.status));
}

async function send(): Promise<void> {
  if (sending) return;
  sending = true;
  if (retry) clearTimeout(retry);
  retry = null;
  try {
    // what is there now, each once, and again when a heart changed meanwhile: one that fails waits
    // for the next time
    do {
      changed = false;
      for (const heart of heartsWaiting()) {
        // switched off, what waited is let go: only hearts made while it is on are told
        if (!getSettings().lbHearts) return letHeartsGo();
        if (!enabled()) return;
        if (!heartsWaiting().includes(heart)) continue;
        const done = await told(heart).catch(() => false);
        if (done && heartsWaiting().includes(heart)) letHeartGo(heart.track);
      }
    } while (changed);
  } finally {
    sending = false;
  }
  if (heartsWaiting().length === 0) return;
  retry = setTimeout(() => void send(), TELL_AGAIN_MS);
  retry.unref?.();
}

/**
 * A heart made or taken back (device/collections, where every one of them goes). `hearts` is the
 * list as it now stands: another copy of the track still hearted keeps it loved.
 */
export function heartChanged(fav: Favorite | undefined, hearts: readonly Favorite[]): void {
  if (fav?.kind !== "track" || !fav.artist) return;
  // one changed while it isn't told leaves nothing out of date waiting
  if (!enabled()) return letHeartGo(fav);
  const key = favoriteContentKey(fav);
  holdHeart({ track: fav, loved: hearts.some((f) => favoriteContentKey(f) === key) });
  changed = true;
  void send();
}

/** The hearts the last run couldn't tell of, as the app starts. */
export function sendHeartsWaiting(): void {
  if (heartsWaiting().length > 0) void send();
}
