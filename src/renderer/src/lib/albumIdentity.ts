import { nameKey } from "@shared/keys";
import { sameCopyLength, type TrackOnCopy } from "@shared/model";

/**
 * WHICH ALBUM IT IS, ONE HOME (0.18.0). An album's title doesn't say which album: Weezer has seven
 * named "Weezer", and Queen and ABBA each a "Greatest Hits". Each part of the Liner Notes screen
 * told albums apart in its own way, mostly by title, so one's facts stood under another. Here is
 * what an answer about an album is kept under (key), and whether what is shown for one album may
 * stand while another is asked about (sameAlbum: another copy of the same album, or the same one
 * before the library's copy of it is found), so a part doesn't go and come back.
 */
export interface AlbumIdentity {
  /** What its answers are kept under: its copy, its release group, or its names alone. */
  key: string;
  names: string;
  /** The release group of an album held that the library doesn't have. */
  group: string | null;
  copy: { year: string | null; tracks: number; secs: number | null } | null;
}

type Copied = Pick<TrackOnCopy, "album"> | null;

/** A copy's own key: the one its facts are kept by, and its length, since two albums of one name,
 *  track count and format share the first (Weezer's blue and green ones); null with no copy. */
export function copyId(copy: Copied): string | null {
  const of = copy?.album.copy;
  return of ? `${of.key}|${of.secs ?? ""}` : null;
}

/** Whether two finds are one copy, a length known to a second or so (two servers round it). */
export function sameCopy(a: Copied, b: Copied): boolean {
  const x = a?.album.copy;
  const y = b?.album.copy;
  return !!x && !!y && x.key === y.key && sameCopyLength(x.secs, y);
}

/** The album a subject is about: the library's copy of it, a missing album by its release group,
 *  else its names; null for a subject with no album. */
export function albumIdentity(
  subject: { artist: string | null; album: string | null; group?: string | null } | null,
  copy: Copied,
): AlbumIdentity | null {
  const title = nameKey(copy?.album.title ?? subject?.album);
  if (!title) return null;
  const names = `${nameKey(copy?.album.artist ?? subject?.artist)}|${title}`;
  const of = copy?.album.copy ?? null;
  const group = copy ? null : (subject?.group ?? null);
  return {
    key: copyId(copy) ?? (group ? `group:${group}` : `names:${names}`),
    names,
    group,
    copy: of
      ? { year: copy?.album.year?.slice(0, 4) || null, tracks: of.tracks, secs: of.secs }
      : null,
  };
}

/** Whether what is shown for `shown` may stand while `now` is asked about. Two copies of one name
 *  are one album only when their years or their lengths say so and neither says otherwise. */
export function sameAlbum(shown: AlbumIdentity | null, now: AlbumIdentity | null): boolean {
  if (!shown || !now || shown.names !== now.names || shown.group !== now.group) return false;
  const [a, b] = [shown.copy, now.copy];
  // the library's copy not found yet, or let go while its index is rebuilt: the names stand
  if (!a || !b) return true;
  const years = a.year && b.year ? a.year === b.year : null;
  const lengths =
    a.tracks === b.tracks && a.secs != null && b.secs != null ? sameCopyLength(a.secs, b) : null;
  return years !== false && lengths !== false && (years ?? lengths ?? false);
}
