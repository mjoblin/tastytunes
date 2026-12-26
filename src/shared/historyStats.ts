// The listening record's figures (0.8.0's History Stats), SHARED since 2026-09-14
// (the MCP round three): the Stats view, the Timeline's month dividers and the
// bridge's history_summary and history_top all read statsFor — one home for
// every number, so an agent's answer is the screen's. Pure over the events.
import { nameKey } from "./keys";
import {
  type ListeningEvent,
  type ListeningPlayEvent,
  type MediaNode,
  albumsWithOwnTracks,
  isHiRes,
  isListen,
  playKey,
} from "./model";
import { radioTrackTitle } from "./smoip";

/**
 * The listening record's FIGURES (0.8.0, the Stats round) — one home, pure.
 * The History Stats view reads a period through it; the Timeline's month
 * dividers read a month through it; the year card will draw from it. A
 * library play is a play; a listen is the house predicate (isListen); radio
 * and external lines contribute time to "where it played" but never to plays.
 */
export interface TopEntry {
  name: string;
  sub: string | null;
  /** The album an entry lives on (a track's, or the album itself) — the Library landing. */
  album: string | null;
  plays: number;
  seconds: number;
  /** A preset row: the udn of the streamer whose slot it is, so two streamers' slot 3
   *  stay two rows and the view can name the streamer when the names collide. */
  streamer?: string | null;
}

export interface ListeningStats {
  /** Library plays, listens among them, and their seconds. */
  plays: number;
  listens: number;
  seconds: number;
  /** Time heard from the radio and from external sources; radio songs sighted. */
  radioSeconds: number;
  externalSeconds: number;
  radioSongs: number;
  /** Distinct library albums, artists and tracks played. */
  albums: number;
  artists: number;
  tracks: number;
  /** Days with any listening. */
  days: number;
  topAlbums: TopEntry[];
  topArtists: TopEntry[];
  topTracks: TopEntry[];
  /** Stations by time heard; `plays` carries the songs sighted there. */
  topStations: TopEntry[];
  /** Where it played: Library, Radio, each external source by name — the
   *  seconds heard there and a count in that source's own unit (library plays,
   *  external tracks, radio songs sighted). */
  bySource: Array<{ source: string; seconds: number; count: number; unit: string }>;
  /** Library seconds by the file's quality, hi-res being a subset of lossless. */
  quality: { lossless: number; lossy: number; unknown: number; hires: number };
  /** Started from a preset or a playlist through TastyTunes (`via`): plays and
   *  time by preset, by playlist, and the split against everything else. Only
   *  the app's own verbs are known, so "Elsewhere" holds the streamer's own
   *  buttons and other apps too. */
  topPresets: TopEntry[];
  topPlaylists: TopEntry[];
  startedFrom: Array<{ label: string; seconds: number; count: number }>;
  /** Some line carried `via`: the Started from facet has something to say. */
  viaSeen: boolean;
  /** Seconds by weekday × hour, Monday first (7 × 24). */
  byWeekdayHour: number[];
  /** Seconds by day (dayStart ms), every kind. */
  byDay: Map<number, number>;
}

export const dayStartOf = (ms: number): number => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
/** Midnight `back` days before the day holding `ms`, by the calendar: a day is 23 or 25 hours long
 *  where the clocks change, so days are never stepped by 24 hours. */
const dayStartBefore = (ms: number, back: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
};
/** The first of the trailing year's 365 days, the last being the one holding `now`. */
export const trailingYearStart = (now: number): number => dayStartBefore(now, 364);
/** The trailing year as a calendar of weeks draws it (Stats, and its saved picture): every day in
 *  order, led by the days back to the Monday its first week starts on, which aren't in range. */
export function trailingYearDays(now: number): Array<{ day: number; inRange: boolean }> {
  const lead = (new Date(trailingYearStart(now)).getDay() + 6) % 7;
  return Array.from({ length: lead + 365 }, (_, i) => ({
    day: dayStartBefore(now, 364 + lead - i),
    inRange: i >= lead,
  }));
}
export const monthStartOf = (ms: number): number => {
  const d = new Date(ms);
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

const secondsOf = (e: ListeningEvent): number =>
  "playedSeconds" in e && typeof e.playedSeconds === "number" ? e.playedSeconds : 0;

/**
 * The saved card's "Where it played" rows: every source when four fit, else the top three and
 * the rest folded into one row, so the card's time still adds up to the screen's (2026-10-11:
 * the card kept the top four and a user's fifth, his AirPlay minute, went missing).
 */
export function cardSources(rows: ListeningStats["bySource"], fit = 4): ListeningStats["bySource"] {
  if (rows.length <= fit) return rows;
  const rest = rows.slice(fit - 1);
  return [
    ...rows.slice(0, fit - 1),
    {
      source: "Other sources",
      seconds: rest.reduce((a, s) => a + s.seconds, 0),
      count: rest.length,
      unit: "sources",
    },
  ];
}

/** What "The files" counts, on the screen and on the saved card. */
export const FILES_SCOPE = "Library plays only.";

/**
 * The Source label for a line: Library, Radio, or the external source's name. A track the
 * streamer's media player played without a queue position (started by another app) is the
 * same place as the Library and counts there (2026-10-11, a user's Stats: "Media Library",
 * the Evo's name for that input, sat under "Library" as a near twin); it stays time, not a
 * play, as the other sources do.
 */
export const sourceNameOf = (e: ListeningEvent): string =>
  e.kind === "play" || (e.kind === "external" && e.sourceId === "MEDIA_PLAYER")
    ? "Library"
    : e.kind === "external"
      ? (e.source ?? "Another source")
      : "Radio";

const TOP = 8;

function top(map: Map<string, TopEntry>): TopEntry[] {
  return [...map.values()]
    .sort((a, b) => b.plays - a.plays || b.seconds - a.seconds || a.name.localeCompare(b.name))
    .slice(0, TOP);
}

/** The album a play counts toward: what tells it from another, and whose it is. */
export interface PlayedAlbum {
  key: string;
  artist: string | null;
}
export type PlayedAlbumOf = (e: ListeningPlayEvent) => PlayedAlbum;

/** The album as the play itself says it: its title, by the track's own artist. */
const asPlayed: PlayedAlbumOf = (e) => ({
  key: playKey(null, e.artist, e.album),
  artist: e.artist,
});

/**
 * WHICH ALBUM EACH PLAY WAS ON (0.20.0), for ranking and counting albums. A play keeps its track's
 * own artist, so a compilation, or an album with a guest on a song, was an album for each of
 * them. Where an album's title was played under more than one artist, the library says whose album
 * a track is on, by the album there that has it (albumTracksOf). A track on no album there, or on
 * two artists' albums of that title, can't be told and counts under its own artist, so two artists'
 * "Greatest Hits" stay two. One rule for the Stats view, the Timeline's months and the agent
 * tools, over the whole record so a period's answer is the same as the year's.
 */
export function playedAlbums(
  events: readonly ListeningEvent[],
  pools: ReadonlyArray<{
    albums: ReadonlyArray<MediaNode>;
    tracks: ReadonlyArray<MediaNode>;
  }> | null,
): PlayedAlbumOf {
  const artistsOf = new Map<string, Set<string>>();
  for (const e of events) {
    if (e.kind !== "play" || !e.album) continue;
    const title = nameKey(e.album);
    const artists = artistsOf.get(title);
    if (artists) artists.add(nameKey(e.artist));
    else artistsOf.set(title, new Set([nameKey(e.artist)]));
  }
  const several = (title: string | null): boolean => (artistsOf.get(nameKey(title))?.size ?? 0) > 1;
  // each track of those titles, and the album it is on: null once two artists' albums have it
  const owners = new Map<string, { artist: string | null } | null>();
  for (const pool of pools ?? [])
    for (const { album, own } of albumsWithOwnTracks({
      albums: pool.albums.filter((a) => several(a.title)),
      tracks: pool.tracks.filter((t) => several(t.album)),
    }))
      for (const t of own) {
        const key = playKey(t.title, t.artist, t.album);
        const had = owners.get(key);
        if (had === undefined) owners.set(key, { artist: album.artist });
        else if (had && nameKey(had.artist) !== nameKey(album.artist)) owners.set(key, null);
      }
  return (e) => {
    const owner = owners.get(playKey(e.title, e.artist, e.album));
    return owner
      ? { key: playKey(null, owner.artist, e.album), artist: owner.artist }
      : asPlayed(e);
  };
}

/** `albumOf` is playedAlbums over the record and the library; without it a play counts toward the
 *  album its own artist names. */
export function statsFor(
  events: readonly ListeningEvent[],
  period?: { from: number; to: number } | null,
  albumOf: PlayedAlbumOf = asPlayed,
): ListeningStats {
  const albums = new Map<string, TopEntry>();
  const artists = new Map<string, TopEntry>();
  const tracks = new Map<string, TopEntry>();
  const stations = new Map<string, TopEntry>();
  const bySource = new Map<string, { seconds: number; count: number; unit: string }>();
  const byDay = new Map<number, number>();
  const byWeekdayHour = new Array<number>(7 * 24).fill(0);
  const quality = { lossless: 0, lossy: 0, unknown: 0, hires: 0 };
  const presets = new Map<string, TopEntry>();
  const playlists = new Map<string, TopEntry>();
  const started = {
    Presets: { seconds: 0, count: 0 },
    Playlists: { seconds: 0, count: 0 },
    Elsewhere: { seconds: 0, count: 0 },
  };
  const startedFrom = (e: ListeningEvent, secs: number, isPlay: boolean): void => {
    if (e.kind !== "play" && e.kind !== "radio-session") return;
    const via = e.via;
    const bucket =
      via?.kind === "preset"
        ? started.Presets
        : via?.kind === "playlist"
          ? started.Playlists
          : started.Elsewhere;
    bucket.seconds += secs;
    if (isPlay) bucket.count += 1;
    if (!via) return;
    const m = via.kind === "preset" ? presets : playlists;
    // a preset is a slot on one streamer: the streamer is part of the key
    const key =
      via.kind === "preset" ? `preset:${via.streamer ?? "?"}:${via.id}` : `playlist:${via.id}`;
    const row = m.get(key) ?? {
      name: via.kind === "preset" ? (via.name ?? `Preset ${via.id}`) : via.name,
      sub: null,
      album: null,
      plays: 0,
      seconds: 0,
      ...(via.kind === "preset" ? { streamer: via.streamer } : {}),
    };
    if (isPlay) row.plays += 1;
    row.seconds += secs;
    m.set(key, row);
  };
  let plays = 0;
  let listens = 0;
  let seconds = 0;
  let radioSeconds = 0;
  let externalSeconds = 0;
  let radioSongs = 0;
  for (const e of events) {
    if (period && (e.at < period.from || e.at >= period.to)) continue;
    // a station's own line, recorded before it was known for one (smoip radioTrackTitle), is no
    // song heard
    if (e.kind === "radio-track" && radioTrackTitle(e) == null) continue;
    const secs = secondsOf(e);
    if (secs > 0) {
      const d = dayStartOf(e.at);
      byDay.set(d, (byDay.get(d) ?? 0) + secs);
      const at = new Date(e.at);
      byWeekdayHour[((at.getDay() + 6) % 7) * 24 + at.getHours()] += secs;
      const src = sourceNameOf(e);
      const row = bySource.get(src) ?? {
        seconds: 0,
        count: 0,
        unit: e.kind === "radio-session" ? "songs heard" : "tracks",
      };
      row.seconds += secs;
      if (e.kind === "play" || e.kind === "external") row.count += 1;
      bySource.set(src, row);
    }
    if ((e.kind === "radio-session" || e.kind === "radio-track") && e.station) {
      const row = stations.get(e.station) ?? {
        name: e.station,
        sub: null,
        album: null,
        plays: 0,
        seconds: 0,
      };
      if (e.kind === "radio-session") row.seconds += secs;
      else row.plays += 1;
      stations.set(e.station, row);
    }
    if (e.kind === "radio-track") {
      radioSongs += 1;
      const row = bySource.get("Radio") ?? { seconds: 0, count: 0, unit: "songs heard" };
      row.count += 1;
      bySource.set("Radio", row);
    }
    if (e.kind === "radio-session") radioSeconds += secs;
    if (e.kind === "external") externalSeconds += secs;
    startedFrom(e, secs, e.kind === "play");
    if (e.kind !== "play") continue;
    const ev: ListeningPlayEvent = e;
    plays += 1;
    seconds += secs;
    if (isListen(ev.playedSeconds, ev.duration)) listens += 1;
    if (ev.lossless === true) {
      quality.lossless += secs;
      if (isHiRes({ bits: ev.bitDepth, rate: ev.sampleRate })) quality.hires += secs;
    } else if (ev.lossless === false) quality.lossy += secs;
    else quality.unknown += secs;
    const bump = (
      m: Map<string, TopEntry>,
      key: string,
      name: string,
      sub: string | null,
      album: string | null,
    ): void => {
      const row = m.get(key) ?? { name, sub, album, plays: 0, seconds: 0 };
      row.plays += 1;
      row.seconds += secs;
      m.set(key, row);
    };
    if (ev.album) {
      const on = albumOf(ev);
      bump(albums, on.key, ev.album, on.artist, ev.album);
    }
    if (ev.artist) bump(artists, playKey(null, ev.artist, null), ev.artist, null, null);
    bump(tracks, playKey(ev.title, ev.artist, ev.album), ev.title, ev.artist, ev.album);
  }
  return {
    plays,
    listens,
    seconds,
    radioSeconds,
    externalSeconds,
    radioSongs,
    albums: albums.size,
    artists: artists.size,
    tracks: tracks.size,
    days: byDay.size,
    topAlbums: top(albums),
    topArtists: top(artists),
    topTracks: top(tracks),
    topStations: [...stations.values()]
      .sort((a, b) => b.seconds - a.seconds || b.plays - a.plays || a.name.localeCompare(b.name))
      .slice(0, TOP),
    bySource: [...bySource.entries()]
      .map(([source, r]) => ({ source, ...r }))
      .sort((a, b) => b.seconds - a.seconds),
    quality,
    topPresets: top(presets),
    topPlaylists: top(playlists),
    startedFrom: (["Presets", "Playlists", "Elsewhere"] as const).map((label) => ({
      label,
      ...started[label],
    })),
    viaSeen: presets.size + playlists.size > 0,
    byWeekdayHour,
    byDay,
  };
}
