// Listening: the one definition of a listen, the play stats the Library's lenses fold, the
// listening record's events and sessions, and the resume run (what "carry on" means for
// the album that was playing).

import type { MediaNode } from "./media";
import { bothInLibrary, creditNames } from "../credits";
import { editionless } from "../versionNotes";
import { albumTracksOf, trackArtists } from "./media";
import {
  type CopyFacts,
  type CopyRow,
  artAddress,
  copiesOf,
  nodeFacts,
  sameCopyRow,
} from "./copies";
import { nameKey, plainKey } from "@shared/keys";

/**
 * The ONE definition of "a listen", shared by the scrobbler and the listening
 * record: a track counts once it has actually PLAYED for half its length or
 * four minutes, whichever is first — the Last.fm/Audioscrobbler convention
 * ListenBrainz also recommends. Tracks shorter than the floor never count,
 * and the floor doubles as the record's write threshold (below it a play is
 * a skip-burst, not history). Real played seconds only: pauses don't count
 * and seeks can't cheat — the accumulation rule, not this predicate, owns
 * that.
 */
export const LISTEN_FLOOR_SECS = 30;
export const LISTEN_CAP_SECS = 240;
export function listenThresholdSecs(durationSecs: number | null): number {
  return durationSecs != null ? Math.min(durationSecs / 2, LISTEN_CAP_SECS) : LISTEN_CAP_SECS;
}
/**
 * How far a library play may run past its track's length before the excess is the clock's, not the
 * music's. A play's time is wall-clock time while the state is play, so a play left open across a
 * gap the app can't see (the computer asleep while the streamer plays on, a socket that died
 * quietly) would carry the whole gap. Past its length plus this slack, a library play counts as
 * its length, as it most likely played to its end: bounded when the play closes, and on read for
 * lines already written (the file itself is never rewritten).
 */
export const PLAY_OVERRUN_SECS = 30;
export function boundedPlayedSeconds(kind: string, played: number, duration: unknown): number {
  // an external play too (AirPlay, Connect): its title or length can lag a track change, and a
  // real record held 23.8 hours of such overrun (0.16.0-rc.8, read-only, the file as written)
  if ((kind !== "play" && kind !== "external") || typeof duration !== "number" || !(duration > 0))
    return played;
  return played > duration + PLAY_OVERRUN_SECS ? Math.round(duration) : played;
}

/** The house definition in words — the Listens only chip, the Plays tile,
 *  anywhere a "listen" needs explaining, so no two surfaces phrase it apart. */
export const LISTEN_DEFINITION = `A listen is a play that ran for at least half its track, or ${LISTEN_CAP_SECS / 60} minutes, whichever is shorter.`;

export function isListen(playedSecs: number, durationSecs: number | null): boolean {
  if (durationSecs != null && durationSecs < LISTEN_FLOOR_SECS) return false;
  return playedSecs >= listenThresholdSecs(durationSecs);
}

/**
 * The listening record's CONTENT KEY for a track (0.8.0, the record's reading
 * surfaces): title, artist and album, each trimmed, lowercased and
 * whitespace-collapsed. The record stores tags raw and matches at read time,
 * so this is the one place the match rule lives — main builds the stats with
 * it and the renderer looks nodes up with it. Improving the match (feat.
 * stripping, diacritics) happens here and applies to all history at once.
 */
export function playKey(
  title: string | null | undefined,
  artist: string | null | undefined,
  album: string | null | undefined,
): string {
  const n = (v: string | null | undefined): string => nameKey(v).replace(/\s+/g, " ");
  return `${n(title)}|${n(artist)}|${n(album)}`;
}

/**
 * The artist and album of a playKey (its last two parts): what a track's PICTURE shares with
 * every track of its album, so a play whose own cover is lost can show its album's (2026-10-11:
 * the streamer serves only the current track's cover, and of 25 AirPlay plays of one album
 * the device log had captured the cover once). Null when the key names no artist or no album
 * (an empty pair would match every untitled play).
 */
export function playAlbumKey(key: string): string | null {
  const of = playAlbum(key);
  return of ? `${of.artist}|${of.album}` : null;
}
/** The same two told apart, as the key spells them (lowercased): what an album's cover is asked for by. */
export function playAlbum(key: string): { artist: string; album: string } | null {
  const last = key.lastIndexOf("|");
  const before = last > 0 ? key.lastIndexOf("|", last - 1) : -1;
  if (before < 0) return null;
  const artist = key.slice(before + 1, last);
  const album = key.slice(last + 1);
  return artist && album ? { artist, album } : null;
}

/** One track's tally in the record: recorded plays (each ≥ the 30s floor),
 *  listens (the house definition), the most recent start, and seconds heard. */
export interface PlayStat {
  plays: number;
  listens: number;
  lastAt: number;
  seconds: number;
}
/** The record aggregated for the reading surfaces: per-track tallies keyed by
 *  playKey, the most recent plays in order (for "pick up where you left
 *  off"), and when the record began. Built once by main from the files and
 *  kept current in the renderer by folding each new play event in. */
export interface PlayStats {
  tracks: Record<string, PlayStat>;
  /** The same tallies split by what tells copies apart (0.13.0): per play key, one bucket per
   *  set of facts its plays carried (copies.ts). `tracks` stays the sum, for the surfaces about
   *  the listening itself (History, Rediscover); a library row reads its copy's share
   *  (copyStat). */
  variants: Record<string, PlayVariant[]>;
  recent: ListeningPlayEvent[];
  since: number | null;
  /** Every RUN of plays per album (keyed playKey(null, null, album)), oldest
   *  first — the album header's "played whole N times" (0.8.0 round two). */
  albumRuns: Record<string, AlbumRun[]>;
}
/** The most recent plays kept in `recent` — enough for any album run. */
export const PLAY_STATS_RECENT = 300;
/** An empty fold, for a reader that builds its own (a streamer's slice of the record). */
export function emptyPlayStats(): PlayStats {
  return { tracks: {}, variants: {}, recent: [], since: null, albumRuns: {} };
}

/** One bucket of a track's plays: the facts they share and their tally. */
export interface PlayVariant extends PlayStat {
  facts: CopyFacts;
}

/** What a play says about the copy it was (copies.ts): the picture's address and host the
 *  record kept (plays from before 0.13.0 kept neither), its length, rate and depth. */
export function playFacts(
  e: Pick<ListeningPlayEvent, "artUrl" | "artHost" | "duration" | "sampleRate" | "bitDepth">,
): CopyFacts {
  return {
    art: artAddress(e.artUrl),
    host: e.artHost ?? null,
    secs: e.duration,
    rate: e.sampleRate,
    bits: e.bitDepth,
  };
}

const factsId = (f: CopyFacts): string =>
  [
    f.art ?? "",
    f.host ?? "",
    f.secs != null ? Math.round(f.secs) : "",
    f.rate ?? "",
    f.bits ?? "",
  ].join("|");

/** The library's tracks by play key, made on the first ask: the other copies a row's plays are
 *  told apart from (copyStat). */
export function peersByPlayKey(
  pools: ReadonlyArray<{ tracks: ReadonlyArray<MediaNode> }>,
): (key: string) => readonly MediaNode[] {
  let byKey: Map<string, MediaNode[]> | null = null;
  return (key) => {
    if (!byKey) {
      byKey = new Map();
      for (const g of pools)
        for (const t of g.tracks) {
          const k = playKey(t.title, t.artist, t.album);
          const list = byKey.get(k);
          if (list) list.push(t);
          else byKey.set(k, [t]);
        }
    }
    return byKey.get(key) ?? [];
  };
}

/**
 * A library track's tally: the plays of its title, artist and album that are this copy's
 * (0.13.0). `peers` are the library's tracks that might share its play key (the index's, the
 * listing's); the track itself counts whether or not it is among them. With no other copy the
 * whole tally is its own; otherwise each bucket of plays goes to the copies its facts could be
 * (copiesOf), and a bucket the facts cannot place counts on every copy, as before.
 */
export function copyStat(
  stats: Pick<PlayStats, "tracks" | "variants">,
  node: CopyRow,
  peers: readonly CopyRow[],
): PlayStat | null {
  const k = playKey(node.title, node.artist, node.album);
  const all = stats.tracks[k];
  if (!all) return null;
  const copies = [node];
  for (const p of peers)
    if (playKey(p.title, p.artist, p.album) === k && !copies.some((c) => sameCopyRow(c, p)))
      copies.push(p);
  const buckets = stats.variants[k];
  if (copies.length <= 1 || !buckets) return all;
  let row: PlayStat | null = null;
  for (const b of buckets) {
    if (!copiesOf(b.facts, copies, nodeFacts).includes(node)) continue;
    row ??= { plays: 0, listens: 0, lastAt: 0, seconds: 0 };
    row.plays += b.plays;
    row.listens += b.listens;
    row.lastAt = Math.max(row.lastAt, b.lastAt);
    row.seconds += b.seconds;
  }
  return row;
}

/** "Not heard in a while": an album played, then left this long (the History
 *  screen's Rediscover shelf and the MCP's history_shelves quiet shelf). */
export const REDISCOVER_QUIET_DAYS = 90;

/**
 * An album's tallies in the record: its tracks' plays summed, the latest of
 * them, how many tracks it has and how many of those were played, by content
 * (playKey over albumTracksOf).
 * ONE home for "has this album been played, and when": the History screen's
 * Rediscover shelves, the MCP's history_shelves, history_stats for an album by
 * its ids and list_albums' played filter all read it. Given `peersOf` (the library's tracks by play key), the tally is this
 * copy's own, as the Albums lens reads it (0.13.0); without, every copy's together,
 * as Rediscover's one row per album wants it.
 */
export function albumTally(
  album: MediaNode,
  pool: {
    albums: ReadonlyArray<Pick<MediaNode, "title" | "artist">>;
    tracks: ReadonlyArray<MediaNode>;
  },
  stats: Pick<PlayStats, "tracks" | "variants">,
  peersOf?: (key: string) => readonly CopyRow[],
): PlayStat & { tracks: number; played: number } {
  const tracks = albumTracksOf(album, pool);
  let plays = 0;
  let listens = 0;
  let seconds = 0;
  let lastAt = 0;
  let played = 0;
  for (const t of tracks) {
    const k = playKey(t.title, t.artist, t.album);
    const st = peersOf ? copyStat(stats, t, [...peersOf(k), ...tracks]) : stats.tracks[k];
    if (!st) continue;
    plays += st.plays;
    listens += st.listens;
    seconds += st.seconds;
    lastAt = Math.max(lastAt, st.lastAt);
    played += 1;
  }
  return { plays, listens, seconds, lastAt, tracks: tracks.length, played };
}

/** Library tracks keyed by editionless title: the index "is this in the library" asks. */
export function titleIndexOf(
  pools: ReadonlyArray<{ tracks: ReadonlyArray<MediaNode> }>,
): Map<string, MediaNode[]> {
  const index = new Map<string, MediaNode[]>();
  for (const pool of pools)
    for (const n of pool.tracks) {
      const k = editionless(n.title);
      const list = index.get(k);
      if (list) list.push(n);
      else index.set(k, [n]);
    }
  return index;
}

/** Every artist the index's tracks name, by key: read once for each index. */
const indexArtists = new WeakMap<Map<string, MediaNode[]>, Set<string>>();
function artistsIn(index: Map<string, MediaNode[]>): Set<string> {
  let names = indexArtists.get(index);
  if (!names) {
    names = new Set();
    for (const list of index.values())
      for (const n of list)
        for (const a of [...trackArtists(n), n.albumArtist]) if (a) names.add(plainKey(a));
    indexArtists.set(index, names);
  }
  return names;
}

/**
 * The library's copy of this track, null without one. The editionless title, and, when the line
 * names one, an artist: any of the track's performers or its album artist
 * against the credit or one of the names a streaming credit packs ("A & B",
 * "A feat. B"). Content identity, the record's rule; never a server id. Of several, the one on the
 * album the line names, then the one titled as the line is.
 */
export function inLibraryIndex(
  index: Map<string, MediaNode[]>,
  title: string,
  artist: string | null,
  album: string | null = null,
): MediaNode | null {
  let copies = index.get(editionless(title)) ?? [];
  if (artist && copies.length > 0) {
    const joins = bothInLibrary((name) => artistsIn(index).has(plainKey(name)));
    const names = new Set(creditNames(artist, joins).map(plainKey));
    names.add(plainKey(artist));
    copies = copies.filter((n) =>
      [...trackArtists(n), n.albumArtist].some((a) => a != null && names.has(plainKey(a))),
    );
  }
  const titled = copies.filter((n) => plainKey(n.title) === plainKey(title));
  const onAlbum = (list: MediaNode[]): MediaNode | undefined =>
    album ? list.find((n) => plainKey(n.album) === plainKey(album)) : undefined;
  return onAlbum(titled) ?? onAlbum(copies) ?? titled[0] ?? copies[0] ?? null;
}
/** Fold one record line into the stats. Library plays only: an "external"
 *  line (AirPlay, casting) never counts, even on a content match — a count
 *  means "played from the library". Main builds with it, the renderer folds
 *  each pushed event with it, so the two never disagree. */
export function foldPlayEvent(stats: PlayStats, e: ListeningEvent): void {
  if (e.kind !== "play") return;
  const ev = e;
  const k = playKey(ev.title, ev.artist, ev.album);
  const row = stats.tracks[k] ?? { plays: 0, listens: 0, lastAt: 0, seconds: 0 };
  row.plays += 1;
  if (isListen(ev.playedSeconds, ev.duration)) row.listens += 1;
  if (ev.at > row.lastAt) row.lastAt = ev.at;
  row.seconds += ev.playedSeconds;
  stats.tracks[k] = row;
  // the copy's bucket, replaced rather than changed (the renderer folds into a shallow copy)
  const facts = playFacts(ev);
  const id = factsId(facts);
  const buckets = stats.variants[k] ?? [];
  const at = buckets.findIndex((b) => factsId(b.facts) === id);
  const was = at >= 0 ? buckets[at] : { facts, plays: 0, listens: 0, lastAt: 0, seconds: 0 };
  const bucket: PlayVariant = {
    facts: was.facts,
    plays: was.plays + 1,
    listens: was.listens + (isListen(ev.playedSeconds, ev.duration) ? 1 : 0),
    lastAt: Math.max(was.lastAt, ev.at),
    seconds: was.seconds + ev.playedSeconds,
  };
  stats.variants[k] =
    at >= 0 ? buckets.map((b, i) => (i === at ? bucket : b)) : [...buckets, bucket];
  // the album's runs: this play extends the last run when the previous
  // library play was the same album within the session gap, else opens one
  if (ev.album) {
    const ak = playKey(null, null, ev.album);
    const runs = stats.albumRuns[ak] ?? (stats.albumRuns[ak] = []);
    const prev = stats.recent[stats.recent.length - 1];
    const last = runs[runs.length - 1];
    const continues =
      prev != null &&
      last != null &&
      playKey(null, null, prev.album) === ak &&
      ev.at >= prev.at &&
      ev.at - last.endAt <= SESSION_GAP_MS;
    // a run's facts are its first play's, less the length: they say which copy of the album
    // it was (a later play from another copy of the same album would continue it, a rare mix)
    if (!continues)
      runs.push({
        startAt: ev.at,
        endAt: ev.at,
        plays: 0,
        listened: [],
        facts: { ...facts, secs: null },
      });
    const run = runs[runs.length - 1];
    run.plays += 1;
    run.endAt = Math.max(run.endAt, ev.at + ev.playedSeconds * 1000);
    if (isListen(ev.playedSeconds, ev.duration) && !run.listened.includes(k)) run.listened.push(k);
  }
  stats.recent.push(ev);
  if (stats.recent.length > PLAY_STATS_RECENT)
    stats.recent.splice(0, stats.recent.length - PLAY_STATS_RECENT);
  if (stats.since == null || ev.at < stats.since) stats.since = ev.at;
}

/** "Pick up where you left off": the most recent RUN of plays from one album
 *  (consecutive plays of the same album with at most `gapMs` between one
 *  play's end and the next's start), if it ended within `withinMs`. Shared
 *  by the resume card and the MCP history_resume / resume_album tools. */
export interface ResumeRun {
  album: string;
  artist: string | null;
  /** The run's plays, in order. */
  plays: ListeningPlayEvent[];
  /** The last play in the run, and whether it counted as a listen. */
  last: ListeningPlayEvent;
  lastListened: boolean;
}
export function resumeRun(
  recent: ReadonlyArray<ListeningPlayEvent>,
  now: number = Date.now(),
  { withinMs = 7 * 86_400_000, gapMs = 30 * 60_000 } = {},
): ResumeRun | null {
  if (recent.length === 0) return null;
  const last = recent[recent.length - 1];
  if (!last.album) return null;
  const endOf = (e: ListeningPlayEvent): number => e.at + e.playedSeconds * 1000;
  if (now - endOf(last) > withinMs) return null;
  const key = (e: ListeningPlayEvent): string => playKey(null, null, e.album);
  const plays: ListeningPlayEvent[] = [last];
  for (let i = recent.length - 2; i >= 0; i--) {
    const e = recent[i];
    if (key(e) !== key(last)) break;
    if (plays[0].at - endOf(e) > gapMs) break;
    plays.unshift(e);
  }
  return {
    album: last.album,
    artist: last.artist,
    plays,
    last,
    lastListened: isListen(last.playedSeconds, last.duration),
  };
}

/** Given the album's tracks in running order, the track to resume from: the
 *  one after the last listened track, or the interrupted track itself when
 *  the last play never became a listen. Null when the run reached the end. */
export function resumeTarget(run: ResumeRun, tracks: ReadonlyArray<MediaNode>): MediaNode | null {
  if (tracks.length < 2) return null;
  const is = (t: MediaNode | undefined, e: ListeningPlayEvent | undefined): boolean =>
    !!t && !!e && playKey(t.title, null, null) === playKey(e.title, null, null);
  // several of one name ("Allegro", "Interlude"): the one the plays before it lead up to
  const ledUpTo = (i: number): number => {
    let n = 0;
    while (is(tracks[i - n], run.plays.at(-1 - n))) n++;
    return n;
  };
  let idx = -1;
  tracks.forEach((t, i) => {
    if (is(t, run.last) && (idx < 0 || ledUpTo(i) > ledUpTo(idx))) idx = i;
  });
  if (idx < 0) return null;
  if (!run.lastListened) return tracks[idx];
  return idx + 1 < tracks.length ? tracks[idx + 1] : null;
}

/**
 * One line of the listening record (history/<year>.jsonl in userData).
 *
 * The envelope is versioned PER LINE (`v`) so exported files survive
 * concatenation across versions, carries the tz offset for day-boundary
 * stats, and evolves ADDITIVELY ONLY: readers skip unknown fields and
 * unknown kinds, which is what makes future event types (diary notes, skip
 * events, action events) additive rather than migrations. Tag values are
 * stored RAW — normalization is the matcher's job at read time, so matching
 * can improve without rewriting history. `at` is when the play STARTED
 * (epoch ms); `tzOffsetMin` is `Date#getTimezoneOffset()` at write time.
 */
export interface ListeningEventBase {
  v: 1;
  at: number;
  tzOffsetMin: number;
  kind: string;
  /** The streamer that played it, by udn (0.8.0 on, additive): the record is one
   *  listening life across every streamer the app has driven, and this is what
   *  lets a reader narrow it to one. Lines written before it carry none. */
  streamer?: string | null;
}
/** How a play was STARTED, when one of TastyTunes' own verbs started it (0.8.0,
 *  additive): a preset recall or a playlist activation. It rides on play and
 *  radio-session lines only while what the verb loaded is what is playing (its
 *  queue entries, or its station); a preset pressed on the streamer or a queue
 *  another app built never carries it, so a reader must say "started from
 *  TastyTunes", never "played from a preset". */
/**
 * WHAT THE STREAMER WAS DOING WHEN IT WENT TO SLEEP (0.10.0). The streamer reports nothing
 * while it sleeps, so the app keeps this itself, per streamer, saved across restarts: the
 * standby face offers it and Resume puts it back. Four kinds, from what the Evo keeps through
 * network standby (live-probed 2026-10-06): a queue track (the same entry comes back paused,
 * but at 0:00, so the position is the app's to remember), a station (it comes back and
 * reconnects by itself), a streaming service (AirPlay comes back on its input with no track:
 * the session lived on the phone), an input (it comes back on the same input, unless a TV on
 * HDMI pulls it onto ARC).
 */
export interface HeldState {
  /** The streamer's udn. */
  streamer: string;
  /** When the app last saw this state live. */
  at: number;
  kind: "queue" | "radio" | "service" | "input";
  /** The source to come back on: MEDIA_PLAYER, IR, AIRPLAY, SPDIF_TOSLINK… */
  sourceId: string;
  sourceName: string | null;
  /** The track's title, or the station's name. */
  title: string | null;
  artist: string | null;
  album: string | null;
  artUrl: string | null;
  /** A queue track: its queue entry, how far into it, and its length (seconds). */
  queueId: number | null;
  position: number | null;
  duration: number | null;
  /** The preset or playlist that started it, when one did. */
  via: ListeningVia | null;
}

export type ListeningVia =
  /** A preset is a slot on one streamer, so the streamer's udn is part of its identity
   *  (slot 3 on two streamers are two presets); null only when the device never said. */
  | { kind: "preset"; id: number; name: string | null; streamer: string | null }
  | { kind: "playlist"; id: string; name: string };
/** A library play (MEDIA_PLAYER, USB included) — the only kind that feeds
 *  play counts. Format facts are captured at play time; provenance fields
 *  ride along where known but are never identity. */
export interface ListeningPlayEvent extends ListeningEventBase {
  kind: "play";
  title: string;
  artist: string | null;
  album: string | null;
  playedSeconds: number;
  duration: number | null;
  codec: string | null;
  sampleRate: number | null;
  bitDepth: number | null;
  lossless: boolean | null;
  source: string | null;
  sourceId: string | null;
  via?: ListeningVia;
  /** The picture's address the streamer reported, when it is the copy's own (a media server's;
   *  never the streamer's drive's, which changes with every standby), and the host it came from
   *  either way (0.13.0, additive): which copy of a track this was (copies.ts). */
  artUrl?: string | null;
  artHost?: string | null;
}
/** A stretch of internet radio on one station — "heard", never a listen. */
export interface ListeningRadioSessionEvent extends ListeningEventBase {
  kind: "radio-session";
  station: string | null;
  radioId: number | null;
  playedSeconds: number;
  via?: ListeningVia;
}
/** A track a station announced during a session (keyed station:title, the
 *  recents convention) — a sighting, with no played-time semantics. */
export interface ListeningRadioTrackEvent extends ListeningEventBase {
  kind: "radio-track";
  station: string | null;
  title: string;
  artist: string | null;
}
/** Playback from an external source (AirPlay, Chromecast, the streamer's own
 *  services) — logged with its source, excluded from library counts even on
 *  a content match: a count means "played from the library". */
export interface ListeningExternalEvent extends ListeningEventBase {
  kind: "external";
  source: string | null;
  sourceId: string | null;
  title: string | null;
  artist: string | null;
  album: string | null;
  playedSeconds: number;
  duration: number | null;
}
export type ListeningEvent =
  | ListeningPlayEvent
  | ListeningRadioSessionEvent
  | ListeningRadioTrackEvent
  | ListeningExternalEvent;

/** The kinds of line this version reads, and the highest version of a line it reads: a line past
 *  either (a later version's) stays in the file and is counted apart, never as a play. */
export const LISTENING_KINDS: readonly ListeningEvent["kind"][] = [
  "play",
  "radio-session",
  "radio-track",
  "external",
];
export const LISTENING_VERSION = 1;

/** A LISTENING SESSION (0.8.0, History round two): consecutive record lines
 *  with at most SESSION_GAP_MS between one line's end and the next's start,
 *  over every kind — a library run, a radio stretch, an AirPlay evening, or
 *  one evening spanning them. The Timeline's unit; whole-album listens
 *  (albumRuns) use the same gap. */
export const SESSION_GAP_MS = 30 * 60_000;

export interface ListeningSession {
  startAt: number;
  endAt: number;
  /** In time order. */
  events: ListeningEvent[];
}

/** When a line's play ended: its start plus the seconds it played (a radio
 *  sighting has no played time and ends where it starts). */
export function eventEnd(e: ListeningEvent): number {
  return (
    e.at +
    ("playedSeconds" in e && typeof e.playedSeconds === "number" ? e.playedSeconds * 1000 : 0)
  );
}

export function groupSessions(
  events: readonly ListeningEvent[],
  gapMs: number = SESSION_GAP_MS,
): ListeningSession[] {
  const sorted = [...events].sort((a, b) => a.at - b.at);
  const out: ListeningSession[] = [];
  for (const e of sorted) {
    const cur = out[out.length - 1];
    if (cur && e.at - cur.endAt <= gapMs) {
      cur.events.push(e);
      cur.endAt = Math.max(cur.endAt, eventEnd(e));
    } else out.push({ startAt: e.at, endAt: eventEnd(e), events: [e] });
  }
  return out;
}

/** One RUN of plays from one album (consecutive library plays of the same
 *  album, SESSION_GAP_MS apart at most), with the distinct tracks heard as
 *  LISTENS — the renderer decides "whole" against the album's indexed tracks,
 *  since the record carries no track counts. */
export interface AlbumRun {
  startAt: number;
  endAt: number;
  plays: number;
  listened: string[];
  /** Which copy of the album the run was (0.13.0): its first play's facts, less the length. */
  facts?: CopyFacts;
}

/** The Settings truth row: what the record holds and whether writes work. */
export interface ListeningRecordStats {
  events: number;
  bytes: number;
  /** Epoch ms of the earliest event, or null for an empty record. */
  since: number | null;
  /** Torn/unparseable lines encountered while reading — surfaced, never
   *  silently dropped. */
  unreadableLines: number;
  /** Lines a later version wrote (a kind or version this one doesn't read): kept in the record,
   *  counted apart, never as plays. */
  laterLines: number;
  /** The last append failure (disk full, permissions), or null while writes
   *  are healthy. */
  writeError: string | null;
  /** The open play being timed right now (its title, or the station), or
   *  null while nothing plays. Not yet on disk: it is written when the play
   *  closes. */
  pending: string | null;
  /** True once the open play has crossed the floor, so closing it WILL
   *  write an event; false while a change would still discard it. */
  pendingEligible: boolean;
}

/**
 * The years' events as one list, in the years' order given (each year in append order). A loop,
 * never push(...year): a spread passes every line as an argument, and past about 105,000 lines in
 * a year (a station left on adds one per announced title) the call throws, the whole record
 * unreadable to the stats, the History screen and an agent while the file itself is whole.
 */
export function eventsOfYears<T>(
  loaded: Readonly<Record<number, readonly T[] | undefined>>,
  years: readonly number[],
): T[] {
  const out: T[] = [];
  for (const y of years) for (const e of loaded[y] ?? []) out.push(e);
  return out;
}

/** The years of a loaded record, oldest first. */
export const yearsOldestFirst = (loaded: Readonly<Record<number, unknown>>): number[] =>
  Object.keys(loaded)
    .map(Number)
    .sort((a, b) => a - b);
