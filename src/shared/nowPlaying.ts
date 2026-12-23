import { stationSong, stationSongLine } from "./elsewhere";
import {
  cdToc,
  isCdPlayback,
  isInputPlayback,
  type ZoneNowPlaying,
  type ZonePlayState,
} from "./smoip";

export function fmtKHz(sampleRate: number): string {
  const khz = sampleRate / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

/** The track playing, by the names it is looked up by. */
export interface PlayingTrack {
  title: string;
  artist: string | null;
  album: string | null;
}

export interface NowPlayingMeta {
  title: string | null;
  subtitle: string | null; // artist, or the "now playing" text on radio
  album: string | null;
  artUrl: string | null;
  isRadio: boolean;
  /** On the radio, the song the station announces as artist and song (shared/elsewhere
   *  stationSong): null between songs, for the station's own line, or a title that won't split;
   *  absent off the radio. */
  song?: { artist: string; song: string } | null;
  badges: string[];
  /** A stopped disc (0.10.0, the CD): the title is the disc's album (so no track's: no lyrics,
   *  no heart, no track facts), and this is its track count and length from the table of
   *  contents the streamer titles it with. */
  disc: { tracks: number; secs: number } | null;
  /** A wired input (shared/smoip isInputPlayback): the title is the input's name, no track's,
   *  and there is no artist or album, so nothing looks a song up by it; absent for anything else. */
  input?: true;
  /** THE TRACK, or null when what plays is none: a station, a stopped disc (its title is its
   *  album's), a wired input (its own name), or nothing titled. The one answer to "is this a
   *  track", for whatever looks one up by its names, hearts it or offers it to a playlist; the
   *  lines above are what is drawn. */
  track: PlayingTrack | null;
}

const trackOf = (
  title: string | null,
  artist: string | null,
  album: string | null,
): PlayingTrack | null => (title ? { title, artist, album } : null);

/**
 * Merge /zone/play_state metadata with /zone/now_playing display info into
 * something displayable, with the radio special-casing both reference apps use.
 */
export function deriveNowPlaying(
  playState: ZonePlayState | null,
  nowPlaying: ZoneNowPlaying | null,
): NowPlayingMeta {
  // NOTHING LOADED (observed on the Evo 2026-09-04): with the queue emptied the
  // streamer reports state "ready", no queue_id, and metadata that still
  // carries the LAST track's title (artist, album, duration gone). That is an
  // idle streamer, not a loaded track — read it as empty here, the one home,
  // so Now Playing, the bar, the mini and the tray all agree.
  const unloaded =
    playState?.state === "ready" &&
    playState.queue_id == null &&
    playState.metadata?.duration == null;
  const md = unloaded ? null : (playState?.metadata ?? null);
  const display = unloaded ? null : (nowPlaying?.display ?? null);
  const klass = md?.class ?? display?.class ?? "";
  const isRadio = /radio/i.test(klass) || md?.station != null;

  const badges: string[] = [];
  if (md?.codec) badges.push(md.codec);
  if (md?.sample_rate) badges.push(fmtKHz(md.sample_rate));
  if (md?.bit_depth) badges.push(`${md.bit_depth}-bit`);
  if (md?.bitrate) badges.push(`${Math.round(md.bitrate / 1000)} kbps`);
  if (md?.lossless) badges.push("lossless");
  if (md?.mqa && md.mqa !== "none") badges.push(`MQA ${md.mqa}`);

  if (isRadio) {
    return {
      title: md?.station ?? display?.line1 ?? md?.title ?? null,
      // the station's song as one line, the app's and the display server's one rule
      subtitle: stationSongLine(md, display),
      song: stationSong(md, display),
      album: null,
      artUrl: md?.art_url ?? display?.art_url ?? null,
      isRadio,
      badges,
      disc: null,
      track: null,
    };
  }

  // THE CD (see isCdPlayback): a disc's table of contents is never a track's title. Stopped,
  // the disc itself is what is loaded, so it reads as its album and artist over its track
  // count and length; playing, now_playing's line1 names the track,
  // whatever play_state's title turns out to hold.
  if (isCdPlayback(md, display)) {
    const toc = cdToc(md?.title);
    const artist = md?.artist ?? display?.line2 ?? null;
    const album = md?.album ?? display?.line3 ?? null;
    const artUrl = md?.art_url ?? display?.art_url ?? null;
    if (toc && playState?.state === "stop") {
      return {
        title: album,
        subtitle: artist,
        album,
        artUrl,
        isRadio,
        badges,
        disc: toc,
        track: null,
      };
    }
    const line1 = cdToc(display?.line1) ? null : (display?.line1 ?? null);
    const title = (toc ? null : md?.title) ?? line1 ?? album;
    return {
      title,
      subtitle: artist,
      album,
      artUrl,
      isRadio,
      badges,
      disc: null,
      track: trackOf(title, artist, album),
    };
  }

  // A WIRED INPUT (the TV's ARC, optical, coax): its lines name the input, so it reads as the
  // input's name alone, never a song by its description
  if (isInputPlayback(md, display)) {
    return {
      title: md?.title ?? display?.line1 ?? md?.name ?? null,
      subtitle: null,
      album: null,
      artUrl: md?.art_url ?? display?.art_url ?? null,
      isRadio,
      badges,
      disc: null,
      input: true,
      track: null,
    };
  }

  const title = md?.title ?? display?.line1 ?? null;
  const artist = md?.artist ?? display?.line2 ?? null;
  const album = md?.album ?? display?.line3 ?? null;
  return {
    title,
    subtitle: artist,
    album,
    artUrl: md?.art_url ?? display?.art_url ?? null,
    isRadio,
    badges,
    disc: null,
    track: trackOf(title, artist, album),
  };
}
