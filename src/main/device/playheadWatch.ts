import { sleepTrackKey } from "@shared/model";
import type { ZonePlayState } from "@shared/smoip";

/** The seconds at a track's end and at its start that count as its end and its start. */
const EDGE_SECS = 5;
/** Too short to tell its end from its start. */
const SHORTEST_SECS = 20;

/**
 * A TRACK THAT STARTS OVER ON ITS OWN. On repeat, one track gives way to itself: the title, the
 * album and (as far as the streamer says) the queue entry stay as they were, so everything that
 * tells tracks apart by those took an evening of one song for one play, and a sleep timer set for
 * the end of the track never came to it. The playhead tells them apart: it was in the track's last
 * seconds, and now it is in its first.
 *
 * Told once the new start is a second in, not at its 0: at a change of track the playhead can
 * reach 0 a moment before the new title does.
 */
export class PlayheadWatch {
  private key: string | null = null;
  private atEnd = false;

  /** Fed every position the streamer reports; true once for each start over. */
  startedOver(ps: ZonePlayState | null, position: number | null | undefined): boolean {
    const id = sleepTrackKey(ps);
    const key = id == null ? null : `${id}|${ps?.metadata?.title ?? ""}`;
    const secs = ps?.metadata?.duration ?? 0;
    if (key !== this.key) this.atEnd = false;
    this.key = key;
    if (key == null || position == null || secs < SHORTEST_SECS) return false;
    if (position >= secs - EDGE_SECS) {
      this.atEnd = true;
      return false;
    }
    if (!this.atEnd || position < 1) return false;
    this.atEnd = false;
    return position <= EDGE_SECS;
  }
}
