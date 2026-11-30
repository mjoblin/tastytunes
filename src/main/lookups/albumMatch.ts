import { albumCopyOf, copyOfNode, type AlbumCopy, type MediaNode } from "@shared/model";
import { nameKey } from "@shared/keys";
import {
  MATCHER_VERSION,
  matchOf,
  setMatch,
  type AlbumMatch,
  type MatchHow,
} from "../data/albumMatches";
import { MB, mbFetch, mbIdIn, type Fetched } from "./mb";
import { albumSearchTitle, cachedAlbumInfo } from "./albumInfo";
import { fileTagsAt, type FileTags } from "./fileTags";
import { audioResUrl, onStreamerDrive } from "../media/upnpBrowser";
import { keepRelease, releaseAnswer } from "./releaseAnswers";
import {
  asksFor,
  candidatesOf,
  listedTracks,
  titleCore,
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
 * and the releases they name, asked in full) can never spend the album's own group's share (its
 * search, its listing and two of its releases), so the ask every copy gets is always made. A
 * share spent leaves what it didn't compare uncompared: the copy keeps nothing then ("none" for
 * this session, asked again in a later one). A release already kept costs nothing.
 */
const SHARES = {
  tags: { asks: 6, full: 3 },
  group: { asks: 4, full: 2 },
} as const;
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
  /** A track's file's tags; null when the file can't be read (the streamer's own drive, MP4). */
  readTags(track: MediaNode): Promise<FileTags | null>;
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
    if (!host || !track.serverUdn) return null;
    // the streamer's own drive hands out no address to read from: its copies go by their tracks
    if (await onStreamerDrive(host, track.serverUdn)) return null;
    const url = await audioResUrl(host, track.serverUdn, track.id).catch(() => null);
    return url ? fileTagsAt(url).catch(() => null) : null;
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

/** Matches this session could not finish within a share, by copy key: "none" for the session,
 *  never kept, so a later session asks again. */
const unfinished = new Map<string, AlbumMatch>();

/** Forgets a copy's unfinished match of this session (a person's pick, or matching again). */
export function forgetUnfinished(copyKey: string): void {
  unfinished.delete(copyKey);
}

/** The matches being made, by copy key: a second look at a copy while its match is being made
 *  (the Track tab and an export, two tracks of one album) waits for that one. */
const making = new Map<string, Promise<AlbumMatch | null>>();

/**
 * A copy's release: its kept match, else one made now and kept. null when a request went
 * unanswered (nothing kept; asked again later). `tracks` are the copy's own, in running order.
 */
export async function matchAlbum(
  album: MediaNode,
  tracks: readonly MediaNode[],
  opts: { urgent: boolean },
  deps: MatchDeps,
): Promise<AlbumMatch | null> {
  const copy = album.copy ?? albumCopyOf(album, tracks);
  const kept = matchOf(copy.key) ?? unfinished.get(copy.key);
  if (kept) return kept;
  if (tracks.length === 0) return null;
  const going = making.get(copy.key);
  if (going) return going;
  const made = makeMatch(album, tracks, copy.key, opts, deps).finally(() =>
    making.delete(copy.key),
  );
  making.set(copy.key, made);
  return made;
}

/** The kept match of an album the indexes hold (by its copy), asking nothing; null with none. */
export function keptMatchOf(
  album: Pick<MediaNode, "id" | "serverUdn"> & { copy?: AlbumCopy },
  pools: ReadonlyArray<{ udn: string; albums: ReadonlyArray<MediaNode> }>,
): AlbumMatch | null {
  const copy = copyOfNode(album, pools);
  return (copy && matchOf(copy.key)) ?? null;
}

async function makeMatch(
  album: MediaNode,
  tracks: readonly MediaNode[],
  copyKey: string,
  opts: { urgent: boolean },
  deps: MatchDeps,
): Promise<AlbumMatch | null> {
  const copyTracks: CopyTrack[] = tracks.map((t) => ({ title: t.title, secs: t.durationSecs }));
  const tags = await Promise.all(tagged(tracks).map((t) => deps.readTags(t)));
  let unanswered = false;
  type Share = keyof typeof SHARES;
  /** The share the ask in hand spends. */
  let share: Share = "tags";
  const spent = { tags: 0, group: 0 };
  const full = { tags: 0, group: 0 };
  /** A share that ran out before everything it named was compared. */
  const cut = { tags: false, group: false };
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

  /** A release asked for in full and compared; the answer when it is this copy. */
  const tryRelease = async (id: string): Promise<MbReleaseAnswer | null> => {
    if (tried.has(id)) return null;
    if (full[share] >= SHARES[share].full || !room()) {
      cut[share] = true;
      return null;
    }
    tried.add(id);
    full[share]++;
    const answer = await releaseAnswer(id, opts.urgent, ask);
    if (answer === undefined) unanswered = true;
    return answer && trackListAgrees(copyTracks, answer) ? answer : null;
  };
  /** The releases worth asking for in full from a listing, best first: a tag's listing tries those
   *  titled as the album first and at most one other (a compilation under another name is not
   *  this album); the group's are all the album's. */
  const candidates = (rows: readonly MbReleaseListed[]): string[] =>
    share === "tags"
      ? candidatesOf(rows, tracks.length, album.title, SHARES.tags.full, 1)
      : candidatesOf(rows, tracks.length, album.title, SHARES.group.full);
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

  /** The releases an ask leads to, or the one it names. */
  const releasesOf = async (next: ReleaseAsk): Promise<string[]> => {
    switch (next.kind) {
      case "release":
        return [next.id];
      case "isrc":
        return isrcReleases(next.isrc);
      case "barcode":
        return listed(searchFor("barcode", next.barcode));
      case "catalog":
        return listed(searchFor("catno", next.catalog));
      case "group": {
        if (!room()) return [];
        const group = await groupOf(album, opts.urgent, { ask });
        if (group === undefined) unanswered = true;
        if (!group) return [];
        return listed(
          `${MB}/ws/2/release?release-group=${encodeURIComponent(group)}&inc=media&fmt=json&limit=100`,
        );
      }
    }
  };

  const HOW: Record<ReleaseAsk["kind"], MatchHow> = {
    release: "tags",
    isrc: "isrc",
    barcode: "barcode",
    catalog: "catalog",
    group: "tracklist",
  };
  for (const next of asksFor(tags)) {
    share = next.kind === "group" ? "group" : "tags";
    // a spent share skips its own asks; the group's always gets its turn
    if (cut[share]) continue;
    for (const id of await releasesOf(next)) {
      const answer = await tryRelease(id);
      if (!answer) continue;
      keepRelease(answer);
      const match: AlbumMatch = {
        release: answer.id,
        how: HOW[next.kind],
        at: Date.now(),
        v: MATCHER_VERSION,
      };
      if (setMatch(copyKey, match)) for (const hear of hearers) hear(album, tracks);
      return match;
    }
  }
  if (unanswered) return null;
  const none: AlbumMatch = { release: null, how: "none", at: Date.now(), v: MATCHER_VERSION };
  // a share ran out before everything it named was compared: none for now, and kept nowhere
  if (cut.tags || cut.group) {
    const left: AlbumMatch = { ...none, unfinished: true };
    unfinished.set(copyKey, left);
    return left;
  }
  setMatch(copyKey, none);
  return none;
}

/** The album's release group: the album lookup's, when it has looked, else one search by its
 *  names. null with none found; undefined when the search went unanswered. */
export async function groupOf(
  album: MediaNode,
  urgent: boolean,
  deps: Pick<MatchDeps, "ask">,
): Promise<string | null | undefined> {
  if (!album.artist) return null;
  const looked = cachedAlbumInfo(album.artist, album.title);
  const id = mbIdIn(looked?.musicbrainzUrl, "release-group");
  if (id) return id;
  const query = `releasegroup:${JSON.stringify(albumSearchTitle(album.title))} AND artist:${JSON.stringify(album.artist)}`;
  const got = await deps.ask(
    `${MB}/ws/2/release-group?query=${encodeURIComponent(query)}&fmt=json&limit=5`,
    urgent,
  );
  if (got.kind === "error") return undefined;
  if (got.kind !== "ok") return null;
  const groups =
    (got.body as { "release-groups"?: Array<{ id: string; title?: string; score?: number }> })[
      "release-groups"
    ] ?? [];
  const want = nameKey(albumSearchTitle(album.title));
  return groups.find((g) => (g.score ?? 0) >= 90 && nameKey(g.title) === want)?.id ?? null;
}
