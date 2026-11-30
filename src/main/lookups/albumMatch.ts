import { albumCopyOf, copyOfNode, type AlbumCopy, type MediaNode } from "@shared/model";
import { nameKey } from "@shared/keys";
import { matchOf, setMatch, type AlbumMatch, type MatchHow } from "../data/albumMatches";
import { MB, mbFetch, mbIdIn, type Fetched } from "./mb";
import { albumSearchTitle, cachedAlbumInfo } from "./albumInfo";
import { fileTagsAt, type FileTags } from "./fileTags";
import { audioResUrl, onStreamerDrive } from "../media/upnpBrowser";
import { keepRelease, releaseAnswer } from "./releaseAnswers";
import {
  asksFor,
  candidatesOf,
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

/** The most releases asked for in full for one copy, whatever the asks: a release group of many
 *  pressings is narrowed by track count and title first, so this is rarely reached. */
const FULL_ASKS = 4;
/** The most requests one copy's match may make, its listings and searches counted with the
 *  releases asked in full. Past it the asks stop: what was not compared is not ruled out, so the
 *  copy keeps nothing (asked again in a later session), and is "none" for this one. */
const ASKS_MAX = 8;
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
export const matchDeps = (host: string | null): MatchDeps => ({
  ask: mbFetch,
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

/** Matches this session could not finish within ASKS_MAX, by copy key: "none" for the session,
 *  never kept, so a later session asks again. */
const unfinished = new Map<string, AlbumMatch>();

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
  let fullAsks = 0;
  let spent = 0;
  /** An ask or a release left uncompared because the budget ran out. */
  let cut = false;
  const tried = new Set<string>();
  /** Every request this match makes, counted against ASKS_MAX (a release already kept asks
   *  nothing, and costs nothing). */
  const ask = (url: string, urgent: boolean): Promise<Fetched> => {
    spent++;
    return deps.ask(url, urgent);
  };
  const room = (): boolean => {
    if (spent < ASKS_MAX) return true;
    cut = true;
    return false;
  };

  /** A release asked for in full and compared; the answer when it is this copy. */
  const tryRelease = async (id: string): Promise<MbReleaseAnswer | null> => {
    if (tried.has(id)) return null;
    if (fullAsks >= FULL_ASKS || !room()) {
      cut = true;
      return null;
    }
    tried.add(id);
    fullAsks++;
    const answer = await releaseAnswer(id, opts.urgent, ask);
    if (answer === undefined) unanswered = true;
    return answer && trackListAgrees(copyTracks, answer) ? answer : null;
  };
  /** The listed releases an ask names, best first. */
  const listed = async (url: string): Promise<string[]> => {
    if (!room()) return [];
    const got = await ask(url, opts.urgent);
    if (got.kind === "error") unanswered = true;
    return got.kind === "ok" ? candidatesOf(listedIn(got.body), tracks.length, album.title) : [];
  };
  const searchFor = (field: string, value: string): string =>
    `${MB}/ws/2/release?query=${encodeURIComponent(`${field}:${JSON.stringify(value)}`)}&fmt=json&limit=${SEARCH_HITS}`;

  /** The releases an ask leads to, or the one it names. */
  const releasesOf = async (next: ReleaseAsk): Promise<string[]> => {
    switch (next.kind) {
      case "release":
        return [next.id];
      case "isrc": {
        // the ISRC's recording, then the releases that hold it, each with its media's counts
        if (!room()) return [];
        const got = await ask(
          `${MB}/ws/2/isrc/${encodeURIComponent(next.isrc)}?fmt=json`,
          opts.urgent,
        );
        if (got.kind === "error") unanswered = true;
        const recording = got.kind === "ok" ? recordingsIn(got.body)[0] : undefined;
        if (!recording) return [];
        return listed(
          `${MB}/ws/2/release?recording=${encodeURIComponent(recording)}&inc=media&fmt=json&limit=100`,
        );
      }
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
    if (cut) break;
    for (const id of await releasesOf(next)) {
      const answer = await tryRelease(id);
      if (!answer) continue;
      keepRelease(answer);
      const match: AlbumMatch = { release: answer.id, how: HOW[next.kind], at: Date.now() };
      if (setMatch(copyKey, match)) for (const hear of hearers) hear(album, tracks);
      return match;
    }
  }
  if (unanswered) return null;
  const none: AlbumMatch = { release: null, how: "none", at: Date.now() };
  // the budget ran out before every ask was compared: none for now, and kept nowhere
  if (cut) {
    unfinished.set(copyKey, none);
    return none;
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
