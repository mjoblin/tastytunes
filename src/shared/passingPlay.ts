import { isRadioMetadata, type ZoneNowPlaying, type ZonePlayState } from "./smoip";

/** Whose art dies with the session: a titled play from any source but the library and the
 *  radio (AirPlay, a cast, the streamer's own services), its picture an address the streamer mints
 *  for the session. One rule for main's copy of it and held cover (lookups/recentArt,
 *  lookups/passingCover) and the window's measure of it (lib/bestArt). */
export const passingPlay = (p: {
  isRadio: boolean;
  sourceId: string | null;
  title: string | null;
}): boolean => !p.isRadio && p.sourceId !== "MEDIA_PLAYER" && !!p.title;

/** The play a pair of frames names, read once for every rule that asks: play_state's metadata
 *  first, now_playing's display lines where it has none (the window's and the display server's
 *  reading of the playing track). */
export function framePlay(
  ps: ZonePlayState | null,
  np: ZoneNowPlaying | null,
): {
  isRadio: boolean;
  sourceId: string | null;
  title: string | null;
  artist: string | null;
  album: string | null;
} {
  const md = ps?.metadata ?? null;
  const d = np?.display;
  return {
    isRadio: isRadioMetadata(md),
    sourceId: md?.source ?? np?.source?.id ?? null,
    title: md?.title ?? d?.line1 ?? null,
    artist: md?.artist ?? d?.line2 ?? null,
    album: md?.album ?? d?.line3 ?? null,
  };
}
