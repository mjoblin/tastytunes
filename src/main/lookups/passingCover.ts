import { albumOfTrack, type ConnectionState, playAlbumKey, playKey } from "@shared/model";
import type { ZoneNowPlaying, ZonePlayState } from "@shared/smoip";
import { getSettings } from "../data/persist";
import { albumArtElsewhere } from "../media/albumArtElsewhere";
import { pools } from "../media/mediaIndex";
import { coverArtSettled, fetchCoverArt } from "./coverArt";
import { framePlay, passingPlay } from "@shared/passingPlay";
import { recentAlbumCoverGet, recentCoverGet } from "./recentArt";

/** What the streamer reports now, as the device manager's snapshot carries it. */
export interface PlayingFrames {
  playState?: ZonePlayState | null;
  nowPlaying?: ZoneNowPlaying | null;
  connection?: ConnectionState;
}

/** The album the playing play is of, as a cover is asked for it. */
interface PlayingAlbum {
  /** The play's key as the window and a second screen name it. */
  key: string;
  artist: string | null;
  album: string | null;
  /** From the library, so its other copies may hold a picture. */
  library: boolean;
  /** Its own picture's address, which failed (none when the server gives it none). */
  failed: string | null;
  host: string | null;
}

/** The playing play, when it is a passing one (passingPlay: AirPlay, a cast, the streamer's own
 *  services): its key as the window and a second screen name it, its artist and its album. */
export function playingPassing(
  now: PlayingFrames,
): { key: string; artist: string | null; album: string | null } | null {
  const p = framePlay(now.playState ?? null, now.nowPlaying ?? null);
  if (!passingPlay(p)) return null;
  return { key: playKey(p.title, p.artist, p.album), artist: p.artist, album: p.album };
}

/** The playing play's album: a passing one's as the streamer names it, a library one's as the
 *  library does (the album's own artist, never a compilation's track's), so the cover is the one
 *  the Library shows for it. Null on the radio and with nothing titled. */
function playingAlbum(now: PlayingFrames): PlayingAlbum | null {
  const host = now.connection?.phase === "connected" ? now.connection.host : null;
  const passing = playingPassing(now);
  if (passing) return { ...passing, library: false, failed: null, host };
  const p = framePlay(now.playState ?? null, now.nowPlaying ?? null);
  if (p.isRadio || !p.title) return null;
  let theirs: { artist: string | null; title: string } | null = null;
  if (p.album)
    for (const pool of pools()) {
      theirs = albumOfTrack({ album: p.album, artist: p.artist }, pool);
      if (theirs) break;
    }
  return {
    key: playKey(p.title, p.artist, p.album),
    artist: theirs?.artist ?? p.artist,
    album: theirs?.title ?? p.album,
    library: true,
    failed: now.playState?.metadata?.art_url ?? null,
    host,
  };
}

/** The archive asked again for the playing play after an ask that reached no verdict (MusicBrainz
 *  busy, the archive slow), each a wait after the last ask ended: a surface asks once a track, and
 *  a busy MusicBrainz had left it blank for the whole song. TASTYTUNES_COVER_RETRY_MS (commas) for
 *  the suite, which cannot wait that long. */
export const COVER_RETRY_MS: readonly number[] = (
  process.env["TASTYTUNES_COVER_RETRY_MS"]?.split(",").map(Number) ?? [15_000, 45_000]
).filter((n) => Number.isFinite(n) && n > 0);

/** The plays whose archive cover is being asked again: one round of asks a play, however many
 *  surfaces asked. */
const askingAgain = new Set<string>();
let onFound: ((key: string) => void) | null = null;

/** Who hears that a play's cover was found on an ask again: every window and second screen is
 *  told (the coverCaptured push), and a surface showing that play asks again. */
export function setPassingCoverNotifier(fn: (key: string) => void): void {
  onFound = fn;
}

/** Asks the archive again for `key` while it plays and no verdict has come, after each of
 *  COVER_RETRY_MS; a cover found is told to every surface. */
function askAgain(key: string, now: () => PlayingFrames, step = 0): void {
  if (step === 0 && askingAgain.has(key)) return;
  const wait = COVER_RETRY_MS[step];
  if (wait == null) {
    askingAgain.delete(key);
    return;
  }
  askingAgain.add(key);
  setTimeout(() => {
    void (async () => {
      const playing = playingAlbum(now());
      if (
        playing?.key !== key ||
        !playing.artist ||
        !playing.album ||
        !getSettings().albumArtLookup
      ) {
        askingAgain.delete(key);
        return;
      }
      const url = await fetchCoverArt(playing.artist, playing.album).catch(() => null);
      if (url) {
        askingAgain.delete(key);
        onFound?.(key);
      } else if (coverArtSettled(playing.artist, playing.album)) askingAgain.delete(key);
      else askAgain(key, now, step + 1);
    })();
  }, wait);
}

/**
 * THE COVER PAST THE STREAMER'S PICTURE, asked by a big surface (lib/bestArt, in the window and on
 * a second screen) once the streamer's own address has failed: the copy the app kept of this
 * play's cover, else one it kept of another track of the album, else, for the playing play only,
 * a library album's cover from another library that has one, and with Missing album art on, the
 * album's cover from the Cover Art Archive: a library album with no picture of its own showed the
 * found one in the Library and none where it played. The streamer's
 * picture always wins: the surface asks this only when the address fails, the archive's answer is
 * kept apart from the streamer's copies (coverArt's own cache), and a copy captured later in the
 * track is told to every surface (the coverCaptured push), which asks again. An archive ask that
 * reached no verdict is asked again while the play plays (COVER_RETRY_MS), and a cover it finds is
 * told the same way. `now` reads the streamer's frames when asked, and again at each ask again.
 */
export async function passingCover(key: string, now: () => PlayingFrames): Promise<string | null> {
  const own = recentCoverGet(key);
  if (own) return own;
  const album = playAlbumKey(key);
  const kin = album != null ? recentAlbumCoverGet(album) : null;
  if (kin) return kin;
  const playing = playingAlbum(now());
  if (playing?.key !== key || !playing.artist || !playing.album) return null;
  const elsewhere = playing.library
    ? albumArtElsewhere(pools(), playing.artist, playing.album, playing.host, playing.failed)
    : null;
  if (elsewhere) return elsewhere;
  if (!getSettings().albumArtLookup) return null;
  const url = await fetchCoverArt(playing.artist, playing.album);
  if (!url && !coverArtSettled(playing.artist, playing.album)) askAgain(key, now);
  return url;
}
