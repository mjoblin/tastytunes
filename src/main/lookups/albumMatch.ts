import { albumCopyOf, copyOfNode, type AlbumCopy, type MediaNode } from "@shared/model";
import { mbIdIn } from "@shared/mbid";
import {
  heldByLater,
  keptMatchFor,
  MATCHER_VERSION,
  matchOf,
  setMatch,
  type AlbumMatch,
  type MatchCopy,
  type MatchHow,
} from "../data/albumMatches";
import { MB, mbFetch, type Fetched } from "./mb";
import {
  albumSearchTitle,
  albumTitleKey,
  albumTitleQuery,
  cachedAlbumInfo,
  rgRank,
  type MbReleaseGroup,
} from "./albumInfo";
import { creditsLead, joinedLead, looseKey } from "./leadCredit";
import { fileTagsAt, type FileTags } from "./fileTags";
import { audioResUrl, onStreamerDrive } from "../media/upnpBrowser";
import { keepRelease, releaseAnswer } from "./releaseAnswers";
import {
  asksFor,
  candidatesOf,
  listedTracks,
  titleCore,
  mediumAgrees,
  namedCandidates,
  trackListAgrees,
  type CopyTrack,
  type MbReleaseAnswer,
  type MbReleaseListed,
  type ReleaseAsk,
} from "./releaseMatch";

/**
 * MATCHING A COPY TO ITS RELEASE (0.18.0, Liner Notes step 1): read the copy's tags, ask
 * MusicBrainz in the order releaseMatch's asksFor gives, and take the first release whose track
 * list is this copy's (trackListAgrees). The match and the release's answer are kept
 * (data/albumMatches, lookups/releaseAnswers), so a copy is matched once: a later look reads them
 * and asks nothing. A copy no release agreed with is kept as "none", and says so. A request that
 * didn't get an answer keeps nothing, so the copy is asked about again later. On the urgent lane
 * when someone is looking, the quiet lane for the background pass.
 */

/**
 * What one copy's match may ask, in two shares. The tags' share (a release id's release, an
 * ISRC's recording and its pages of releases, the barcode's and the catalog number's searches,
 * and the releases they name, asked in full) can never spend the album's own groups' share (their
 * search, up to three listings and three releases), so the ask every copy gets is always made, nor
 * can either spend the last one's: a search by the copy's own name and three releases. A
 * share spent leaves what it didn't compare uncompared: the copy keeps nothing then ("none" for
 * this session, asked again in a later one). A release already kept costs nothing.
 */
const SHARES = {
  tags: { asks: 6, full: 3 },
  group: { asks: 7, full: 3 },
  named: { asks: 4, full: 3 },
} as const;
/** The release groups a copy's track list is held against: an album, and the others of its name
 *  (its title track's single, a self-titled second album) when none of that one's releases fit. */
const GROUPS_MAX = 3;
/** Of one group's releases, how many are asked for in full, so another group gets its turn. */
const GROUP_FULL = 2;
/** The groups a search reads: a title track's singles and live versions can fill the first few
 *  (Hotel California's own album is past the fifth). */
const GROUP_HITS = 25;
/** Pages of an ISRC's releases read at most: a hundred a page, oldest first, so a much-released
 *  single's later pressings are on the later pages (241 releases for one, asked 2026-11-30). */
const ISRC_PAGES = 3;
/** The recordings of one ISRC followed (a code can name two recordings). */
const ISRC_RECORDINGS = 2;
/** A release search's hits read. */
const SEARCH_HITS = 25;

/** What a match leans on, so a test can stand in for the network and the files. */
export interface MatchDeps {
  ask(url: string, urgent: boolean): Promise<Fetched>;
  /** A track's file's tags: null when the file was read and holds none this reads (the
   *  streamer's own drive, MP4); undefined when it couldn't be read now (no streamer connected, a
   *  server slow to answer), so a match made without it is marked and made again later. */
  readTags(track: MediaNode): Promise<FileTags | null | undefined>;
}

/** MusicBrainz, and the files read through the streamer at `host` (its media browser gives a
 *  track's address); with no streamer connected, no tags are read. */
export const matchDeps = (
  host: string | null,
  /** The library's own pass: what it doesn't need at once goes in the gate's background lane. */
  { background = false }: { background?: boolean } = {},
): MatchDeps => ({
  ask: background ? (url, urgent) => mbFetch(url, urgent || "background") : mbFetch,
  readTags: async (track) => {
    if (!track.serverUdn) return null;
    if (!host) return undefined;
    // the streamer's own drive hands out no address to read from: its copies go by their tracks
    if (await onStreamerDrive(host, track.serverUdn)) return null;
    const url = await audioResUrl(host, track.serverUdn, track.id).catch(() => null);
    return url ? fileTagsAt(url).catch(() => undefined) : undefined;
  },
});

/** The tracks whose tags are read: the first, and one from the middle (an ISRC of a second
 *  recording narrows a compilation's many releases). */
const tagged = (tracks: readonly MediaNode[]): MediaNode[] =>
  tracks.length > 2 ? [tracks[0], tracks[Math.floor(tracks.length / 2)]] : [...tracks];

/** The releases a search or a listing named. */
function listedIn(body: unknown): MbReleaseListed[] {
  return (body as { releases?: MbReleaseListed[] } | null)?.releases ?? [];
}

/** The recordings an ISRC names: MusicBrainz's answer to an ISRC lists its recordings and no
 *  releases (asked live 2026-11-30), so the releases are a second ask, by the recording. */
function recordingsIn(body: unknown): string[] {
  const recs = (body as { recordings?: Array<{ id?: string }> } | null)?.recordings ?? [];
  return recs.flatMap((r) => (r.id ? [r.id] : []));
}

/** Who hears that a copy was matched to a release (lookups/trackInfo: the album's tracks' saved
 *  answers, read by their names before the match, are let go, so they are read from the release
 *  next). Every match made here is told, whoever asked for it. */
const hearers: Array<(album: MediaNode, tracks: readonly MediaNode[]) => void> = [];
export function onMatchKept(hear: (album: MediaNode, tracks: readonly MediaNode[]) => void): void {
  hearers.push(hear);
}

/** Tells the hearers of a match kept elsewhere (a person's pick in the release chooser). */
export function matchKept(album: MediaNode, tracks: readonly MediaNode[]): void {
  for (const hear of hearers) hear(album, tracks);
}

/** A copy as this session's maps know it: its key and its length (two copies may share a key). */
const sessionKey = (copy: MatchCopy): string => `${copy.key}|${copy.secs ?? ""}`;

/** Matches this session could not finish within a share, by copy: "none" for the session, never
 *  kept, so a later session asks again. */
const unfinished = new Map<string, AlbumMatch>();

/** Forgets a copy's unfinished match of this session (a person's pick, or matching again). */
export function forgetUnfinished(copy: MatchCopy): void {
  unfinished.delete(sessionKey(copy));
}

/** The matches being made, by copy: a second look at a copy while its match is being made (the
 *  Track tab and an export, two tracks of one album) waits for that one. */
const making = new Map<string, Promise<AlbumMatch | null>>();

/**
 * A copy's release: its kept match, else one made now and kept. null when a request went
 * unanswered (nothing kept; asked again later). `tracks` are the copy's own, in running order.
 */
export async function matchAlbum(
  album: MediaNode,
  tracks: readonly MediaNode[],
  opts: {
    urgent: boolean;
    /** Match again a copy whose match was made without its tags (the library's pass, which reads
     *  them); a look shows that match as it is. */
    retag?: boolean;
  },
  deps: MatchDeps,
): Promise<AlbumMatch | null> {
  const copy = album.copy ?? albumCopyOf(album, tracks);
  // a later version keeps this copy's match: settled, asked nothing
  if (heldByLater(copy)) return null;
  const kept = matchOf(copy) ?? unfinished.get(sessionKey(copy));
  if (kept && !(opts.retag && kept.untagged && !kept.chosen)) return kept;
  // a "none" past its 30 days (or an earlier matcher's) is asked about again by the library's
  // quiet pass (choice B), not by a look on the urgent lane: a look shows it as it stands
  const aged = opts.urgent ? keptMatchFor(copy) : undefined;
  if (aged && aged.release === null && !aged.chosen) return aged;
  if (tracks.length === 0) return null;
  const at = sessionKey(copy);
  const going = making.get(at);
  if (going) return going;
  const made = makeMatch(album, tracks, copy, opts, deps).finally(() => making.delete(at));
  making.set(at, made);
  return made;
}

/** The kept match of an album the indexes hold (by its copy), asking nothing; null with none. */
export function keptMatchOf(
  album: Pick<MediaNode, "id" | "serverUdn"> & { copy?: AlbumCopy },
  pools: ReadonlyArray<{ udn: string; albums: ReadonlyArray<MediaNode> }>,
): AlbumMatch | null {
  const copy = copyOfNode(album, pools);
  return (copy && matchOf(copy)) ?? null;
}

async function makeMatch(
  album: MediaNode,
  tracks: readonly MediaNode[],
  copy: MatchCopy,
  opts: { urgent: boolean },
  deps: MatchDeps,
): Promise<AlbumMatch | null> {
  const copyTracks: CopyTrack[] = tracks.map((t) => ({ title: t.title, secs: t.durationSecs }));
  const tags = await Promise.all(tagged(tracks).map((t) => deps.readTags(t)));
  let unanswered = false;
  type Share = keyof typeof SHARES;
  /** The share the ask in hand spends. */
  let share: Share = "tags";
  const spent = { tags: 0, group: 0, named: 0 };
  const full = { tags: 0, group: 0, named: 0 };
  /** A share that ran out before everything it named was compared. */
  const cut = { tags: false, group: false, named: false };
  const tried = new Set<string>();
  /** Every request this match makes, counted against the share in hand. */
  const ask = (url: string, urgent: boolean): Promise<Fetched> => {
    spent[share]++;
    return deps.ask(url, urgent);
  };
  const room = (): boolean => {
    if (spent[share] < SHARES[share].asks) return true;
    cut[share] = true;
    return false;
  };

  /** A release asked for in full and compared; the answer when it is this copy (its whole audio,
   *  or one of its media). */
  const tryRelease = async (
    id: string,
  ): Promise<{ answer: MbReleaseAnswer; medium: number | null } | null> => {
    if (tried.has(id)) return null;
    if (full[share] >= SHARES[share].full || !room()) {
      cut[share] = true;
      return null;
    }
    tried.add(id);
    full[share]++;
    const answer = await releaseAnswer(id, opts.urgent, ask);
    if (answer === undefined) unanswered = true;
    if (!answer) return null;
    if (trackListAgrees(copyTracks, answer)) return { answer, medium: null };
    // one disc of a set, kept as its own album: one medium of the release, when the tags or the
    // copy's own name led to it (a group's listing leaves its sets out)
    const medium = share === "group" ? null : mediumAgrees(copyTracks, answer);
    return medium != null ? { answer, medium } : null;
  };
  /** The releases worth asking for in full from a listing, best first: a tag's listing tries those
   *  titled as the album first and at most one other (a compilation under another name is not
   *  this album); the group's are all the album's. */
  const catalog = tags.find((t) => t?.catalogNumber)?.catalogNumber ?? null;
  const candidates = (rows: readonly MbReleaseListed[]): string[] =>
    share === "tags"
      ? candidatesOf(rows, tracks.length, album.title, SHARES.tags.full, 1, catalog)
      : candidatesOf(
          rows,
          tracks.length,
          album.title,
          Math.min(GROUP_FULL, SHARES.group.full - full.group),
          Infinity,
          catalog,
        );
  /** The listed releases an ask names, best first. */
  const listed = async (url: string): Promise<string[]> => {
    if (!room()) return [];
    const got = await ask(url, opts.urgent);
    if (got.kind === "error") unanswered = true;
    return got.kind === "ok" ? candidates(listedIn(got.body)) : [];
  };
  /** An ISRC's releases: each recording it names (up to ISRC_RECORDINGS), its pages read while
   *  MusicBrainz says there are more and none yet has the copy's count and title. */
  const isrcReleases = async (isrc: string): Promise<string[]> => {
    if (!room()) return [];
    const got = await ask(`${MB}/ws/2/isrc/${encodeURIComponent(isrc)}?fmt=json`, opts.urgent);
    if (got.kind === "error") unanswered = true;
    const recordings = got.kind === "ok" ? recordingsIn(got.body).slice(0, ISRC_RECORDINGS) : [];
    const rows: MbReleaseListed[] = [];
    const want = titleCore(album.title);
    for (const recording of recordings)
      for (let page = 0; page < ISRC_PAGES; page++) {
        if (!room()) break;
        const listing = await ask(
          `${MB}/ws/2/release?recording=${encodeURIComponent(recording)}&inc=media&fmt=json&limit=100&offset=${page * 100}`,
          opts.urgent,
        );
        if (listing.kind === "error") unanswered = true;
        if (listing.kind !== "ok") break;
        const found = listedIn(listing.body);
        rows.push(...found);
        const count = (listing.body as { "release-count"?: number })["release-count"] ?? 0;
        const fits = found.some(
          (r) => listedTracks(r) === tracks.length && titleCore(r.title) === want,
        );
        if (fits || (page + 1) * 100 >= count) break;
      }
    return candidates(rows);
  };
  const searchFor = (field: string, value: string): string =>
    `${MB}/ws/2/release?query=${encodeURIComponent(`${field}:${JSON.stringify(value)}`)}&fmt=json&limit=${SEARCH_HITS}`;

  /** The album's groups' releases, a group at a time and the next only when none of this one's was
   *  the copy: the group its notes were read from, then its search's, best first. */
  async function* groupReleases(): AsyncGenerator<string[]> {
    const listing = (group: string): Promise<string[]> =>
      listed(
        `${MB}/ws/2/release?release-group=${encodeURIComponent(group)}&inc=media&fmt=json&limit=100`,
      );
    const noted = notedGroupOf(album);
    if (noted) yield await listing(noted);
    if (!album.artist || !room()) return;
    const searched = await searchedGroups(album, opts.urgent, { ask });
    if (searched === undefined) unanswered = true;
    const rest = (searched ?? []).filter((id) => id !== noted);
    for (const id of rest.slice(0, GROUPS_MAX - (noted ? 1 : 0))) {
      // the releases asked in full are spent: the rest are left, as a long group's later ones are
      if (full.group >= SHARES.group.full) return;
      yield await listing(id);
    }
  }

  /** The releases named as the copy is, by one search: asked when none of its groups' fit, or none
   *  goes by its name. Those already compared are left out. */
  const namedReleases = async (): Promise<string[]> => {
    const query = namedQuery(album, tracks.length);
    if (!query || !room()) return [];
    const got = await ask(
      `${MB}/ws/2/release?query=${encodeURIComponent(query)}&fmt=json&limit=${SEARCH_HITS}`,
      opts.urgent,
    );
    if (got.kind === "error") unanswered = true;
    if (got.kind !== "ok") return [];
    const rows = listedIn(got.body).filter((r) => !tried.has(r.id));
    return namedCandidates(rows, tracks.length, album.title, SHARES.named.full);
  };

  /** The releases an ask leads to, or the one it names. */
  const releasesOf = async (next: Exclude<ReleaseAsk, { kind: "group" }>): Promise<string[]> => {
    switch (next.kind) {
      case "release":
        return [next.id];
      case "isrc":
        return isrcReleases(next.isrc);
      case "barcode":
        return listed(searchFor("barcode", next.barcode));
      case "catalog":
        return listed(searchFor("catno", next.catalog));
      case "named":
        return namedReleases();
    }
  };
  async function* inTurn(next: ReleaseAsk): AsyncGenerator<string[]> {
    if (next.kind === "group") yield* groupReleases();
    else yield await releasesOf(next);
  }

  const HOW: Record<ReleaseAsk["kind"], MatchHow> = {
    release: "tags",
    isrc: "isrc",
    barcode: "barcode",
    catalog: "catalog",
    group: "tracklist",
    named: "tracklist",
  };
  // a file that couldn't be read now (not one read and holding no tags): what its tags would
  // have named was never asked, so a match is marked, and a none is not kept
  const unread = tags.some((t) => t === undefined);
  for (const next of asksFor(tags)) {
    share = next.kind === "group" || next.kind === "named" ? next.kind : "tags";
    // a spent share skips its own asks; the group's and the name's always get their turn
    if (cut[share]) continue;
    for await (const ids of inTurn(next))
      for (const id of ids) {
        const found = await tryRelease(id);
        if (!found) continue;
        keepRelease(found.answer);
        const match: AlbumMatch = {
          release: found.answer.id,
          how: HOW[next.kind],
          at: Date.now(),
          v: MATCHER_VERSION,
          ...(found.medium != null ? { medium: found.medium } : {}),
          // a release the tags named outright is as strong as any could be
          ...(unread && next.kind !== "release" ? { untagged: true as const } : {}),
        };
        if (setMatch(copy, match)) matchKept(album, tracks);
        return match;
      }
  }
  if (unanswered || unread) return null;
  const none: AlbumMatch = { release: null, how: "none", at: Date.now(), v: MATCHER_VERSION };
  // the group's share ran out before everything it named was compared: none for now, kept nowhere.
  // One cut only in the tags' share keeps its none, dated (the group was compared in full, and the
  // same tags would spend the same asks at every launch); it stands its 30 days, then is asked again
  if (cut.group) {
    const left: AlbumMatch = { ...none, unfinished: true };
    unfinished.set(sessionKey(copy), left);
    return left;
  }
  setMatch(copy, none);
  return none;
}

/** What a subtitle follows in an album's title ("Spellbound: The Very Best of Split Enz", "Prince
 *  of Cool, Chet Plays"). */
const SUBTITLE = /\s*[:,]\s+|\s+[-\u2013]\s+/;

/**
 * A release search's words for a copy: its title whole, without its edition's words, or without its
 * subtitle (a release's name often has one more or one fewer than the copy's), by its artist as
 * credited or the first one named, with the copy's number of tracks in all or on one disc. null
 * with no artist or no title to ask by.
 */
export function namedQuery(
  album: Pick<MediaNode, "title" | "artist">,
  tracks: number,
): string | null {
  const title = albumSearchTitle(album.title);
  if (!album.artist || !looseKey(title)) return null;
  const head = title.split(SUBTITLE)[0];
  const titles = [
    albumTitleQuery("release", title),
    ...(looseKey(head) && head !== title ? [albumTitleQuery("release", head)] : []),
  ];
  const lead = joinedLead(album.artist);
  const artists = [album.artist, ...(lead ? [lead] : [])].map((a) => `artist:${JSON.stringify(a)}`);
  return `(${titles.join(" OR ")}) AND (${artists.join(" OR ")}) AND (tracks:${tracks} OR tracksmedium:${tracks})`;
}

/** The release group an album's kept notes were read from, asking nothing; null with none. */
export const notedGroupOf = (album: MediaNode): string | null =>
  album.artist
    ? mbIdIn(cachedAlbumInfo(album.artist, album.title)?.musicbrainzUrl, "release-group")
    : null;

/**
 * The release groups titled as the album, best first: the copy's own spelling of the title before
 * its bare one ("Alive (Live)" before "Alive"), the artist's own before another's of a like name,
 * then the album notes' own order (an album before an EP or a single of its name, a plain one
 * before a live or a collected one), the copy's year among albums of one name, and the earliest.
 * The first of the search's was taken before, a title track's single as often as its album.
 */
export function rankGroups(
  album: Pick<MediaNode, "title" | "artist" | "year">,
  rows: readonly MbReleaseGroup[],
): string[] {
  const want = albumTitleKey(album.title);
  const whole = looseKey(albumSearchTitle(album.title));
  const lead = looseKey(album.artist ?? "");
  const year = album.year?.slice(0, 4) || null;
  const rank = (g: MbReleaseGroup): Array<number | string> => {
    const [type, plain, date] = rgRank(g);
    return [
      looseKey(g.title) === whole ? 0 : 1,
      !g["artist-credit"] || creditsLead(g["artist-credit"], lead) ? 0 : 1,
      type,
      plain,
      year != null && date.startsWith(year) ? 0 : 1,
      date,
    ];
  };
  return rows
    .filter((g) => albumTitleKey(g.title) === want)
    .map((g) => ({ id: g.id, by: rank(g) }))
    .sort((a, b) => {
      const at = a.by.findIndex((v, i) => v !== b.by[i]);
      return at < 0 ? 0 : a.by[at] < b.by[at] ? -1 : 1;
    })
    .map((g) => g.id);
}

/** The album's release groups by one search of its names; undefined when it went unanswered. */
async function searchedGroups(
  album: MediaNode,
  urgent: boolean,
  deps: Pick<MatchDeps, "ask">,
): Promise<string[] | undefined> {
  const query = `${albumTitleQuery("releasegroup", album.title)} AND artist:${JSON.stringify(album.artist)}`;
  const got = await deps.ask(
    `${MB}/ws/2/release-group?query=${encodeURIComponent(query)}&fmt=json&limit=${GROUP_HITS}`,
    urgent,
  );
  if (got.kind === "error") return undefined;
  if (got.kind !== "ok") return [];
  return rankGroups(
    album,
    (got.body as { "release-groups"?: MbReleaseGroup[] })["release-groups"] ?? [],
  );
}

/** The album's release group: the one its notes were read from, else the best of one search by its
 *  names. null with none found; undefined when the search went unanswered. */
export async function groupOf(
  album: MediaNode,
  urgent: boolean,
  deps: Pick<MatchDeps, "ask">,
): Promise<string | null | undefined> {
  if (!album.artist) return null;
  const noted = notedGroupOf(album);
  if (noted) return noted;
  const searched = await searchedGroups(album, urgent, deps);
  return searched === undefined ? undefined : (searched[0] ?? null);
}
