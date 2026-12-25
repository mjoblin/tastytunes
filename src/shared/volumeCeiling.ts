/**
 * THE VOLUME'S CEILING AS DRAWN (0.18.0-rc.5): the lower of the app's limit (Settings › Behavior,
 * the one ceiling TastyTunes holds, decisions/0017) and the streamer's own (zone/audio
 * volume_limit_percent, a firmware-wide ceiling every controller meets), so the window's slider
 * and dial, and a second screen's ring and fader, end where the streamer will stop instead of
 * drawing a level it won't reach and falling back. The streamer's own is only read, never set:
 * the app's limit stays the one control (0.1.0's call). A streamer at 100, or none reported, adds
 * no ceiling.
 */
export function volumeCeiling(
  app: number | null,
  streamer: number | null | undefined,
): number | null {
  const own = streamer != null && streamer < 100 ? streamer : null;
  if (app == null) return own;
  if (own == null) return app;
  return Math.min(app, own);
}

/** The level a new limit brings a streamer down to: the limit, when it is playing louder; null when
 *  it is at or under it already, or either isn't known. A limit never raises the volume. */
export const loweredTo = (
  limit: number | null | undefined,
  level: number | null | undefined,
): number | null => (limit != null && level != null && level > limit ? limit : null);

/** One arrow key's worth on the window's slider, as a share of its range: 2 of the streamer's
 *  points whatever the ceiling. The slider ends at the ceiling, so a fixed share of it shrank with
 *  a low one, to 1 point at 50 and to nothing under 25, where the key did not move it at all. */
export const volumeKeyStep = (ceiling: number): number => 2 / ceiling;
