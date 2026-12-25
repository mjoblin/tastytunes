import { deriveNowPlaying } from "./nowPlaying";
import { type ZoneNowPlaying, type ZonePlayState } from "./smoip";

/** Whose art dies with the session: a titled play from any source but the library and the
 *  radio (AirPlay, a cast, the streamer's own services), its picture an address the streamer mints
 *  for the session. One rule for main's copy of it and held cover (lookups/recentArt,
 *  lookups/passingCover) and the window's measure of it (lib/bestArt). */
export const passingPlay = (p: {
  isRadio: boolean;
  sourceId: string | null;
  title: string | null;
}): boolean => !p.isRadio && p.sourceId !== "MEDIA_PLAYER" && !!p.title;

/** The play a pair of frames names, read as every surface reads it (nowPlaying), with the source it
 *  comes from. */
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
  const { isRadio, title, subtitle: artist, album } = deriveNowPlaying(ps, np);
  return {
    isRadio,
    sourceId: ps?.metadata?.source ?? np?.source?.id ?? null,
    title,
    artist,
    album,
  };
}
