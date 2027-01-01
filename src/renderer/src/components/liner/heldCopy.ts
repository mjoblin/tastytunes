import { trackNames } from "@shared/keys";
import {
  albumOnCopy,
  copiesOfTrack,
  heartFacts,
  type MediaIndexPools,
  playingCopyOf,
  type TrackOnCopy,
} from "@shared/model";
import { sameCopy } from "@/lib/albumIdentity";
import type { LinerHold } from "@/store";
import type { LinerSubject } from "./useLinerSubject";

/** The library's copy of what Liner Notes holds on: an album by its page's node; a track by its own
 *  id there, so of two of one title it is the one opened, else on the copy its facts name
 *  (playingCopyOf, the rule a playing track is found by); an artist has none. */
export function copyOfHold(hold: LinerHold, pools: readonly MediaIndexPools[]): TrackOnCopy | null {
  if ("album" in hold) return albumOnCopy(hold.album, pools);
  if (!("track" in hold) || !hold.track.artist) return null;
  const { artist, title, album, durationSecs, serverUdn, objectId } = hold.track;
  const query = { artist, title, album, duration: durationSecs, facts: heartFacts(hold.track) };
  for (const copy of copiesOfTrack(query, pools)) {
    const at = copy.album.serverUdn === serverUdn ? idAt(copy, objectId) : -1;
    if (at >= 0) return { ...copy, at };
  }
  return playingCopyOf(query, pools);
}

const idAt = (copy: TrackOnCopy, id: string | null): number =>
  id == null ? -1 : copy.tracks.findIndex((t) => t.id === id);

/**
 * WHETHER WHAT IS HELD IS WHAT PLAYS, which the screen then follows: an album by its copy, a track by
 * its place on that copy (0.20.0). By its names alone, as it was, a track of a two-disc album never
 * was: a library has the two as one album, "X", and the streamer names what plays "X [Disc 1]" from
 * the file, so a page turned back to the playing track stood held, its lyrics unlit. By its names
 * still where the library has no one copy of both.
 */
export function holdPlays(
  hold: LinerHold,
  heldCopy: TrackOnCopy | null,
  subject: LinerSubject,
  playingCopy: TrackOnCopy | null,
): boolean {
  if (!subject.playing || subject.isRadio || "artist" in hold) return false;
  const one = sameCopy(playingCopy, heldCopy);
  if ("album" in hold) return one;
  return one ? playingCopy?.at === heldCopy?.at : trackNames(subject) === trackNames(hold.track);
}
