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

/** Whether the recording is not the song's own first performance, as MusicBrainz marks its link
 *  to the song: a cover, or a live take. The song's video and the album it first came out on are
 *  the original's, so they are not this recording's to show. */
function anotherPerformance(info: Pick<TrackInfo, "performance">): boolean {
  return (info.performance ?? []).some((a) => a === "cover" || a === "live");
}

/** The song's video for this recording (0.17.0-rc.5): songVideo's pick, none for a cover or a
 *  live take, nor for a re-recording (Wikidata's year for the song and the recording's both known
 *  and different): the video is the original's. The Track tab and the export both take it here. */
export function recordingVideo(
  info: Pick<TrackInfo, "firstReleased" | "performance" | "wikidataFacts">,
  durationSecs: number | null,
): SongVideo | null {
  if (anotherPerformance(info)) return null;
  const songYear = info.wikidataFacts?.released?.year ?? null;
  const recordingYear = yearOf(info.firstReleased);
  if (songYear != null && recordingYear != null && songYear !== recordingYear) return null;
  return songVideo(info.wikidataFacts?.videos ?? [], durationSecs);
}

/** The album the song first came out on, by Wikidata's name, only when it is this recording's
 *  album too: Wikidata dates the song to the recording's year, and the recording is not a cover
 *  or a live take. Otherwise null (the song's album would be another recording's). */
export function songAlbum(
  info: Pick<TrackInfo, "firstReleased" | "performance" | "wikidataFacts">,
): string | null {
  const name = info.wikidataFacts?.album?.name ?? null;
  if (!name || anotherPerformance(info)) return null;
  const year = yearOf(info.firstReleased);
  return year != null && info.wikidataFacts?.released?.year === year ? name : null;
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
 * album's name (songAlbum: Wikidata's, mostly for singles, and only when it is this recording's)
 * when it is another album. Null otherwise, or
 * when neither can be told.
 */
export function firstRelease(
  info: Pick<TrackInfo, "firstReleased" | "albumYear" | "performance" | "wikidataFacts">,
  playingAlbum: string | null,
): { year: number; album: string | null } | null {
  const year = yearOf(info.firstReleased);
  if (year == null) return null;
  const original = songAlbum(info);
  const otherAlbum =
    original != null &&
    playingAlbum != null &&
    albumCoreKey(original) !== albumCoreKey(playingAlbum);
  const otherYear = info.albumYear != null && info.albumYear !== year;
  if (!otherAlbum && !otherYear) return null;
  return { year, album: otherAlbum ? original : null };
}
