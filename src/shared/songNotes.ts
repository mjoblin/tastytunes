import type { SongVideo, TrackInfo } from "./model";
import { nameKey } from "./keys";

/**
 * WHAT THE TRACK TAB ADDS ABOUT A SONG (0.17.0-rc.5): its video, and where it first came out.
 * Pure, shared by the Track tab (which says them) and the export (which records them).
 */

/** A song's video on YouTube by its id there. The app links it and never asks YouTube anything. */
export const youtubeUrl = (id: string): string =>
  `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;

/** A YouTube search for a song, from a track's menu (0.17.0-rc.5): for any track, a known video
 *  or not. Only a link: the reader's click sends its artist and title, the app asks nothing. */
export const youtubeSearchUrl = (artist: string, title: string): string =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(`${artist} ${title}`)}`;

/** How far a video's length may be from the track's and still be its video: a music video adds an
 *  intro or a scene, so up to twice the track or down to half; past that it is another cut of the
 *  song (a live set, a documentary, an edit). */
const VIDEO_LENGTH_RATIO = 2;

/** The video to link among a song's: the one Wikidata prefers, else the one whose length is
 *  nearest the track's among those within VIDEO_LENGTH_RATIO of it, else one whose length isn't
 *  known; with every length known and none near, none (the Track tab then offers a search). With
 *  no track length to judge by, the first. */
export function songVideo(
  videos: readonly SongVideo[],
  durationSecs: number | null,
): SongVideo | null {
  const preferred = videos.find((v) => v.preferred);
  if (preferred) return preferred;
  if (durationSecs == null || durationSecs <= 0) return videos[0] ?? null;
  const near = videos.filter(
    (v) =>
      v.secs != null &&
      v.secs <= durationSecs * VIDEO_LENGTH_RATIO &&
      v.secs >= durationSecs / VIDEO_LENGTH_RATIO,
  );
  if (near.length)
    return near.reduce((best, v) =>
      Math.abs((v.secs as number) - durationSecs) < Math.abs((best.secs as number) - durationSecs)
        ? v
        : best,
    );
  return videos.find((v) => v.secs == null) ?? null;
}

type SongYears = Pick<TrackInfo, "firstReleased" | "performance" | "wikidataFacts">;

/** Whether the recording is another one than the song's original, whose video and first album
 *  those are (0.17.0-rc.5), the one test the video and the album both take: MusicBrainz marks
 *  its link to the song a cover or a live take, or it came out in a later year than Wikidata dates
 *  the song. Only later: an album's recording comes out before its single, often the calendar
 *  year before (Wikidata dates many songs by their single), while a re-recording, or a live take
 *  or cover left unmarked, comes out after the song. A year not known says nothing here. */
function anotherRecording(info: SongYears): boolean {
  if ((info.performance ?? []).some((a) => a === "cover" || a === "live")) return true;
  const songYear = info.wikidataFacts?.released?.year ?? null;
  const recordingYear = yearOf(info.firstReleased);
  return songYear != null && recordingYear != null && recordingYear > songYear;
}

/** The song's video for this recording (0.17.0-rc.5): songVideo's pick, none for another
 *  recording (the video is the original's). The Track tab and the export both take it here. */
export function recordingVideo(info: SongYears, durationSecs: number | null): SongVideo | null {
  if (anotherRecording(info)) return null;
  return songVideo(info.wikidataFacts?.videos ?? [], durationSecs);
}

/** The album the song first came out on, by Wikidata's name, only when it is this recording's
 *  album too: both years known (Wikidata's for the song, the recording's), and the recording not
 *  another one. Otherwise null (the song's album would be another recording's). */
export function songAlbum(info: SongYears): string | null {
  const name = info.wikidataFacts?.album?.name ?? null;
  if (!name || anotherRecording(info)) return null;
  const known = info.wikidataFacts?.released?.year != null && yearOf(info.firstReleased) != null;
  return known ? name : null;
}

/** The typography two spellings of one title differ by (MusicBrainz's dashes and curly quotes, a
 *  file's hyphen and straight ones, an ellipsis), folded for a title's key. */
const TYPOGRAPHY: ReadonlyArray<[RegExp, string]> = [
  [/[\u2010-\u2015\u2212]/g, "-"],
  [/[\u2018\u2019\u201B\u2032]/g, "'"],
  [/[\u201C\u201D\u201F\u2033]/g, '"'],
  [/\u2026/g, "..."],
  [/\s+/g, " "],
];

/** A title with its typography folded: MusicBrainz's curly quotes and dashes as a file has them. */
export const plainTitle = (title: string): string =>
  TYPOGRAPHY.reduce((t, [re, to]) => t.replace(re, to), title);

/** An album's title without what a release adds to it ("Blur (Remastered)", "Blur [Disc 1]"), as
 *  a key: so the album a song first came out on is the one playing whatever edition it is, and a
 *  copy's hyphen is MusicBrainz's en dash (0.18.0: the dash left an album unlit in an artist's
 *  discography and listed again under it). */
export function albumCoreKey(title: string): string {
  const plain = plainTitle(title);
  return nameKey(plain.replace(/(\s*[([][^)\]]*[)\]])+\s*$/, "") || plain);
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
