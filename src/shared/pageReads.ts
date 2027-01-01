import type { InvokeMethod, TastyTunesApi } from "./ipc";
import { isMbid } from "./mbid";
import { RELEASES_BY, RELEASES_SPANS } from "./model";
import { type PageLibraryApi, TRACKS_ASK_MAX } from "./pageLibrary";
import { STREAMING_KINDS } from "./streaming";
import { TRACK_ORDERS } from "./trackOrder";

/**
 * A SECOND SCREEN'S READS, ONE TABLE (0.18.0): the Liner Notes screen's and the Gallery's questions
 * (and the page's Library and Radio), none of which changes anything, answered for a page on the
 * network by the window's own handlers through the display server (/api/read), each behind the same
 * switches as in the window. Nothing else is answered there. One row a read, everything a page's
 * read is: its cost (held: answered from what the app holds and light to answer; counted: it may
 * ask outside the app, or walk the whole library, so the server's per-screen cap counts it),
 * whether it is the listening record's (answered only to a screen the owner allowed), the argument
 * a refresh rides in (never one from a page), each argument's check, and what its answer carries
 * (stations a page may then play), and whether it is one of the library's, which are the page's own
 * questions (shared/pageLibrary) rather than a window's handler. Cost, listening and refresh are required:
 * a read left without one doesn't compile (kept in six tables, "listening" forgotten had answered a
 * new record read to every screen with the address, and "refresh" forgotten let a page make the
 * app look something up again).
 *
 * A SECOND SCREEN'S READ IS ASKED WITH WHAT ITS HANDLER TAKES: each read's arguments, checked at
 * the read route before the window's handler sees them. A number where a name goes, or a string
 * where a list goes, was a 500 and a line in the app's log pushed to every window; it is refused at
 * the door now. Text and lists are bounded: a name, a key or a query is a line, not a book, and a
 * page's list of keys or names is at most a library's. The tags of a station search are a
 * handful: each is one request to a directory volunteers run.
 */

const MAX_TEXT = 2_000;
const MAX_LIST = 100_000;
/** The tags a page's station search may carry. */
export const MAX_RADIO_TAGS = 8;
/** The people one album-of-people ask names (an album's credits, at most). */
const MAX_PEOPLE = 500;

type Check = (v: unknown) => boolean;
const text: Check = (v) => typeof v === "string" && v.length <= MAX_TEXT;
const finite: Check = (v) => typeof v === "number" && Number.isFinite(v);
const flag: Check = (v) => typeof v === "boolean";
/** Absent or null (JSON carries an argument left out as null, and drops a field left out), or so. */
const maybe =
  (c: Check): Check =>
  (v) =>
    v == null || c(v);
const list =
  (c: Check, max = MAX_LIST): Check =>
  (v) =>
    Array.isArray(v) && v.length <= max && v.every(c);
const record =
  (fields: Record<string, Check>): Check =>
  (v) =>
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    Object.entries(fields).every(([k, c]) => c((v as Record<string, unknown>)[k]));

const copyFacts = record({
  art: maybe(text),
  server: maybe(text),
  host: maybe(text),
  secs: maybe(finite),
  rate: maybe(finite),
  bits: maybe(finite),
});
const trackQuery = record({
  artist: text,
  title: text,
  album: maybe(text),
  duration: maybe(finite),
  facts: maybe(copyFacts),
});
/** A library album by its server and id, or the album of the track playing. */
const albumRef: Check = (v) =>
  record({ album: record({ serverUdn: text, id: text }) })(v) || record({ playing: trackQuery })(v);
/** Which album its notes are asked of: a copy, or a missing album's release group. */
const notesRef: Check = (v) => record({ group: isMbid })(v) || albumRef(v);
const streamingSubject = record({
  kind: (v) => STREAMING_KINDS.some((k) => k === v),
  artist: text,
  title: text,
  id: maybe(isMbid),
  edition: maybe(text),
});
const releasesBy: Check = (v) => RELEASES_BY.some((b) => b === v);
const releasesSpan: Check = (v) => RELEASES_SPANS.some((s) => s === v);
/** The titles one ask for tracks names: an album's, and its name without a disc. */
const MAX_TITLES = 20;
/** A place in a list, or how many of it. */
const upTo =
  (max: number): Check =>
  (v) =>
    Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
const trackOrder: Check = (v) => TRACK_ORDERS.some((o) => o === v);
const tracksAsk = record({
  find: text,
  order: trackOrder,
  from: upTo(10_000_000),
  count: upTo(TRACKS_ASK_MAX),
});
const year: Check = (v) => Number.isInteger(v) && (v as number) >= 1900 && (v as number) <= 3000;

/** One check for each of a read's parameters, its optional ones too: THE TABLE FOLLOWS EACH
 *  HANDLER'S OWN SIGNATURE (TastyTunesApi), so a read that gains or loses a parameter doesn't
 *  typecheck until its checks do (a table kept by hand had a page's read refused with a 400 until
 *  someone remembered it). The shapes are the checks' own: the type holds their count. */
type ChecksFor<F> = F extends (...args: infer P) => unknown ? { [K in keyof P]-?: Check } : never;

/** What a page's read is. */
interface ReadRow<F> {
  /** held: answered from what the app holds and light to answer, never counted against a screen's
   *  cap; counted: it may ask outside the app (MusicBrainz, the archive, a directory) or walk the
   *  whole library (who else they worked with, the albums of a record's people, what sounds like
   *  it). The Library's pictures are asked as it scrolls, a few hundred artists in a moment:
   *  counted, a long scroll spent the screen's lookups. A chosen picture's copy, made the first
   *  time the choices are read, is one attempt at a time and waits after a failure. */
  cost: "held" | "counted";
  /** The listening record's: answered a screen only while the owner's listening switches are on
   *  (the record kept, and shown) and the screen is allowed, as its pushes are sent. */
  listening: boolean;
  /** The argument, by its place, that asks past main's cache: a page's ask is never a refresh (it
   *  asks what the window would, from what is kept). null for a read without one. */
  refresh: number | null;
  args: ChecksFor<F>;
  /** Its answer names stations, the only ones a page may then play (main/app/display). */
  stations?: true;
  /** One of the library's (media/pageLibrary), answered from the pools a rebuild keeps
   *  (media/mediaIndex poolsKept). */
  library?: true;
}

const ROWS = {
  // an album's cover when its own failed: another library's, else the archive's (lib/artFallback,
  // a second screen's cards too), behind the window's own switch
  albumArt: { cost: "counted", listening: false, refresh: null, args: [text, text, maybe(text)] },
  albumArtHeld: { cost: "held", listening: false, refresh: null, args: [text, text, maybe(text)] },
  albumDiscArt: { cost: "counted", listening: false, refresh: null, args: [albumRef] },
  albumRecord: { cost: "counted", listening: false, refresh: null, args: [albumRef] },
  // read from the matched release's kept answer, asking nothing
  albumCredits: { cost: "held", listening: false, refresh: null, args: [albumRef] },
  albumPlaces: { cost: "held", listening: false, refresh: null, args: [albumRef] },
  albumVersions: { cost: "counted", listening: false, refresh: null, args: [albumRef] },
  // an album the library doesn't have, by its MusicBrainz release group
  albumOfGroup: { cost: "counted", listening: false, refresh: null, args: [isMbid] },
  // where it is on the streaming services: one ask of MusicBrainz, when their menu is opened
  streamingPlaces: { cost: "counted", listening: false, refresh: null, args: [streamingSubject] },
  albumSingles: { cost: "counted", listening: false, refresh: null, args: [albumRef] },
  albumsOfPeople: {
    cost: "counted",
    listening: false,
    refresh: null,
    args: [list(record({ name: text, id: maybe(text) }), MAX_PEOPLE)],
  },
  albumDrMap: { cost: "held", listening: false, refresh: null, args: [] },
  artistAlbums: { cost: "counted", listening: false, refresh: null, args: [text, maybe(isMbid)] },
  artistBackdrop: { cost: "counted", listening: false, refresh: null, args: [text, maybe(isMbid)] },
  artistChoices: { cost: "held", listening: false, refresh: null, args: [] },
  artistInfluences: {
    cost: "counted",
    listening: false,
    refresh: null,
    args: [text, maybe(isMbid)],
  },
  artistLogo: { cost: "counted", listening: false, refresh: null, args: [text, maybe(isMbid)] },
  // the lyrics of a track that isn't playing, opened in Liner Notes (0.19.0); the playing one's have
  // a route of their own, never counted (displayServer /api/lyrics)
  fetchLyrics: {
    cost: "counted",
    listening: false,
    refresh: 1,
    args: [
      record({ artist: text, title: text, album: maybe(text), duration: maybe(finite) }),
      maybe(flag),
    ],
  },
  // never a lookup: a chosen picture, the server's own, a photo already known, or a cover
  artistPictures: { cost: "held", listening: false, refresh: null, args: [list(text)] },
  artistWorkedWith: { cost: "counted", listening: false, refresh: null, args: [text] },
  artistAppearsOn: { cost: "held", listening: false, refresh: null, args: [text] },
  similarArtists: { cost: "counted", listening: false, refresh: null, args: [text, maybe(isMbid)] },
  artistTopSongs: { cost: "counted", listening: false, refresh: null, args: [text, maybe(isMbid)] },
  artistReleases: { cost: "counted", listening: false, refresh: null, args: [text, maybe(isMbid)] },
  memberBands: { cost: "counted", listening: false, refresh: null, args: [text, maybe(isMbid)] },
  songCovers: { cost: "counted", listening: false, refresh: null, args: [text] },
  creditArtist: { cost: "counted", listening: false, refresh: null, args: [text, maybe(text)] },
  // the albums' kept genres, for the Library's Genre and the genres in Liner Notes
  libraryGenres: { cost: "held", listening: false, refresh: null, args: [] },
  libraryArtistIs: { cost: "counted", listening: false, refresh: null, args: [text, isMbid] },
  audioLoudMany: { cost: "held", listening: false, refresh: null, args: [list(text)] },
  audioStatsMany: { cost: "held", listening: false, refresh: null, args: [list(text)] },
  discogsPressing: { cost: "counted", listening: false, refresh: null, args: [albumRef] },
  fetchAlbumInfo: {
    cost: "counted",
    listening: false,
    refresh: 2,
    args: [text, text, maybe(flag), maybe(notesRef)],
  },
  fetchArtistInfo: {
    cost: "counted",
    listening: false,
    refresh: 1,
    args: [text, maybe(flag), maybe(isMbid)],
  },
  fetchTrackInfo: {
    cost: "counted",
    listening: false,
    refresh: 1,
    args: [trackQuery, maybe(flag)],
  },
  // the Recent list, for a second screen's Search (0.20.0): the plays, so the listening record's gate
  getRecents: { cost: "held", listening: true, refresh: null, args: [] },
  // whether the fanart.tv key and the Discogs token are saved, two yes-or-nos (never the store's
  // status, which says how each ends), for the Liner Notes hints that ask for one
  keysSaved: { cost: "held", listening: false, refresh: null, args: [] },
  libraryArtByKeys: { cost: "held", listening: false, refresh: null, args: [list(text)] },
  listeningYear: { cost: "held", listening: true, refresh: null, args: [year] },
  listeningYears: { cost: "held", listening: true, refresh: null, args: [] },
  // the library, a piece at a time (0.20.0, shared/pageLibrary): the page isn't sent its tracks whole
  libraryFind: {
    cost: "held",
    listening: false,
    refresh: null,
    args: [text, maybe(upTo(100))],
    library: true,
  },
  libraryShelf: { cost: "held", listening: false, refresh: null, args: [], library: true },
  libraryTitleTracks: {
    cost: "held",
    listening: false,
    refresh: null,
    args: [list(text, MAX_TITLES)],
    library: true,
  },
  libraryTracks: {
    cost: "held",
    listening: false,
    refresh: null,
    args: [tracksAsk],
    library: true,
  },
  libraryTrackPlace: {
    cost: "held",
    listening: false,
    refresh: null,
    args: [trackOrder, record({ serverUdn: text, id: text })],
    library: true,
  },
  // the new releases by the artists played are the listening record's; the popular ones anyone's
  newReleases: {
    cost: "counted",
    listening: true,
    refresh: null,
    args: [maybe(releasesBy), maybe(releasesSpan)],
  },
  popularReleases: {
    cost: "counted",
    listening: false,
    refresh: null,
    args: [maybe(releasesSpan)],
  },
  pictureCredit: { cost: "counted", listening: false, refresh: null, args: [text] },
  playStats: { cost: "held", listening: true, refresh: null, args: [] },
  // the station directory, for a second screen's Radio, behind the window's own switch
  radioByTags: {
    cost: "counted",
    listening: false,
    refresh: null,
    args: [list(text, MAX_RADIO_TAGS)],
    stations: true,
  },
  radioSearch: { cost: "counted", listening: false, refresh: null, args: [text], stations: true },
  radioTop: { cost: "counted", listening: false, refresh: null, args: [], stations: true },
  soundsLike: { cost: "counted", listening: false, refresh: null, args: [albumRef] },
  trackLineage: { cost: "counted", listening: false, refresh: null, args: [text] },
} as const satisfies { [M in InvokeMethod]?: ReadRow<TastyTunesApi[M]> } & {
  [M in keyof PageLibraryApi]: ReadRow<PageLibraryApi[M]> & { library: true };
};

export type PageRead = keyof typeof ROWS;
/** Every row as the readers below take it. */
const ROW: Record<PageRead, Omit<ReadRow<unknown>, "args"> & { args: readonly Check[] }> = ROWS;

/** What /api/lyrics says of a track that isn't the one playing: its lyrics are a read (fetchLyrics
 *  above), asked by the page's bridge (display/webBridge). */
export const NOT_PLAYING = "not-playing";

/** The reads a page may ask. */
export const PAGE_READS = Object.keys(ROWS) as PageRead[];
export const isPageRead = (m: unknown): m is PageRead =>
  typeof m === "string" && Object.hasOwn(ROWS, m);
const where = (pick: (m: PageRead) => boolean): ReadonlySet<PageRead> =>
  new Set(PAGE_READS.filter(pick));
/** The reads answered from what the app holds, never counted against a screen's cap. */
export const PAGE_READS_HELD = where((m) => ROW[m].cost === "held");
/** The listening record's reads (displayServer, listeningFor). */
export const PAGE_READS_LISTENING = where((m) => ROW[m].listening);
/** The reads whose answers name stations a page may then play. */
export const PAGE_READS_STATIONS = where((m) => ROW[m].stations === true);
/** Whether a read is one of the library's. */
export const isLibraryRead = (m: PageRead): m is keyof PageLibraryApi => ROW[m].library === true;
/** A read's refresh argument, by its place, or null. */
export const pageReadRefresh = (m: PageRead): number | null => ROW[m].refresh;

/** Whether a page's read is asked with what its handler takes: no more arguments than it has, each
 *  of its shape (one left out, or null, only where it may be). */
export function pageReadArgsOk(method: PageRead, args: readonly unknown[]): boolean {
  const checks = ROW[method].args;
  return args.length <= checks.length && checks.every((c, i) => c(args[i]));
}
