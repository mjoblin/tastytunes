import {
  albumFormat,
  fmtBytes,
  formatLabel,
  type MediaFormat,
  type MediaNode,
} from "@shared/model";
import { fmtTime } from "@/lib/format";

/**
 * TWO REGISTERS, split by KIND OF FACT:
 *  - TECHNICAL FORMAT TOKENS — codec, rate/depth, bitrate, lossless, DR —
 *    are `.badge` CHIPS wherever they appear, live (Now Playing's row) or at
 *    rest (the Library album header, both Info modal headers).
 *  - COLLECTION FACTS — year, track count, runtime, size — are PROSE: the
 *    dotted faint facts line. A count or a duration never wears a chip.
 * One home for both builders, so the Library header and the album Info
 * modal can never drift.
 */

/** The facts line's separator and the monospace one, defined in shared/model (the main process's
 *  menu uses it too). */
import { FACT_SEP, MONO_SEP } from "@shared/model";
export { FACT_SEP, MONO_SEP };

/** "2023 · 10 tracks · 26:53 · 200 MB" — collection facts only; the format
 *  rides beside it as chips (albumFormatChips). */
/** An album's running time from its own tracks, in seconds, or null when none says its length:
 *  one home for the album header's facts line and the rows' time cell. */
export function albumSecs(tracks: ReadonlyArray<Pick<MediaNode, "durationSecs">>): number | null {
  const secs = tracks.reduce((a, t) => a + (t.durationSecs ?? 0), 0);
  return secs > 0 ? secs : null;
}

export function albumFactsLine(
  album: Pick<MediaNode, "year">,
  tracks: ReadonlyArray<Pick<MediaNode, "year" | "durationSecs" | "format">>,
): string {
  const secs = albumSecs(tracks) ?? 0;
  const bytes = tracks.reduce((a, t) => a + (t.format?.sizeBytes ?? 0), 0);
  return [
    album.year ?? tracks[0]?.year ?? null,
    tracks.length > 0 ? `${tracks.length} ${tracks.length === 1 ? "track" : "tracks"}` : null,
    secs > 0 ? fmtTime(secs) : null,
    bytes > 0 ? fmtBytes(bytes) : null,
  ]
    .filter(Boolean)
    .join(FACT_SEP);
}

/** An album as its tracks describe it, where the album itself is silent: its cover (the first
 *  track's that has one), its artist and its year (when every track agrees). An album opened
 *  from another screen lands as a bare node with only its title (LibraryScreen's arrival), and
 *  a server may leave a container's art off; the Library header and the album's Info both read
 *  this, so neither shows less than the other (0.12.0, Only God Was Above Us: the header
 *  had the cover, Info had none). Returns the album itself when the tracks add nothing. */
export function albumFromTracks(album: MediaNode, tracks: readonly MediaNode[]): MediaNode {
  if (tracks.length === 0) return album;
  const agreed = <T>(of: (t: MediaNode) => T | null | undefined): T | null => {
    const first = of(tracks[0]);
    return first != null && tracks.every((t) => of(t) === first) ? first : null;
  };
  const artUrl = album.artUrl ?? tracks.find((t) => t.artUrl)?.artUrl ?? null;
  const artist = album.artist ?? agreed((t) => t.albumArtist ?? t.artist);
  const year = album.year ?? agreed((t) => t.year);
  return artUrl === album.artUrl && artist === album.artist && year === album.year
    ? album
    : { ...album, artUrl, artist, year };
}

/** A track's collection facts — its duration. */
export function trackFactsLine(node: Pick<MediaNode, "durationSecs">): string {
  return node.durationSecs ? fmtTime(node.durationSecs) : "";
}

/** A track's format tokens as its Info header wears them: the album header's compact spelling,
 *  codec and depth/rate ("FLAC", "16/44.1"), or codec and bitrate for a lossy file ("MP3",
 *  "320 kbps"). The bitrate and the rest are the Format section's rows just below (0.12.0:
 *  six chips beside Open in Library wrapped to two rows). */
export function trackFormatChips(f: MediaFormat | undefined | null): string[] {
  const label = formatLabel(f);
  return label ? label.split(MONO_SEP).filter(Boolean) : [];
}

/** An album's format tokens: "FLAC · 16/44.1" split into chips, or the one
 *  honest "mixed formats" chip when the tracks disagree. */
export function albumFormatChips(tracks: ReadonlyArray<Pick<MediaNode, "format">>): string[] {
  const label = albumFormat(tracks).label;
  return label ? label.split(MONO_SEP).filter(Boolean) : [];
}
