import type { SongVideo, TrackInfo } from "./model";
import { nameKey } from "./keys";

/**
 * WHAT THE TRACK TAB ADDS ABOUT A SONG (0.17.0-rc.5): its video, and where it first came out.
 * Pure, shared by the Track tab (which says them) and the export (which records them).
 */

/** A song's video on YouTube by its id there. The app links it and never asks YouTube anything. */
export const youtubeUrl = (id: string): string =>
  `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;

/** The video to link among a song's: the one Wikidata prefers, else the one whose length is
 *  nearest the track's, else the first. */
export function songVideo(
  videos: readonly SongVideo[],
  durationSecs: number | null,
): SongVideo | null {
  const preferred = videos.find((v) => v.preferred);
  if (preferred) return preferred;
  if (durationSecs != null) {
    const timed = videos.filter((v) => v.secs != null);
    if (timed.length)
      return timed.reduce((best, v) =>
        Math.abs((v.secs as number) - durationSecs) < Math.abs((best.secs as number) - durationSecs)
          ? v
          : best,
      );
  }
  return videos[0] ?? null;
}

/** An album's title without what a release adds to it ("Blur (Remastered)", "Blur [Disc 1]"), as
 *  a key: so the album a song first came out on is the one playing whatever edition it is. */
export function albumCoreKey(title: string): string {
  return nameKey(title.replace(/(\s*[([][^)\]]*[)\]])+\s*$/, "") || title);
}

/** The year a date string starts with ("1997-01-29", "1997"), or null. */
export function yearOf(date: string | null | undefined): number | null {
  const y = /^(\d{4})/.exec(date ?? "")?.[1];
  return y ? Number(y) : null;
}

/**
 * Where the song first came out, said only where it adds something to the album playing: its
 * year (MusicBrainz's, for the recording) when the playing album came out another year, and the
 * album's name (Wikidata's, mostly for singles) when it is another album. Null otherwise, or
 * when neither can be told.
 */
export function firstRelease(
  info: Pick<TrackInfo, "firstReleased" | "albumYear" | "wikidataFacts">,
  playingAlbum: string | null,
): { year: number; album: string | null } | null {
  const year = yearOf(info.firstReleased);
  if (year == null) return null;
  const original = info.wikidataFacts?.album?.name ?? null;
  const otherAlbum =
    original != null &&
    playingAlbum != null &&
    albumCoreKey(original) !== albumCoreKey(playingAlbum);
  const otherYear = info.albumYear != null && info.albumYear !== year;
  if (!otherAlbum && !otherYear) return null;
  return { year, album: otherAlbum ? original : null };
}
