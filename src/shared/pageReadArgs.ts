import type { PageRead, TastyTunesApi } from "./ipc";

/**
 * A SECOND SCREEN'S READ IS ASKED WITH WHAT ITS HANDLER TAKES (0.18.0): each page read's
 * arguments, checked at the display server's read route before the window's handler sees them.
 * A number where a name goes, or a string where a list goes, was a 500 and a line in the app's log
 * pushed to every window; it is refused at the door now. Text and lists are bounded: a name, a key
 * or a query is a line, not a book, and a page's list of keys or names is at most a library's. The
 * tags of a station search are a handful: each is one request to a directory volunteers run.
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
const year: Check = (v) => Number.isInteger(v) && (v as number) >= 1900 && (v as number) <= 3000;

/** One check for each of a read's parameters, its optional ones too: THE TABLE FOLLOWS EACH
 *  HANDLER'S OWN SIGNATURE (TastyTunesApi), so a read that gains or loses a parameter doesn't
 *  typecheck until its checks do (a table kept by hand had a page's read refused with a 400 until
 *  someone remembered it). The shapes are the checks' own: the type holds their count. */
type ChecksFor<F> = F extends (...args: infer P) => unknown ? { [K in keyof P]-?: Check } : never;

const ARGS: { [M in PageRead]: ChecksFor<TastyTunesApi[M]> } = {
  albumArt: [text, text, maybe(text)],
  albumDiscArt: [albumRef],
  albumRecord: [albumRef],
  albumCredits: [albumRef],
  albumPlaces: [albumRef],
  albumVersions: [albumRef],
  albumSingles: [albumRef],
  albumsOfPeople: [list(record({ name: text, id: maybe(text) }), MAX_PEOPLE)],
  albumDrMap: [],
  artistAlbums: [text],
  artistBackdrop: [text],
  artistChoices: [],
  artistInfluences: [text],
  artistLogo: [text],
  artistPictures: [list(text)],
  artistWorkedWith: [text],
  audioLoudMany: [list(text)],
  audioStatsMany: [list(text)],
  discogsPressing: [albumRef],
  fetchAlbumInfo: [text, text, maybe(flag), maybe(albumRef)],
  fetchArtistInfo: [text, maybe(flag)],
  fetchTrackInfo: [trackQuery, maybe(flag)],
  libraryArtByKeys: [list(text)],
  listeningYear: [year],
  listeningYears: [],
  mediaIndexPools: [],
  pictureCredit: [text],
  playStats: [],
  radioByTags: [list(text, MAX_RADIO_TAGS)],
  radioSearch: [text],
  radioTop: [],
  soundsLike: [albumRef],
  trackLineage: [text],
};

/** Whether a page's read is asked with what its handler takes: no more arguments than it has, each
 *  of its shape (one left out, or null, only where it may be). */
export function pageReadArgsOk(method: PageRead, args: readonly unknown[]): boolean {
  const checks: readonly Check[] = ARGS[method];
  return args.length <= checks.length && checks.every((c, i) => c(args[i]));
}
