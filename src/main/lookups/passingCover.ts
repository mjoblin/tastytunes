import { playAlbumKey, playKey } from "@shared/model";
import type { ZoneNowPlaying, ZonePlayState } from "@shared/smoip";
import { getSettings } from "../data/persist";
import { fetchCoverArt } from "./coverArt";
import { framePlay, passingPlay, recentAlbumCoverGet, recentCoverGet } from "./recentArt";

/** What the streamer reports now, as the device manager's snapshot carries it. */
export interface PlayingFrames {
  playState?: ZonePlayState | null;
  nowPlaying?: ZoneNowPlaying | null;
}

/** The playing play, when it is a passing one (passingPlay: AirPlay, a cast, the streamer's own
 *  services): its key as the window and a second screen name it, its artist and its album. */
export function playingPassing(
  now: PlayingFrames,
): { key: string; artist: string | null; album: string | null } | null {
  const p = framePlay(now.playState ?? null, now.nowPlaying ?? null);
  if (!passingPlay(p)) return null;
  return { key: playKey(p.title, p.artist, p.album), artist: p.artist, album: p.album };
}

/**
 * THE COVER PAST THE STREAMER'S PICTURE, asked by a big surface (lib/bestArt, in the window and on
 * a second screen) once the streamer's own address has failed: the copy the app kept of this
 * play's cover, else one it kept of another track of the album, else, for the playing play only
 * and with Missing album art on, the album's cover from the Cover Art Archive. The streamer's
 * picture always wins: the surface asks this only when the address fails, the archive's answer is
 * kept apart from the streamer's copies (coverArt's own cache), and a copy captured later in the
 * track is told to every surface (the coverCaptured push), which asks again.
 */
export async function passingCover(key: string, now: PlayingFrames): Promise<string | null> {
  const own = recentCoverGet(key);
  if (own) return own;
  const album = playAlbumKey(key);
  const kin = album != null ? recentAlbumCoverGet(album) : null;
  if (kin) return kin;
  const playing = playingPassing(now);
  if (playing?.key !== key || !playing.artist || !playing.album) return null;
  return getSettings().albumArtLookup ? fetchCoverArt(playing.artist, playing.album) : null;
}
