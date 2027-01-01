import { nameKey } from "@shared/keys";
import { saidArtistOn, type MediaNode } from "@shared/model";
import { pageOffer } from "./pageOffer";

/** A track as a jump asks for it: its title and album, its length where known, and for a title the
 *  album has more than once, which of them it is (`place` among the `of` that share it). */
export interface JumpTrack {
  title: string;
  album?: string | null;
  durationSecs?: number | null;
  /** Whose it is, where the album isn't known to be what plays: another artist's album can share
   *  its name and a title. */
  by?: Pick<MediaNode, "artist" | "artists" | "albumArtist">;
  place?: number;
  of?: number;
}

/**
 * A TRACK OF THE PLAYING ALBUM, FOUND IN THE QUEUE (0.18.0): Liner Notes' track rows and loudness
 * lines move within what plays and never replace the queue (a tap on another album's track had
 * replaced it). The queue's row for a track: its title and album (where both say), the first at or
 * after the playing row, else the first; null when the queue doesn't hold it. ITS LENGTH ONLY
 * CHOOSES AMONG SEVERAL of its title, where both know it (±2 s, the device and UPnP rounding
 * lengths differently), and none fitting chooses as if unknown: a title held once is it whatever
 * its length (the album playing from a stream or another copy, a remaster's seconds, another
 * gap), where a length that differed had left the row no button. A TITLE THE ALBUM
 * HAS MORE THAN ONCE (an Allegro at 1, 4 and 7) is found by its place among them where the queue
 * holds each once: by title alone, a tap on the seventh while the first played restarted the first.
 */
export function queueRowFor(
  rows: ReadonlyArray<{
    id: number;
    title?: string | null;
    album?: string | null;
    artist?: string | null;
    duration?: number | null;
  }>,
  playId: number | null,
  track: JumpTrack,
): number | null {
  const same = (a: string | null | undefined, b: string | null | undefined): boolean =>
    a == null || b == null || nameKey(a) === nameKey(b);
  const theirs = (said: string | null | undefined): boolean =>
    track.by == null || said == null || saidArtistOn(said, track.by);
  const namesakes = rows.filter(
    (r) =>
      r.title != null &&
      nameKey(r.title) === nameKey(track.title) &&
      same(r.album, track.album) &&
      theirs(r.artist),
  );
  if (namesakes.length === 0) return null;
  if (track.place != null && track.of != null && track.of > 1 && namesakes.length === track.of)
    return namesakes[track.place]?.id ?? null;
  const fits = (r: { duration?: number | null }): boolean =>
    track.durationSecs == null ||
    r.duration == null ||
    Math.abs(r.duration - track.durationSecs) <= 2;
  const matches = namesakes.filter(fits);
  const among = matches.length > 0 ? matches : namesakes;
  const at = rows.findIndex((r) => r.id === playId);
  return (among.find((m) => rows.indexOf(m) >= at) ?? among[0]).id;
}

/** On a second screen, the jump its queue offers where the app lets it steer (display/page: the
 *  queue it was sent, the Queue tab's own verb). */
const queueJump = pageOffer<(track: JumpTrack) => (() => void) | null>();
export const offerQueueJump = queueJump.offer;
export const useQueueJumpHere = queueJump.useHere;
