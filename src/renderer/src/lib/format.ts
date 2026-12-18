import { isHiRes, LOSSLESS_CODECS, type MediaFormat } from "@shared/model";
import {
  cdToc,
  isCdPlayback,
  isInputPlayback,
  type ZoneNowPlaying,
  type ZonePlayState,
} from "@shared/smoip";
import { stationSong, stationSongLine } from "@shared/elsewhere";
import { matchesQuery } from "@shared/keys";

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function fmtTime(secs: number | null | undefined): string {
  if (secs == null || !Number.isFinite(secs) || secs < 0) return "–:––";
  const s = Math.floor(secs);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

/**
 * A COLLECTION's runtime, in words — "1 hr 12 min", "42 min". fmtTime's clock
 * form is right for a playhead but reads badly for a total (a 72-minute
 * playlist as "72:00" invites being misread as 72 hours or 72 seconds).
 */
export function fmtDuration(secs: number, { coarse = false } = {}): string {
  // Round to whole minutes FIRST, then split — rounding the remainder after
  // splitting can produce 60 ("1 hr 60 min" at 1:59:36, "60 min" at 59:40).
  const mins = Math.round(Math.max(0, secs) / 60);
  if (mins === 0) return secs > 0 ? "under a minute" : "0 min";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} min`;
  const hrs = `${h} ${h === 1 ? "hr" : "hrs"}`;
  // coarse: a headline figure drops the minutes once the hours run to two digits
  return m > 0 && !(coarse && h >= 10) ? `${hrs} ${m} min` : hrs;
}

export function fmtKHz(sampleRate: number): string {
  const khz = sampleRate / 1000;
  return Number.isInteger(khz) ? `${khz} kHz` : `${khz.toFixed(1)} kHz`;
}

/** Compact "how long ago" for the recently-played log. */
export function fmtRelative(at: number, now: number = Date.now()): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(s / 3600);
  if (h < 24) return `${h} hr ago`;
  const d = Math.round(s / 86400);
  if (d === 1) return "yesterday";
  if (d < 7) return `${d} days ago`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Coarse "how long ago" for LAST-PLAYED facts (0.8.0): days, then weeks,
 *  months, years — a fact line reads "last played 3 weeks ago", never a date. */
export function fmtAgo(at: number, now: number = Date.now()): string {
  const d = Math.floor((now - at) / 86_400_000);
  if (d <= 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 14) return `${d} days ago`;
  const w = Math.round(d / 7);
  if (d < 60) return `${w} weeks ago`;
  const m = Math.round(d / 30.44);
  if (d < 365) return `${m} months ago`;
  const y = Math.round(d / 365.25);
  return y === 1 ? "a year ago" : `${y} years ago`;
}

/** Day-bucket header for grouping the recently-played log. */
export function fmtDayBucket(at: number, now: number = Date.now()): string {
  const start = (ms: number): number => {
    const d = new Date(ms);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  };
  const days = Math.round((start(now) - start(at)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return new Date(at).toLocaleDateString(undefined, { weekday: "long" });
  return new Date(at).toLocaleDateString(undefined, { month: "long", day: "numeric" });
}

/** When an album arrived, for a card's note (0.13.0, Recently added): "Added today", "Added
 *  yesterday", a weekday inside the week, then the date, in the day buckets' words. */
export function fmtAdded(at: number, now: number = Date.now()): string {
  const day = fmtDayBucket(at, now);
  return `Added ${day === "Today" || day === "Yesterday" ? day.toLowerCase() : day}`;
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
}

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
      return { title: album, subtitle: artist, album, artUrl, isRadio, badges, disc: toc };
    }
    const line1 = cdToc(display?.line1) ? null : (display?.line1 ?? null);
    return {
      title: (toc ? null : md?.title) ?? line1 ?? album,
      subtitle: artist,
      album,
      artUrl,
      isRadio,
      badges,
      disc: null,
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
    };
  }

  return {
    title: md?.title ?? display?.line1 ?? null,
    subtitle: md?.artist ?? display?.line2 ?? null,
    album: md?.album ?? display?.line3 ?? null,
    artUrl: md?.art_url ?? display?.art_url ?? null,
    isRadio,
    badges,
    disc: null,
  };
}

/**
 * Where the playing track sits in what is playing, 0-based: the one home for "track 3 of 10".
 * The Media Library's place is play_state's queue; a disc's is now_playing's queue (or its
 * "1/10" context), since a disc is no queue of the streamer's and play_state has not been seen
 * to carry one for it. Only a disc reads now_playing's: another source's may still hold the
 * parked Media Library place.
 */
export function queuePlace(
  playState: ZonePlayState | null,
  nowPlaying: ZoneNowPlaying | null,
): { index: number; length: number } | null {
  if (isCdPlayback(playState?.metadata, nowPlaying?.display)) {
    const q = nowPlaying?.queue;
    if (q?.position != null && q.length != null && q.length > 0) {
      return { index: q.position, length: q.length };
    }
    const m = /^\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(nowPlaying?.display?.context ?? "");
    return m && Number(m[1]) >= 1 && Number(m[2]) > 0
      ? { index: Number(m[1]) - 1, length: Number(m[2]) }
      : null;
  }
  const index = playState?.queue_index;
  const length = playState?.queue_length;
  return index != null && length != null && length > 0 ? { index, length } : null;
}

/** The transport controls the streamer currently allows (/zone/now_playing controls[]). */
export function controlSet(nowPlaying: ZoneNowPlaying | null): Set<string> {
  return new Set(nowPlaying?.controls ?? []);
}

// ------------------------------------------------------------------ list filter

/**
 * The list filter: every word of `filter` somewhere in the joined fields, accents and punctuation
 * folded, so "maiden beast" matches across artist and title and "motorhead" finds Motörhead
 * (shared/keys' matchesQuery, the Library's search's own).
 */
export function matchesFilter(filter: string, fields: Array<string | null | undefined>): boolean {
  return matchesQuery(filter, fields);
}

// ------------------------------------------------------------ signal quality lamp

export type SignalQuality = "hires" | "lossless" | "lossy" | "unknown";

/** Roon-style one-glance stream quality, from /zone/play_state metadata. */
export function signalQuality(playState: ZonePlayState | null): SignalQuality {
  const md = playState?.metadata;
  if (!md) return "unknown";
  const hires = isHiRes({ bits: md.bit_depth, rate: md.sample_rate, mqa: md.mqa });
  if (md.lossless && hires) return "hires";
  if (md.lossless) return "lossless";
  if (md.codec || md.bitrate || md.sample_rate) return "lossy";
  return "unknown";
}

/** A FILE's quality in the lamp's terms (an album card's format line, 0.13.0-rc.4): signalQuality's
 *  rule over the library's facts, lossless by the codec. */
export function fileQuality(f: MediaFormat | null | undefined): SignalQuality {
  if (!f?.codec) return "unknown";
  if (!LOSSLESS_CODECS.has(f.codec)) return "lossy";
  return isHiRes(f) ? "hires" : "lossless";
}

/** Fixed (non-accent) lamp colors so quality reads consistently across albums.
    Per-theme values live in styles.css (:root / :root.light). */
export const SIGNAL_COLORS: Record<SignalQuality, string> = {
  hires: "var(--signal-hires)",
  lossless: "var(--signal-lossless)",
  lossy: "var(--signal-lossy)",
  unknown: "var(--signal-unknown)",
};

/** A translucent glow of a signal color (they're CSS vars — no hex-alpha tricks). */
export const signalGlow = (color: string): string =>
  `0 0 8px color-mix(in srgb, ${color} 70%, transparent)`;

/** The connection lamp's three states, said in its tooltip wherever it shows (the device picker and
 *  the Device screen; 0.16.0's settings diet moved the legend from a Settings tab to the lamps). */
export const LED_TIPS = {
  on: "Connected: a live link to the streamer",
  busy: "Connecting: establishing or re-establishing the connection",
  off: "Not connected",
} as const;

export const SIGNAL_LABELS: Record<SignalQuality, string> = {
  hires: "hi-res lossless",
  lossless: "lossless",
  lossy: "lossy",
  unknown: "unknown",
};

// the device's active source id: one home in shared (main reads it too)
export { activeSourceId } from "@shared/smoip";

/** A count in the user's locale style — "4,590 tracks";
 *  one home, so every large number the app prints agrees. */
export const fmtCount = (n: number): string => n.toLocaleString();
