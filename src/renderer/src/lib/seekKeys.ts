// WHERE A SEEK KEY LANDS (J and L, hooks/useShortcuts). The streamer reports its playhead about once
// a second, and answers a seek with a position of 0 a moment before the target. A step from the last
// playhead reported sent two quick presses to the same spot, and a press on that 0 back to the
// track's start; so a press soon after another steps from where that one was sent.

/** How long the last press's target stands in for the reported playhead. */
export const SEEK_TARGET_MS = 2000;

/** What a press steps from: the track (playingTrackKey), its playhead as last reported, and its
 *  length where it has one. */
export interface SeekFrom {
  track: string;
  secs: number;
  duration: number | null;
}

/** The position a press of `delta` seconds seeks to, or null when there is nothing to send: a held
 *  L that has reached the track's last second has asked for the next track (main/device/
 *  commandFrames seekLanding, whose edge this is), and asking again would skip that one too. */
export type SeekKeys = (delta: number, from: SeekFrom, now?: number) => number | null;

export function seekKeys(): SeekKeys {
  let last: { track: string; to: number; at: number } | null = null;
  return (delta, { track, secs, duration }, now = Date.now()) => {
    if (last && (last.track !== track || now - last.at >= SEEK_TARGET_MS)) last = null;
    if (last && delta > 0 && duration && Math.round(last.to) >= Math.floor(duration) - 1) {
      last.at = now;
      return null;
    }
    const to = Math.max(0, (last?.to ?? secs) + delta);
    last = { track, to, at: now };
    return to;
  };
}
