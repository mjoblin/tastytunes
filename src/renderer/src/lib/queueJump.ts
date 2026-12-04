import { nameKey } from "@shared/keys";
import { pageOffer } from "./pageOffer";

/**
 * A TRACK OF THE PLAYING ALBUM, FOUND IN THE QUEUE (0.18.0): Liner Notes' track rows and loudness
 * lines move within what plays and never replace the queue (a tap on another album's track had
 * replaced it). The queue's row for a track: its title and album (where both say), the
 * first at or after the playing row, else the first; null when the queue doesn't hold it.
 */
export function queueRowFor(
  rows: ReadonlyArray<{ id: number; title?: string | null; album?: string | null }>,
  playId: number | null,
  track: { title: string; album?: string | null },
): number | null {
  const same = (a: string | null | undefined, b: string | null | undefined): boolean =>
    a == null || b == null || nameKey(a) === nameKey(b);
  const matches = rows.filter(
    (r) =>
      r.title != null && nameKey(r.title) === nameKey(track.title) && same(r.album, track.album),
  );
  if (matches.length === 0) return null;
  const at = rows.findIndex((r) => r.id === playId);
  return (matches.find((m) => rows.indexOf(m) >= at) ?? matches[0]).id;
}

/** On a second screen, the jump its queue offers where the app lets it steer (display/page: the
 *  queue it was sent, the Queue tab's own verb). */
const queueJump =
  pageOffer<(track: { title: string; album?: string | null }) => (() => void) | null>();
export const offerQueueJump = queueJump.offer;
export const useQueueJumpHere = queueJump.useHere;
