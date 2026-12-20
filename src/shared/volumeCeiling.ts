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
