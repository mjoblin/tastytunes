import {
  trackPosition,
  type AlbumCreditGrid,
  type AlbumOfGroup,
  type TrackOnCopy,
} from "@shared/model";
import { nameKey } from "@shared/keys";
import { fromNode } from "@/lib/mediaRef";
import type { LinerHold } from "@/store";
import { missingTrackHold } from "./missingHold";
import type { LinerSubject } from "./useLinerSubject";

/** A track either side of the one showing: its number and title as the album's list has them, and
 *  what opens it. */
export interface TrackStep {
  number: string;
  title: string;
  hold: LinerHold;
}

/** Where the track stands on its album, and the tracks beside it. */
export interface TrackPlace {
  /** Its place through the whole album, every disc's (1 the first). */
  at: number;
  of: number;
  before: TrackStep | null;
  after: TrackStep | null;
}

/**
 * THE TRACKS BESIDE THIS ONE (0.20.0, Liner Notes' Track tab), in the album's running order: the
 * library's copy's, else those MusicBrainz lists for an album the library doesn't have, the track
 * found there by its title (and its length, of two alike). Null where no album says, on an album of
 * one, and where neither neighbor can be opened.
 */
export function trackPlace(
  subject: LinerSubject,
  copy: TrackOnCopy | null,
  missing: Pick<AlbumOfGroup, "tracks"> | null | undefined,
): TrackPlace | null {
  if (subject.isRadio) return null;
  if (copy)
    return placed(copy.at, copy.tracks.length, (i) => {
      const t = copy.tracks[i];
      return {
        number: String(trackPosition(t) ?? i + 1),
        title: t.title,
        hold: { track: fromNode(t) },
      };
    });
  const tracks = missing?.tracks ?? [];
  const titled = tracks.filter((t) => nameKey(t.title) === nameKey(subject.title));
  const one = titled.find((t) => t.seconds === subject.duration) ?? titled[0];
  return placed(one ? tracks.indexOf(one) : -1, tracks.length, (i) => {
    const t = tracks[i];
    const hold = missingTrackHold(subject, t);
    return hold && { number: t.number, title: t.title, hold };
  });
}

function placed(at: number, of: number, step: (i: number) => TrackStep | null): TrackPlace | null {
  if (at < 0) return null;
  const before = at > 0 ? step(at - 1) : null;
  const after = at + 1 < of ? step(at + 1) : null;
  return before || after ? { at: at + 1, of, before, after } : null;
}

/** What opens the track a column of the credits stands for (CreditGrid): the copy's own, by its
 *  place where the two list the same tracks, else the one of its title; for an album the library
 *  doesn't have, the listed one. Null where that isn't certain. */
export function gridTrackHold(
  grid: Pick<AlbumCreditGrid, "tracks">,
  i: number,
  subject: LinerSubject,
  copy: TrackOnCopy | null,
  missing: Pick<AlbumOfGroup, "tracks"> | null | undefined,
): LinerHold | null {
  const of = grid.tracks.length;
  if (copy) {
    const titled = copy.tracks.filter((t) => nameKey(t.title) === nameKey(grid.tracks[i].title));
    const own = copy.tracks.length === of ? copy.tracks[i] : titled.length === 1 ? titled[0] : null;
    return own && { track: fromNode(own) };
  }
  return missing?.tracks.length === of ? missingTrackHold(subject, missing.tracks[i]) : null;
}
