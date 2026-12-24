import {
  albumCopyOf,
  albumsWithOwnTracks,
  COPY_SECS_SLACK,
  type AlbumCopy,
  type MediaIndexPools,
  type MediaNode,
} from "@shared/model";
import {
  allChoices,
  matchOf,
  moveChoice,
  setMatch,
  type AlbumMatch,
  type MatchCopy,
} from "../data/albumMatches";
import { matchKept } from "./albumMatch";

/**
 * A HAND-PICKED RELEASE FOLLOWS ITS ALBUM THROUGH A RETAG (0.19.0). A match is kept by the copy's
 * artist, title, track count and format (data/albumMatches), so correcting an album's name in its
 * files left the release a person had chosen for it behind, and the album was matched again as if
 * nobody had. A change of tags leaves the music alone: the copy's track lengths, kept with a choice,
 * find it under its new name. The album's length as a whole won't do (in a library of 352 albums,
 * twelve pairs of different ones agreed within two seconds); track by track, none did.
 *
 * A choice moves only when the album it was made for is in no index any more, the copy it moves to
 * has no choice of its own, and no other copy fits as well. With very few tracks two records can
 * agree by chance, so there the artist or the title must be the same too. Whatever the matcher
 * found for the new name meanwhile gives way: a person's choice stands against any that isn't one.
 */

/** The fewest tracks whose lengths alone tell an album. */
const TELLING = 4;

/** A copy's track lengths in whole seconds, shortest first (a retag can change their order); null when one is not
 *  known, or there are none. */
export function lengthsOf(tracks: ReadonlyArray<Pick<MediaNode, "durationSecs">>): number[] | null {
  const secs = tracks.flatMap((t) => (t.durationSecs == null ? [] : [Math.round(t.durationSecs)]));
  return secs.length > 0 && secs.length === tracks.length ? secs.sort((a, b) => a - b) : null;
}

/** A copy's key in its parts: the artist and title folded, and what a retag leaves alone. */
function partsOf(key: string): { artist: string; title: string; made: string } {
  const parts = key.split("|");
  // a title can hold the separator, the last three parts can't
  return {
    artist: parts[0],
    title: parts.slice(1, -3).join("|"),
    made: parts.slice(-3).join("|"),
  };
}

/** A copy by its key and length, for counting the different ones. */
const idOf = (copy: MatchCopy): string => `${copy.key}|${copy.secs ?? ""}`;

/** An album copy the indexes hold. */
interface Held {
  album: MediaNode;
  tracks: MediaNode[];
  copy: AlbumCopy;
  lengths: number[] | null;
}

/** Whether the copy is the album a choice was made for, under another name. */
export function isRetagged(
  choice: { key: string; match: Pick<AlbumMatch, "lengths"> },
  to: Pick<Held, "copy" | "lengths">,
): boolean {
  const [was, now] = [partsOf(choice.key), partsOf(to.copy.key)];
  const [a, b] = [choice.match.lengths, to.lengths];
  return (
    was.made === now.made &&
    a != null &&
    b != null &&
    a.length === b.length &&
    a.every((secs, i) => Math.abs(secs - b[i]) <= COPY_SECS_SLACK) &&
    (a.length >= TELLING || was.artist === now.artist || was.title === now.title)
  );
}

/**
 * Every choice whose album has gone from the indexes, moved to the album it is now; and the lengths
 * learned for one that has none yet (made before they were kept), so a later retag finds it. Called
 * as the indexes change, with every index there is and none being built, since an album missing
 * while its server is read again hasn't gone. How many moved.
 */
export function followRetags(pools: readonly MediaIndexPools[]): number {
  const choices = allChoices();
  // most libraries have none, and nothing is then read
  if (choices.length === 0 || pools.length === 0) return 0;
  const held: Held[] = pools.flatMap((pool) =>
    albumsWithOwnTracks(pool).flatMap(({ album, own }) =>
      own.length === 0
        ? []
        : [
            {
              album,
              tracks: own,
              copy: album.copy ?? albumCopyOf(album, own),
              lengths: lengthsOf(own),
            },
          ],
    ),
  );
  const stands = new Set<AlbumMatch>();
  for (const h of held) {
    const m = matchOf(h.copy);
    if (!m?.chosen) continue;
    stands.add(m);
    if (!m.lengths && h.lengths) {
      setMatch(h.copy, { ...m, lengths: h.lengths });
      const learned = matchOf(h.copy);
      if (learned) stands.add(learned);
    }
  }
  let moved = 0;
  // the latest choice first, should two have been left behind by one album
  for (const c of choices
    .filter((x) => !stands.has(x.match))
    .sort((a, b) => b.match.at - a.match.at)) {
    const fits = held.filter((h) => isRetagged(c, h) && !matchOf(h.copy)?.chosen);
    const copies = new Set(fits.map((h) => idOf(h.copy)));
    if (copies.size !== 1 || !moveChoice(c, fits[0].copy)) continue;
    moved++;
    for (const h of fits) matchKept(h.album, h.tracks);
  }
  return moved;
}
