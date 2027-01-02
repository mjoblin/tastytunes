import {
  inLibraryIndex,
  titleIndexOf,
  trackArtists,
  type ListeningEvent,
  type MediaIndexPools,
  type MediaNode,
} from "./model";
import { editionless } from "./versionNotes";
import { plainKey } from "@shared/keys";
import { isStationLine, radioTrackTitle } from "./smoip";

/**
 * HEARD ELSEWHERE (0.8.0, the History screen's Elsewhere tab): the artists the
 * record met away from the library — through AirPlay, a cast, the streamer's
 * own services, or on internet radio — and how each relates to what the
 * library holds. ONE list, of artists: the tracks and radio songs met elsewhere
 * are mostly unknown where their artists are recognized, and a row's job is to
 * say whether it relates to something the library holds and to offer more about
 * it. Pure; the view sorts and filters.
 *
 * A track heard through a source and a song a station announced are the same
 * item here, music met away from the library, keyed by content, so one song
 * heard on AirPlay and on a station is one line with both places on it. A
 * station's announcement is a sighting, not a measured play; "heard" counts
 * both, which is honest enough at this altitude.
 */
/** The most heard first, then the most recently heard: the Elsewhere view's "heard" order, and
 *  history_elsewhere's (0.16.0: the tool had answered in the order the artists were first heard, so
 *  its first twenty were the record's first day). */
export const mostHeardFirst = (
  a: { heard: number; lastAt: number },
  b: { heard: number; lastAt: number },
): number => b.heard - a.heard || b.lastAt - a.lastAt;

export interface HeardTrack {
  key: string;
  title: string;
  artist: string | null;
  album: string | null;
  /** Where it was heard — sources (AirPlay, a service) and stations, most first. */
  where: string[];
  heard: number;
  lastAt: number;
  /** The library's own copy of this track (content identity), null without one: what its row's mark
   *  says and what its click opens, so one never stands without the other. */
  copy: MediaNode | null;
}
export interface HeardArtist {
  key: string;
  name: string;
  /** Most heard first. */
  tracks: HeardTrack[];
  heard: number;
  lastAt: number;
  /** Sources and stations across the tracks, most heard first. */
  where: string[];
  /** Albums by this artist in the library (the album-artist credit). */
  albums: number;
  /** Tracks in the library that credit them as a performer — a guest spot on
   *  someone else's album, a loose single. */
  credits: number;
  /** THE LIBRARY'S OWN RULE FOR AN ARTIST PAGE, nothing looser: albums as the
   *  album artist, or a performer credit on a track. The server's bare artist
   *  index used to count too, and it lists names its tags mention that no
   *  album or track in the index credits — "in your library" with a Go to
   *  artist that landed on an empty lens. */
  inLibrary: boolean;
  /** Of the tracks heard, how many the library holds. */
  ownedTracks: number;
}
export interface Heard {
  artists: HeardArtist[];
  /** The sources seen (AirPlay, a service…), most heard first. */
  sources: string[];
  /** Distinct stations that announced something. */
  stations: number;
}

/** A station's announcement as artist and song. Stations pack both into one
 *  "Artist - Song" text; the record keeps it raw and this reads it at display
 *  time (the record's rule: normalization is the reader's job). */
export function splitRadioTitle(
  title: string,
  artist: string | null,
): { artist: string | null; song: string } {
  if (artist) return { artist, song: title.trim() };
  const i = title.indexOf(" - ");
  return i > 0
    ? { artist: title.slice(0, i).trim(), song: title.slice(i + 3).trim() }
    : { artist: null, song: title.trim() };
}

/** Letters and digits alone, lower-cased: how a radio line's artist is looked for in its title. */
const loose = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** Whether a title names its artist beside the song ("Shaggy - It Wasn't Me"): a song named after
 *  its artist, or with the name in it ("Hey Bo Diddley"), only names itself. */
const names = (title: string, who: string): boolean =>
  (/\s[-–—|/~]\s|:\s|\sby\s/i.test(title) && loose(title).includes(loose(who))) ||
  (title.toLowerCase().startsWith(who.toLowerCase()) &&
    /^\s*[-–—|/~]\s*\S/.test(title.slice(who.length)));

/**
 * A STATION'S SONG AS ONE LINE (0.18.0-rc.2): most stations announce a song as one "Artist - Song"
 * title, which the song covers, the lyrics and the heart read; some send the artist apart (a
 * station heard through its own player's stream: "It Wasn't Me", artist "Shaggy"), and the line
 * showed the song alone and nothing could split it. The artist goes before the song unless the
 * title already names it or the artist is the station's own name.
 */
export function radioLine(
  title: string | null,
  artist: string | null,
  station: string | null,
): string | null {
  const who = artist?.trim();
  if (!title || !who || !loose(who)) return title;
  if (names(title, who) || (station && loose(station) === loose(who))) return title;
  // the station's own line between songs, the last song's artist still beside it: no one's song
  if (isStationLine(title, station, who)) return title;
  return `${who} - ${title}`;
}

/**
 * THE PLAYING STATION'S SONG LINE from what the streamer reports (play_state's metadata, else
 * now_playing's lines): ONE rule for the window's Now Playing (lib/format) and the display server's
 * check of a page's cover ask (playingRadioSong), which had kept its own reading of the title
 * alone and refused every cover a page asked for a station that sends its artist apart.
 */
export function stationSongLine(
  md: { title?: string | null; artist?: string | null; station?: string | null } | null | undefined,
  display: { line1?: string | null; line2?: string | null } | null | undefined,
): string | null {
  return radioLine(
    md?.title ?? display?.line2 ?? null,
    md?.artist ?? null,
    md?.station ?? display?.line1 ?? null,
  );
}

/**
 * THE PLAYING STATION'S SONG as artist and song, from what the streamer reports: the song line
 * (stationSongLine) split at its " - ", or null when the title is no song (the station's own line
 * between songs, shared/smoip isStationLine; its name echoed) or doesn't split into both (a show's
 * name). ONE rule for what is looked up as the song (its cover, its menu's search): the window's
 * Now Playing (lib/format) and the display server's check of a page's cover ask
 * (playingRadioSong) both read it.
 */
export function stationSong(
  md: { title?: string | null; artist?: string | null; station?: string | null } | null | undefined,
  display: { line1?: string | null; line2?: string | null } | null | undefined,
): { artist: string; song: string } | null {
  const title = md?.title ?? display?.line2 ?? null;
  const station = md?.station ?? display?.line1 ?? null;
  if (title == null || radioTrackTitle({ title, station, artist: md?.artist ?? null }) == null)
    return null;
  const line = stationSongLine(md, display);
  if (!line) return null;
  const { artist, song } = splitRadioTitle(line, null);
  return artist && song ? { artist, song } : null;
}

/** A tally of names, read back most-counted first. */
class Tally {
  private counts = new Map<string, number>();
  add(name: string, n = 1): void {
    this.counts.set(name, (this.counts.get(name) ?? 0) + n);
  }
  get size(): number {
    return this.counts.size;
  }
  entries(): Array<[string, number]> {
    return [...this.counts.entries()].sort((a, b) => b[1] - a[1]);
  }
  list(): string[] {
    return this.entries().map(([name]) => name);
  }
}

export function heardElsewhere(
  events: readonly ListeningEvent[],
  pools: readonly MediaIndexPools[] | null,
): Heard {
  const index = titleIndexOf(pools ?? []);
  // the library's artists by NAME, as the Artists lens counts them: album-artist
  // credits, and performer credits on tracks (a featured singer has a page with
  // their one track). Not the server's artist containers: those are tag-derived
  // and can name someone nothing in the index credits.
  const albumsBy = new Map<string, number>();
  const creditsBy = new Map<string, number>();
  for (const pool of pools ?? []) {
    for (const a of pool.albums) {
      const k = plainKey(a.artist);
      if (k) albumsBy.set(k, (albumsBy.get(k) ?? 0) + 1);
    }
    for (const t of pool.tracks)
      for (const name of trackArtists(t)) {
        const k = plainKey(name);
        if (k) creditsBy.set(k, (creditsBy.get(k) ?? 0) + 1);
      }
  }

  const tracks = new Map<string, HeardTrack & { places: Tally }>();
  const sources = new Tally();
  const stations = new Set<string>();
  const note = (
    title: string,
    artist: string | null,
    album: string | null,
    place: string,
    at: number,
    held: () => MediaNode | null,
  ): void => {
    const key = `${editionless(title)}|${plainKey(artist)}`;
    let t = tracks.get(key);
    if (!t) {
      t = {
        key,
        title,
        artist,
        album,
        where: [],
        heard: 0,
        lastAt: 0,
        copy: held(),
        places: new Tally(),
      };
      tracks.set(key, t);
    }
    t.heard += 1;
    t.places.add(place);
    if (at >= t.lastAt) {
      t.lastAt = at;
      t.album = album ?? t.album;
    }
  };
  for (const e of events) {
    if (e.kind === "external" && e.title) {
      const source = e.source ?? "Another source";
      sources.add(source);
      note(e.title, e.artist, e.album, source, e.at, () =>
        inLibraryIndex(index, e.title ?? "", e.artist, e.album),
      );
    } else if (e.kind === "radio-track" && e.title && radioTrackTitle(e) != null) {
      // a station's own line, recorded before it was known for one (shared/smoip radioTrackTitle),
      // is no song heard
      const { artist, song } = splitRadioTitle(e.title, e.artist);
      const station = e.station ?? "Internet radio";
      if (e.station) stations.add(e.station);
      note(
        song,
        artist,
        null,
        station,
        e.at,
        () =>
          // a station that sends "Song - Artist" instead is matched the other way round
          inLibraryIndex(index, song, artist) ??
          (artist != null ? inLibraryIndex(index, artist, song) : null),
      );
    }
  }

  const byArtist = new Map<string, Array<HeardTrack & { places: Tally }>>();
  for (const t of tracks.values()) {
    const k = plainKey(t.artist) || "unknown";
    const list = byArtist.get(k);
    if (list) list.push(t);
    else byArtist.set(k, [t]);
  }
  const artists: HeardArtist[] = [...byArtist.entries()].map(([key, list]) => {
    list.sort(mostHeardFirst);
    const where = new Tally();
    for (const t of list) for (const [place, n] of t.places.entries()) where.add(place, n);
    const albums = albumsBy.get(key) ?? 0;
    const credits = creditsBy.get(key) ?? 0;
    return {
      key,
      name: list[0].artist ?? "Unknown artist",
      tracks: list.map(({ places, ...t }) => ({ ...t, where: places.list() })),
      heard: list.reduce((n, t) => n + t.heard, 0),
      lastAt: Math.max(...list.map((t) => t.lastAt)),
      where: where.list(),
      albums,
      credits,
      inLibrary: albums > 0 || credits > 0,
      ownedTracks: list.filter((t) => t.copy != null).length,
    };
  });

  return { artists, sources: sources.list(), stations: stations.size };
}
