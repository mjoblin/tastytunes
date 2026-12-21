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
  type ReleaseScan,
} from "@shared/model";
import { yearOf } from "@shared/songNotes";
import { clearMatch, heldByLater, matchOf, setMatch } from "../data/albumMatches";
import { pools as indexPools } from "../media/mediaIndex";
import { albumTitleKey, albumTitleQuery } from "./albumInfo";
import { forgetUnfinished, groupOf, matchAlbum, matchDeps, matchKept } from "./albumMatch";
// loaded with the chooser: its forgetting of an album's Track answers hears every kept match,
// a pick's too (trackInfo's onMatchKept)
import "./trackInfo";
import { MB, mbFetch, type Fetched } from "./mb";
import {
  keepRelease,
  keptRelease,
  matchedGroupOf,
  releaseAnswer,
  releaseReadNow,
} from "./releaseAnswers";
import { audioMedia, listedTracks, releaseTracks, type MbReleaseAnswer } from "./releaseMatch";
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
 * read it and ask nothing, and only another choice, or matching again, replaces it. The album's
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
  const label = r["label-info"]?.find((l) => l.label?.name)?.label?.name ?? null;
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

const MBID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;

/** A release's id from a MusicBrainz release link, or the id itself; null for anything else. */
export function releaseIdIn(text: string): string | null {
  const t = text.trim();
  const link = /musicbrainz\.org\/release\/([0-9a-f-]{36})/i.exec(t)?.[1];
  const id = link ?? (/^[0-9a-f-]{36}$/i.test(t) ? t : null);
  return id && MBID.test(id) ? id.toLowerCase() : null;
}

/** An album copy: the album and its own tracks, in running order, and the copy it is (its key
 *  and length, which its match is kept by). */
export interface CopyOnRef {
  album: MediaNode;
  tracks: MediaNode[];
  key: string;
  copy: AlbumCopy;
}

/** The copy a ref names: a library album by its server and id, or the playing track's album
 *  (lookups/releaseTrack's copy for the track); null when no ready index holds it. */
export function copyOfRef(
  ref: AlbumReleaseRef,
  pools: readonly MediaIndexPools[],
): CopyOnRef | null {
  if ("playing" in ref) {
    const on = copyForTrack(ref.playing, pools);
    return on ? onRef(on.album, on.tracks) : null;
  }
  const pool = pools.find((p) => p.udn === ref.album.serverUdn);
  const album = pool?.albums.find((a) => a.id === ref.album.id);
  if (!pool || !album) return null;
  const tracks = albumTracksOf(album, pool);
  return tracks.length ? onRef(album, tracks) : null;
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
  return {
    title: c.album.title,
    artist: c.album.artist ?? null,
    tracks: c.tracks.length,
    match: match ? { release: match.release, how: match.how, chosen: match.chosen === true } : null,
    release: kept ? choiceOf(kept, c.tracks.length) : null,
    firstYear: yearOf(kept?.["release-group"]?.["first-release-date"]),
    ...(heldByLater(c.copy) ? { later: true } : {}),
  };
}

/** What the chooser leans on, so a test can stand in for the network. */
export interface ChoiceDeps {
  ask(url: string, urgent: boolean): Promise<Fetched>;
  host(): string | null;
}

const defaults = (host: () => string | null): ChoiceDeps => ({ ask: mbFetch, host });

/**
 * The releases the copy could be, in the chooser's order: the matched release's group's (else
 * the album's group's, by its notes or one search), and a search by the album's names. null when
 * MusicBrainz answered none of the asks.
 */
export async function choicesFor(c: CopyOnRef, deps: ChoiceDeps): Promise<ReleaseChoice[] | null> {
  // a later version's match is settled: nothing to choose from here
  if (heldByLater(c.copy)) return [];
  const match = matchOf(c.copy);
  const kept = match?.release ? keptRelease(match.release) : null;
  const group = kept?.["release-group"]?.id ?? (await groupOf(c.album, true, deps));
  const want = albumTitleKey(c.album.title);
  const asks: Array<{ url: string; keep(r: MbReleaseRow): boolean }> = [];
  // the group's pressings, every one (a regional edition may carry another title)
  if (group)
    asks.push({
      url: `${MB}/ws/2/release?release-group=${encodeURIComponent(group)}&inc=media+labels&fmt=json&limit=100`,
      keep: () => true,
    });
  // a search by the album's names, for a match made to another album of that name: it names
  // other albums too, so only this album's title, any edition of it
  if (c.album.artist) {
    const query = `${albumTitleQuery("release", c.album.title)} AND artist:${JSON.stringify(c.album.artist)}`;
    asks.push({
      url: `${MB}/ws/2/release?query=${encodeURIComponent(query)}&fmt=json&limit=50`,
      keep: (r) => albumTitleKey(r.title) === want,
    });
  }
  let answered = false;
  const rows: MbReleaseRow[] = kept ? [kept] : [];
  for (const ask of asks) {
    const got = await deps.ask(ask.url, true);
    if (got.kind === "error") continue;
    answered = true;
    if (got.kind === "ok")
      rows.push(...((got.body as { releases?: MbReleaseRow[] }).releases ?? []).filter(ask.keep));
  }
  if (!answered && asks.length > 0) return null;
  return orderChoices(rows.map((r) => choiceOf(r, c.tracks.length)));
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
    setMatch(c.copy, { release: answer.id, how: "chosen", at: Date.now(), chosen: true });
  } else if ("none" in pick) {
    setMatch(c.copy, { release: null, how: "none", at: Date.now(), chosen: true });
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

/** A release group's releases as rows, kept a while (every version of an album, 0.18.0). */
const versionsCache = new DiskCache<{ rows: ReleaseChoice[]; at: number }>("albumVersions", 2000);
/** How long a group's releases stand before they are asked again: pressings are added slowly. */
const VERSIONS_STAND_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * EVERY VERSION OF THE ALBUM (0.18.0, the Album tab, from the architecture calls): the release
 * group of the copy's matched release, its releases as the chooser words them (asked with the
 * chooser's own request, so a look and the chooser share one answer, and kept 30 days), each with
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
 *  marks the ones that fit; 0 for an album the library lacks), kept 30 days: the first page the
 *  chooser's own request, so a look and the chooser share it, then as many as MusicBrainz says
 *  there are, up to VERSIONS_PAGES. The rows kept when MusicBrainz doesn't answer; else null. */
async function groupRows(
  group: string,
  copyTracks: number,
  deps: ChoiceDeps,
): Promise<ReleaseChoice[] | null> {
  const kept = versionsCache.get(group);
  if (kept && Date.now() - kept.at <= VERSIONS_STAND_MS) return kept.rows;
  const listed: MbReleaseRow[] = [];
  // a page unanswered partway: the rows so far are shown and never kept as the whole list
  let whole = true;
  for (let page = 0; page < VERSIONS_PAGES; page++) {
    const got = await deps.ask(
      `${MB}/ws/2/release?release-group=${encodeURIComponent(group)}&inc=media+labels&fmt=json&limit=100${page ? `&offset=${page * 100}` : ""}`,
      true,
    );
    if (got.kind !== "ok") {
      if (page === 0) return kept?.rows ?? null;
      whole = false;
      break;
    }
    const body = got.body as { releases?: MbReleaseRow[]; "release-count"?: number };
    listed.push(...(body.releases ?? []));
    if ((page + 1) * 100 >= (body["release-count"] ?? 0)) break;
  }
  const rows = listed.map((r) => choiceOf(r, copyTracks));
  if (!whole) return kept && kept.rows.length > rows.length ? kept.rows : rows;
  versionsCache.set(group, { rows, at: Date.now() });
  return rows;
}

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
/** What a missing album's page is read for: 1, its tracks, credits and places. Raise it when the
 *  page reads more of its release, and the pages kept before are read again as they are looked at. */
const GROUP_PAGE_READ = 1;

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
 * releases for the group, or didn't answer.
 */
export async function albumOfGroupFor(
  group: string,
  deps: ChoiceDeps,
  scansOn = false,
): Promise<AlbumOfGroup | null> {
  const rows = await groupRows(group, 0, deps);
  if (!rows?.length) return null;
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
 *  title and the length. */
function tracksOfAnswer(answer: MbReleaseAnswer): AlbumOfGroup["tracks"] {
  return audioMedia(answer).flatMap((m) =>
    [...(m.tracks ?? [])]
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((t) => {
        const ms = t.length ?? t.recording?.length ?? null;
        return {
          disc: m.position ?? 1,
          number: t.number ?? String(t.position ?? ""),
          title: t.title ?? t.recording?.title ?? "",
          seconds: ms != null ? Math.round(ms / 1000) : null,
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
  return {
    state: (ref: AlbumReleaseRef): AlbumReleaseState | null => {
      const c = find(ref);
      return c ? stateOf(c) : null;
    },
    choices: async (ref: AlbumReleaseRef): Promise<ReleaseChoice[] | null> => {
      const c = find(ref);
      return c ? choicesFor(c, deps) : null;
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
      const c = find(ref);
      const release = c ? matchOf(c.copy)?.release : null;
      const answer = release ? keptRelease(release) : null;
      return c && answer ? creditGrid(answer) : null;
    },
    versions: async (ref: AlbumReleaseRef): Promise<AlbumVersions | null> => {
      const c = find(ref);
      return c ? versionsFor(c, deps, indexPools()) : null;
    },
    // an album the library doesn't have, by its release group
    ofGroup: (group: string, scansOn: boolean): Promise<AlbumOfGroup | null> =>
      albumOfGroupFor(group, deps, scansOn),
    // where it was made, from the same kept answer
    places: (ref: AlbumReleaseRef): AlbumPlaces | null => {
      const c = find(ref);
      const release = c ? matchOf(c.copy)?.release : null;
      const answer = release ? keptRelease(release) : null;
      return answer ? placesOf(answer) : null;
    },
    pick: async (ref: AlbumReleaseRef, pick: AlbumReleasePick) => {
      const c = find(ref);
      return c
        ? pickFor(c, pick, deps)
        : { ok: false as const, why: "This album isn't in a library TastyTunes has indexed." };
    },
  };
};
