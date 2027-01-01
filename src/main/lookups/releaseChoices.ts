import {
  albumCopyOf,
  albumTracksOf,
  pressingKnown,
  type AlbumCopy,
  type AlbumOfGroup,
  type AlbumRecord,
  type AlbumReleasePick,
  type AlbumReleaseRef,
  type AlbumReleaseState,
  type AlbumCreditGrid,
  type AlbumPlaces,
  type AlbumVersions,
  type DiscogsPressing,
  type MediaIndexPools,
  type MediaNode,
  type ReleaseChoice,
  type ReleaseListing,
  type ReleaseScan,
} from "@shared/model";
import { nameKey } from "@shared/keys";
import { yearOf } from "@shared/dates";
import { mbIdIn, mbidOf } from "@shared/mbid";
import { clearMatch, heldByLater, matchOf, setMatch, type AlbumMatch } from "../data/albumMatches";
import { lengthsOf } from "./choiceFollows";
import { pools as indexPools } from "../media/mediaIndex";
import { albumTitleKey, albumTitleQuery } from "./albumInfo";
import {
  forgetUnfinished,
  groupOf,
  matchAlbum,
  matchDeps,
  matchKept,
  notedGroupOf,
} from "./albumMatch";
// loaded with the chooser: its forgetting of an album's Track answers hears every kept match,
// a pick's too (trackInfo's onMatchKept)
import "./trackInfo";
import { MB, mbFetch, type Fetched } from "./mb";
import { labelsOf } from "./releaseLabels";
import {
  keepRelease,
  keptRelease,
  matchedGroupOf,
  releaseAnswer,
  releaseReadNow,
} from "./releaseAnswers";
import {
  audioMedia,
  copyTracksOf,
  listedTracks,
  releaseTracks,
  type MbReleaseAnswer,
} from "./releaseMatch";
import { creditPhrase } from "./leadCredit";
import { copyForTrack } from "./releaseTrack";
import { discogsPressingFor } from "./discogs";
import { creditGrid } from "./albumCredits";
import { DiskCache } from "./diskCache";
import { placesOf } from "./albumPlaces";
import { fetchReleaseArt } from "./releaseArt";

/**
 * CHOOSING A COPY'S RELEASE (0.18.0, Liner Notes step 1): "Wrong album? Choose the right one". A
 * copy's match is shown with the releases it could be: the matched release's group's pressings
 * (or the album's group, by its notes), and a search by the album's names for those of another
 * group, the copy's track count first. A person picks one (or pastes its MusicBrainz link), says
 * it is none of them, or has it matched again. A choice stands: the quiet pass and every look
 * read it and ask nothing, and only another choice, or matching again, replaces it. What
 * MusicBrainz lists is kept thirty days, so the chooser opens on it at once; its Refresh list asks
 * again. The album's
 * saved Track answers are forgotten with each change, so its tracks are read from the new
 * release when someone looks.
 */

/** A release as a search or a release group's listing names it, with what a choice shows. */
interface MbReleaseRow {
  id: string;
  title?: string;
  status?: string | null;
  date?: string | null;
  country?: string | null;
  disambiguation?: string | null;
  "track-count"?: number;
  media?: Array<{ format?: string | null; "track-count"?: number }>;
  "label-info"?: Array<{ "catalog-number"?: string | null; label?: { name?: string } | null }>;
}

/** A release's row as the chooser shows it, from a listing or a kept answer. */
export function choiceOf(r: MbReleaseRow | MbReleaseAnswer, copyTracks: number): ReleaseChoice {
  const answer = r as MbReleaseAnswer;
  const tracks = answer.media?.some((m) => m.tracks)
    ? releaseTracks(answer).length
    : listedTracks(r);
  const label = labelsOf(r)[0] ?? null;
  const catalog = r["label-info"]?.find((l) => l["catalog-number"])?.["catalog-number"] ?? null;
  return {
    id: r.id,
    title: r.title ?? "",
    date: r.date || null,
    country: r.country ?? null,
    label,
    catalog,
    formats: (r.media ?? []).flatMap((m) => (m.format ? [m.format] : [])),
    tracks: tracks || null,
    status: r.status ?? null,
    note: (r as MbReleaseRow).disambiguation || null,
    fits: tracks === copyTracks,
  };
}

/** The choices in the chooser's order, each once: the copy's track count first, then official,
 *  then the earliest; one with no date after those dated. */
export function orderChoices(choices: readonly ReleaseChoice[]): ReleaseChoice[] {
  const rank = (c: ReleaseChoice): number[] => [c.fits ? 1 : 0, c.status === "Official" ? 1 : 0];
  return [...new Map(choices.map((c) => [c.id, c])).values()].sort((a, b) => {
    const x = rank(a);
    const y = rank(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
    return (a.date || "9999").localeCompare(b.date || "9999");
  });
}

/** A release's id from a MusicBrainz release link, or the id itself; null for anything else. */
export const releaseIdIn = (text: string): string | null =>
  /musicbrainz\.org\//i.test(text) ? mbIdIn(text.trim(), "release") : mbidOf(text);

/** An album copy: the album and its own tracks, in running order, and the copy it is (its key
 *  and length, which its match is kept by). */
export interface CopyOnRef {
  album: MediaNode;
  tracks: MediaNode[];
  key: string;
  copy: AlbumCopy;
}

/** The copy a ref names: a library album by its server and id, or the playing track's album
 *  (lookups/releaseTrack's copy for the track); null when no ready index holds it. An album come
 *  to through a server's folders can have another id there than the index's, so one whose id the
 *  index doesn't have is found by its names, when they name one album of that server's. */
export function copyOfRef(
  ref: AlbumReleaseRef,
  pools: readonly MediaIndexPools[],
): CopyOnRef | null {
  if ("playing" in ref) {
    const on = copyForTrack(ref.playing, pools);
    return on ? onRef(on.album, on.tracks) : null;
  }
  const pool = pools.find((p) => p.udn === ref.album.serverUdn);
  const album =
    pool?.albums.find((a) => a.id === ref.album.id) ?? (pool ? byNames(ref.album, pool) : null);
  if (!pool || !album) return null;
  const tracks = albumTracksOf(album, pool);
  return tracks.length ? onRef(album, tracks) : null;
}

/** The one album of a server's a title and artist name (and the year, where they name several);
 *  null when none or more than one is left: a guess would choose another copy's release. */
function byNames(
  { title, artist, year }: { title?: string; artist?: string | null; year?: string | null },
  pool: MediaIndexPools,
): MediaNode | null {
  if (!title) return null;
  const named = pool.albums.filter(
    (a) =>
      nameKey(a.title) === nameKey(title) && (!artist || nameKey(a.artist) === nameKey(artist)),
  );
  const left = named.length > 1 && year ? named.filter((a) => a.year === year) : named;
  return left.length === 1 ? left[0] : null;
}

const onRef = (album: MediaNode, tracks: MediaNode[]): CopyOnRef => {
  const copy = album.copy ?? albumCopyOf(album, tracks);
  return { album, tracks, key: copy.key, copy };
};

/** The release group of the copy a ref names, by its match (a page's album, or the copy a play's
 *  track is on), asking nothing; null with no copy, no release, or no kept answer. */
export function matchedGroupOfRef(ref: AlbumReleaseRef): string | null {
  const c = copyOfRef(ref, indexPools());
  return c ? matchedGroupOf(c.copy) : null;
}

/** What the chooser opens on, asking nothing: the copy, its match, and the matched release's
 *  row from its kept answer. */
export function stateOf(c: CopyOnRef): AlbumReleaseState {
  const match = matchOf(c.copy) ?? null;
  const kept = match?.release ? keptRelease(match.release) : null;
  const release = kept ? choiceOf(kept, c.tracks.length) : null;
  // a copy that is one disc of a set is read from that disc, so the disc's tracks are its count
  if (kept && release && match?.medium != null) {
    release.tracks = copyTracksOf(kept, match.medium).length || release.tracks;
    release.fits = release.tracks === c.tracks.length;
  }
  return {
    title: c.album.title,
    artist: c.album.artist ?? null,
    tracks: c.tracks.length,
    match: match
      ? {
          release: match.release,
          how: match.how,
          chosen: match.chosen === true,
          ...(match.medium != null ? { medium: match.medium } : {}),
        }
      : null,
    release,
    firstYear: yearOf(kept?.["release-group"]?.["first-release-date"]),
    ...(heldByLater(c.copy) ? { later: true } : {}),
  };
}

/** What the chooser leans on, so a test can stand in for the network. */
export interface ChoiceDeps {
  /** `fresh` asks MusicBrainz even when the gate has the answer from the last minute. */
  ask(url: string, urgent: boolean, fresh?: boolean): Promise<Fetched>;
  host(): string | null;
}

const defaults = (host: () => string | null): ChoiceDeps => ({ ask: mbFetch, host });

/** What MusicBrainz lists, kept: a release group's releases (every version of an album, 0.18.0), a
 *  search's releases of an album's names, and the group a search by those names finds. */
const versionsCache = new DiskCache<{ rows: ReleaseChoice[]; at: number }>("albumVersions", 2000);
const namedCache = new DiskCache<{ rows: ReleaseChoice[]; at: number }>("albumsNamed", 500);
const groupCache = new DiskCache<{ group: string | null; at: number }>("albumGroupNamed", 500);
/** How long a listing stands before it is asked again: pressings are added slowly. */
const VERSIONS_STAND_MS = 30 * 24 * 60 * 60 * 1000;

/** Whether what was kept is read as it is: within its thirty days, and no refresh pressed. */
const readAsKept = <K extends { at: number }>(
  kept: K | null | undefined,
  fresh: boolean,
): boolean => kept != null && !fresh && Date.now() - kept.at <= VERSIONS_STAND_MS;

/** A listing as the copy asking reads it. Which rows have its track count is worked out here at
 *  every read, never kept: a kept row's was the first copy's to ask. */
interface Listed {
  rows: ReleaseChoice[];
  /** MusicBrainz answered all of it, now or within its thirty days; else it may be old or part. */
  whole: boolean;
}
const listedFor = (rows: readonly ReleaseChoice[], copyTracks: number, whole: boolean): Listed => ({
  rows: rows.map((r) => ({ ...r, fits: r.tracks === copyTracks })),
  whole,
});

/** The album's release group: the one its notes were read from, else the one a search by its names
 *  found, that search kept. `whole` false when the search went unanswered. */
async function chooserGroup(
  album: MediaNode,
  deps: ChoiceDeps,
  fresh: boolean,
): Promise<{ group: string | null; whole: boolean }> {
  const noted = album.artist ? notedGroupOf(album) : null;
  if (!album.artist || noted) return { group: noted, whole: true };
  // by what the search's groups are ranked by, the whole title and the year: under the title without
  // its bracket, "Alive (Live)" was given the studio album's group, and one of two self-titled
  // albums the other's
  const key = `${album.artist}|${nameKey(album.title)}|${album.year ?? ""}`;
  const kept = groupCache.get(key);
  if (kept && readAsKept(kept, fresh)) return { group: kept.group, whole: true };
  const group = await groupOf(album, true, deps);
  if (group === undefined) return { group: kept?.group ?? null, whole: false };
  groupCache.set(key, { group, at: Date.now() });
  return { group, whole: true };
}

/** The releases a search by the album's names finds, only those of this title (any edition of it):
 *  the search names other albums too. null when it went unanswered with none kept. */
async function namedListing(
  album: MediaNode,
  copyTracks: number,
  deps: ChoiceDeps,
  fresh: boolean,
): Promise<Listed | null> {
  const query = `${albumTitleQuery("release", album.title)} AND artist:${JSON.stringify(album.artist)}`;
  const kept = namedCache.get(query);
  if (kept && readAsKept(kept, fresh)) return listedFor(kept.rows, copyTracks, true);
  const got = await deps.ask(
    `${MB}/ws/2/release?query=${encodeURIComponent(query)}&fmt=json&limit=50`,
    true,
  );
  if (got.kind === "error") return kept ? listedFor(kept.rows, copyTracks, false) : null;
  const want = albumTitleKey(album.title);
  const found =
    got.kind === "ok" ? ((got.body as { releases?: MbReleaseRow[] }).releases ?? []) : [];
  const rows = found
    .filter((r) => albumTitleKey(r.title) === want)
    .map((r) => choiceOf(r, copyTracks));
  namedCache.set(query, { rows, at: Date.now() });
  return listedFor(rows, copyTracks, true);
}

/**
 * The releases the copy could be, in the chooser's order: the matched release's group's (else
 * the album's group's, by its notes or one search), every one, since a regional edition may carry
 * another title; and a search by the album's names, for a match made to another album of that name.
 * Read from what is kept, asking for what isn't or, with `fresh` (Refresh list), for all of it
 * again, what was kept standing where MusicBrainz doesn't answer. null when it answered none of
 * the asks and nothing was kept.
 */
export async function choicesFor(
  c: CopyOnRef,
  deps: ChoiceDeps,
  fresh = false,
): Promise<ReleaseListing | null> {
  // a later version's match is settled: nothing to choose from here
  if (heldByLater(c.copy)) return { choices: [], whole: true };
  const asking: ChoiceDeps = fresh
    ? { ...deps, ask: (url, urgent) => deps.ask(url, urgent, true) }
    : deps;
  const copyTracks = c.tracks.length;
  const match = matchOf(c.copy);
  const kept = match?.release ? keptRelease(match.release) : null;
  const matched = kept?.["release-group"]?.id;
  const { group, whole } = matched
    ? { group: matched, whole: true }
    : await chooserGroup(c.album, asking, fresh);
  const listings: Array<Listed | null> = [];
  if (group) listings.push(await groupListing(group, copyTracks, asking, fresh));
  if (c.album.artist) listings.push(await namedListing(c.album, copyTracks, asking, fresh));
  if (listings.length > 0 && listings.every((l) => l === null)) return null;
  return {
    choices: orderChoices([
      ...(kept ? [choiceOf(kept, copyTracks)] : []),
      ...listings.flatMap((l) => l?.rows ?? []),
    ]),
    whole: whole && listings.every((l) => l?.whole === true),
  };
}

/** What a match says of a person choosing it: when, and the track lengths it is found again by if
 *  the album's tags change (lookups/choiceFollows). */
function chosenNow(c: CopyOnRef): Pick<AlbumMatch, "at" | "chosen" | "lengths"> {
  const lengths = lengthsOf(c.tracks);
  return { at: Date.now(), chosen: true, ...(lengths ? { lengths } : {}) };
}

/**
 * A person's pick for a copy: a release (kept as a choice, its answer asked for and kept), none
 * of them (kept as a choice of none: the album's tracks are then looked up by their names), or
 * matching again (the match cleared and made now, as the matcher would). The state after it, or
 * why it couldn't be made.
 */
export async function pickFor(
  c: CopyOnRef,
  pick: AlbumReleasePick,
  deps: ChoiceDeps,
): Promise<{ ok: true; state: AlbumReleaseState } | { ok: false; why: string }> {
  if (heldByLater(c.copy))
    return {
      ok: false,
      why: "A later version of TastyTunes matched this album, so it stays as it is.",
    };
  // a pick replaces whatever this session left unfinished for the copy
  forgetUnfinished(c.copy);
  if ("release" in pick) {
    const id = releaseIdIn(pick.release);
    if (!id) return { ok: false, why: "That isn't a MusicBrainz release link." };
    const answer = keptRelease(id) ?? (await releaseAnswer(id, true, deps.ask));
    if (answer === null) return { ok: false, why: "MusicBrainz has no release at that link." };
    if (answer === undefined) return { ok: false, why: "MusicBrainz didn't answer." };
    keepRelease(answer);
    setMatch(c.copy, { release: answer.id, how: "chosen", ...chosenNow(c) });
  } else if ("none" in pick) {
    setMatch(c.copy, { release: null, how: "none", ...chosenNow(c) });
  } else {
    // the match it had, a choice included, stands until a new one is made: MusicBrainz not
    // answering puts it back rather than leaving the copy with nothing
    const had = matchOf(c.copy);
    clearMatch(c.copy);
    const made = await matchAlbum(c.album, c.tracks, { urgent: true }, matchDeps(deps.host()));
    // not kept (MusicBrainz didn't answer, or a share of the asks ran out): the old one stands
    if ((!made || made.unfinished) && had) {
      setMatch(c.copy, had);
      return {
        ok: false,
        why: "MusicBrainz didn't answer, so the album keeps the release it had.",
      };
    }
  }
  // every listener of a kept match hears a pick too (the Track tab's answers forgotten, the
  // library's credit index brought up to date)
  matchKept(c.album, c.tracks);
  return { ok: true, state: stateOf(c) };
}

/**
 * The record in hand for the Liner Notes screen: the copy's state, its match made now when it has
 * none (someone is looking, as the Track tab's look does), and the matched release's scans when
 * `scansOn` (Missing album art, the switch that names the archive): the export's choice of scans,
 * the copy's own pressing first (lookups/releaseArt).
 */
export async function recordFor(
  c: CopyOnRef,
  scansOn: boolean,
  deps: ChoiceDeps,
): Promise<AlbumRecord> {
  if (!matchOf(c.copy))
    await matchAlbum(c.album, c.tracks, { urgent: true }, matchDeps(deps.host())).catch(() => null);
  // a match whose release's answer is no longer kept (the notes cleared in Settings, or past the
  // store's cap) asks for it again by its id, as a Track tab look does, and keeps it
  const named = matchOf(c.copy)?.release;
  // ... and one kept from a narrower request (the places, 0.18.0) is asked again once, fresh
  const kept = named ? keptRelease(named) : null;
  if (named && (!kept || !releaseReadNow(kept))) {
    const answer = await releaseAnswer(named, true, deps.ask, kept != null).catch(() => undefined);
    if (answer) keepRelease(answer);
  }
  const state = stateOf(c);
  const id = state.match?.release;
  const group = id ? keptRelease(id)?.["release-group"]?.id : null;
  if (!scansOn || !id || !group) return { state, scans: null };
  const art = await fetchReleaseArt(group, c.tracks.length, id).catch(() => null);
  if (!art || art === "unreachable" || art.images.length === 0) return { state, scans: null };
  // the copy's own pressing's scans when the archive has them; else another pressing's, said so
  return {
    state,
    scans: art.images,
    scansOf: {
      own: releaseIdIn(art.release) === id,
      date: art.date,
      country: art.country,
      formats: art.formats,
    },
  };
}

/**
 * EVERY VERSION OF THE ALBUM (0.18.0, the Album tab, from the architecture calls): the release
 * group of the copy's matched release, its releases as the chooser words them (one listing, kept 30
 * days, that a look and the chooser both read), each with
 * the library's copies matched to it (whose measurements the screen shows beside it) and the one the
 * copy was matched to marked. null with no match, no kept answer, or no answer from MusicBrainz.
 */
export async function versionsFor(
  c: CopyOnRef,
  deps: ChoiceDeps,
  pools: readonly MediaIndexPools[],
): Promise<AlbumVersions | null> {
  const match = matchOf(c.copy);
  const group = match?.release ? keptRelease(match.release)?.["release-group"]?.id : null;
  if (!match?.release || !group) return null;
  const rows = await groupRows(group, c.tracks.length, deps);
  return rows ? withYours(rows, match.release, pools) : null;
}

/** A release group's releases as the chooser's rows (`copyTracks` the copy's track count, which
 *  marks the ones that fit; 0 for an album the library lacks), kept 30 days, for the chooser and
 *  every look at an album's versions alike: as many as MusicBrainz says there are, up to
 *  VERSIONS_PAGES. The rows kept when MusicBrainz doesn't answer; else null. */
async function groupListing(
  group: string,
  copyTracks: number,
  deps: ChoiceDeps,
  fresh = false,
): Promise<Listed | null> {
  const kept = versionsCache.get(group);
  if (kept && readAsKept(kept, fresh)) return listedFor(kept.rows, copyTracks, true);
  const listed: MbReleaseRow[] = [];
  // a page unanswered partway: the rows so far are shown and never kept as the whole list
  let whole = true;
  for (let page = 0; page < VERSIONS_PAGES; page++) {
    const got = await deps.ask(
      `${MB}/ws/2/release?release-group=${encodeURIComponent(group)}&inc=media+labels&fmt=json&limit=100${page ? `&offset=${page * 100}` : ""}`,
      true,
    );
    if (got.kind !== "ok") {
      // a group MusicBrainz no longer has is an answer; no answer leaves what was kept
      if (page === 0 && got.kind === "missing")
        return listedFor(kept?.rows ?? [], copyTracks, true);
      if (page === 0) return kept ? listedFor(kept.rows, copyTracks, false) : null;
      whole = false;
      break;
    }
    const body = got.body as { releases?: MbReleaseRow[]; "release-count"?: number };
    listed.push(...(body.releases ?? []));
    if ((page + 1) * 100 >= (body["release-count"] ?? 0)) break;
  }
  const rows = listed.map((r) => choiceOf(r, copyTracks));
  if (!whole)
    return listedFor(kept && kept.rows.length > rows.length ? kept.rows : rows, copyTracks, false);
  versionsCache.set(group, { rows, at: Date.now() });
  return listedFor(rows, copyTracks, true);
}

/** The rows alone, for a look at an album's versions. */
const groupRows = async (
  group: string,
  copyTracks: number,
  deps: ChoiceDeps,
): Promise<ReleaseChoice[] | null> => (await groupListing(group, copyTracks, deps))?.rows ?? null;

/** An album the library lacks, its page as read (the version read, its tracks, who played and where
 *  it was made), kept by its release group: APART FROM THE RELEASE STORE, which holds the library's
 *  own matched releases alone (releaseAnswers' rule) at a cap the quiet matching pass stops short
 *  of; a page kept there belonged to no copy, and enough of them (a screen naming group after group)
 *  pushed the library's own out, its discography marks and credit grids with them. KEPT WITH ITS
 *  DAY AND WHAT WAS READ: asked again past the versions' own thirty days (credits added at
 *  MusicBrainz since arrive), or when this build reads more of a release than the page was read
 *  with (GROUP_PAGE_READ, raised by the round that reads more). */
const groupPageCache = new DiskCache<
  Omit<AlbumOfGroup, "versions" | "scans"> & { at?: number; read?: number }
>("albumOfGroup", 500);
/** What a missing album's page is read for: 1, its tracks, credits and places; 2, whose each track
 *  is where that isn't the album's artist (a compilation's). Raise it when the page reads more of
 *  its release, and the pages kept before are read again as they are looked at. */
const GROUP_PAGE_READ = 2;

/** Whether a kept page stands: read at this build's level, within the versions' own thirty days,
 *  of the version chosen now. */
export const groupPageStands = (
  page: { release: { id: string } | null; at?: number; read?: number } | null | undefined,
  chosen: string | null,
  now: number,
): boolean =>
  page != null &&
  (page.release?.id ?? null) === chosen &&
  (page.read ?? 0) >= GROUP_PAGE_READ &&
  page.at != null &&
  now - page.at <= VERSIONS_STAND_MS;

/**
 * AN ALBUM THE LIBRARY DOESN'T HAVE (0.18.0, Liner Notes: a cover of an artist's album missing from
 * the library opens its own page): its versions as every version of a copy's album are listed, and
 * its earliest official version that lists any tracks (else its earliest) read as a copy's matched
 * release is (one request, its page kept in its own cache): its tracks, who played on them and
 * where it was made, and its booklet on the archive with `scansOn`. null when MusicBrainz lists no
 * releases for the group, undefined when it didn't answer (shared/model NotesUnanswered).
 */
export async function albumOfGroupFor(
  group: string,
  deps: ChoiceDeps,
  scansOn = false,
): Promise<AlbumOfGroup | null | undefined> {
  const rows = await groupRows(group, 0, deps);
  // no rows at all is no answer (groupListing); a group with no releases answers with none
  if (!rows) return undefined;
  if (rows.length === 0) return null;
  const versions = withYours(rows, "", []).versions;
  const listing = versions.filter((v) => (v.tracks ?? 0) > 0);
  const chosen = listing.find((v) => v.status === "Official") ?? listing[0] ?? versions[0] ?? null;
  const kept = groupPageCache.get(group);
  let page = kept;
  if (!groupPageStands(kept, chosen?.id ?? null, Date.now())) {
    // read, never kept in the release store (a library copy's kept answer is read as it is)
    const answer = chosen
      ? await releaseAnswer(chosen.id, true, deps.ask).catch(() => undefined)
      : null;
    // MusicBrainz didn't answer: the page kept for this version as it stands, else the versions
    // alone; asked again on the next look either way
    if (answer === undefined) {
      if (kept && kept.release?.id === chosen?.id) page = kept;
      else
        return { versions, release: chosen, tracks: [], credits: null, places: null, scans: null };
    } else {
      page = {
        release: chosen,
        tracks: answer ? tracksOfAnswer(answer) : [],
        credits: answer ? creditGrid(answer) : null,
        places: answer ? placesOf(answer) : null,
        at: Date.now(),
        read: GROUP_PAGE_READ,
      };
      groupPageCache.set(group, page);
    }
  }
  if (!page) return null;
  // its booklet, the archive's for this version (else another of the group's)
  let scans: ReleaseScan[] | null = null;
  if (scansOn && chosen) {
    const art = await fetchReleaseArt(group, page.tracks.length || null, chosen.id).catch(
      () => null,
    );
    if (art && art !== "unreachable" && art.images.length > 0) scans = art.images;
  }
  const { at: _at, read: _read, ...shown } = page;
  return { versions, ...shown, scans };
}

/** A release's tracks as a missing album's page lists them: the disc, the number as printed, the
 *  title and the length, and whose it is where the release credits another than its own artist. */
function tracksOfAnswer(answer: MbReleaseAnswer): AlbumOfGroup["tracks"] {
  const whose = nameKey(creditPhrase(answer["artist-credit"]));
  return audioMedia(answer).flatMap((m) =>
    [...(m.tracks ?? [])]
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((t) => {
        const ms = t.length ?? t.recording?.length ?? null;
        const by = creditPhrase(t["artist-credit"]);
        return {
          disc: m.position ?? 1,
          number: t.number ?? String(t.position ?? ""),
          title: t.title ?? t.recording?.title ?? "",
          seconds: ms != null ? Math.round(ms / 1000) : null,
          ...(by && nameKey(by) !== whose ? { artist: by } : {}),
        };
      }),
  );
}

/** Pages of a group's releases read for every version: five hundred, past any album but the most
 *  reissued few. */
const VERSIONS_PAGES = 5;

/** The rows with the library's copies matched to each, the copy's own marked, by date. */
function withYours(
  rows: readonly ReleaseChoice[],
  current: string,
  pools: readonly MediaIndexPools[],
): AlbumVersions {
  const ids = new Set(rows.map((r) => r.id));
  const yours = new Map<string, AlbumVersions["versions"][number]["yours"]>();
  for (const pool of pools)
    for (const a of pool.albums) {
      const release = a.copy ? matchOf(a.copy)?.release : null;
      if (!release || !ids.has(release) || !a.serverUdn) continue;
      const list = yours.get(release) ?? [];
      list.push({ serverUdn: a.serverUdn, id: a.id, title: a.title, artist: a.artist ?? null });
      yours.set(release, list);
    }
  return {
    versions: [...rows]
      .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"))
      .map((r) => ({ ...r, yours: yours.get(r.id) ?? [], current: r.id === current })),
  };
}

/** The chooser's three calls as the IPC answers them, the copy found in the ready indexes. */
export const releaseChooser = (host: () => string | null) => {
  const deps = defaults(host);
  const find = (ref: AlbumReleaseRef): CopyOnRef | null => copyOfRef(ref, indexPools());
  /** The copy's matched release's kept answer, and the disc of it the copy is, when it is one. */
  const keptFor = (
    ref: AlbumReleaseRef,
  ): { answer: MbReleaseAnswer; medium: number | null } | null => {
    const c = find(ref);
    const match = c ? matchOf(c.copy) : null;
    const answer = match?.release ? keptRelease(match.release) : null;
    return answer ? { answer, medium: match?.medium ?? null } : null;
  };
  return {
    state: (ref: AlbumReleaseRef): AlbumReleaseState | null => {
      const c = find(ref);
      return c ? stateOf(c) : null;
    },
    choices: async (ref: AlbumReleaseRef, fresh: boolean): Promise<ReleaseListing | null> => {
      const c = find(ref);
      return c ? choicesFor(c, deps, fresh) : null;
    },
    record: async (ref: AlbumReleaseRef, scansOn: boolean): Promise<AlbumRecord | null> => {
      const c = find(ref);
      return c ? recordFor(c, scansOn, deps) : null;
    },
    // the copy's pressing at Discogs, only when its match names the pressing (a track list or
    // the recordings' codes name only the album, and another pressing's details would be wrong)
    pressing: async (ref: AlbumReleaseRef): Promise<DiscogsPressing | null> => {
      const c = find(ref);
      const match = c ? matchOf(c.copy) : null;
      if (!match?.release || !pressingKnown({ how: match.how, chosen: match.chosen === true }))
        return null;
      const answer = keptRelease(match.release);
      return answer ? discogsPressingFor(answer) : null;
    },
    // who played on which track, from the matched release's kept answer, asking nothing
    credits: (ref: AlbumReleaseRef): AlbumCreditGrid | null => {
      const kept = keptFor(ref);
      return kept ? creditGrid(kept.answer, kept.medium) : null;
    },
    versions: async (ref: AlbumReleaseRef): Promise<AlbumVersions | null> => {
      const c = find(ref);
      return c ? versionsFor(c, deps, indexPools()) : null;
    },
    // an album the library doesn't have, by its release group
    ofGroup: (group: string, scansOn: boolean): Promise<AlbumOfGroup | null | undefined> =>
      albumOfGroupFor(group, deps, scansOn),
    // where it was made, from the same kept answer
    places: (ref: AlbumReleaseRef): AlbumPlaces | null => {
      const kept = keptFor(ref);
      return kept ? placesOf(kept.answer, kept.medium) : null;
    },
    pick: async (ref: AlbumReleaseRef, pick: AlbumReleasePick) => {
      const c = find(ref);
      return c
        ? pickFor(c, pick, deps)
        : { ok: false as const, why: "This album isn't in a library TastyTunes has indexed." };
    },
  };
};
