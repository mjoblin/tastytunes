import {
  COPY_SECS_SLACK,
  albumTracksOf,
  type MediaIndexPools,
  type MediaNode,
  type TrackInfoQuery,
} from "@shared/model";
import { nameKey } from "@shared/keys";
import { matchOf, type AlbumMatch } from "../data/albumMatches";
import { pools as indexPools } from "../media/mediaIndex";
import { matchAlbum, matchDeps } from "./albumMatch";
import { mbFetch, type Fetched } from "./mb";
import { keepRelease, keptRelease, releaseAnswer } from "./releaseAnswers";
import { releaseTrackAt, type MbReleaseAnswer, type MbReleaseTrack } from "./releaseMatch";

/**
 * THE PLAYING TRACK ON ITS COPY'S RELEASE (0.18.0, Liner Notes step 1): a track the library holds
 * is found on its album's copy (by its names and length, in the ready indexes), the copy's match
 * is read (made now, on the urgent lane, when it has none), and the track is read from the
 * matched release's kept answer at its place on the copy. Every track of a matched copy is then
 * answered from that one kept answer, asking MusicBrainz nothing. A track no index holds
 * (a stream, a station), a copy no release agreed with, and a track whose place on the release
 * doesn't agree with it all answer null, and the track is looked up by its names as before.
 */

/** A track found on a copy of its album. */
export interface TrackOnCopy {
  album: MediaNode;
  /** The copy's own tracks, in running order. */
  tracks: MediaNode[];
  /** The track's place among them. */
  at: number;
}

/** The copies of the query's album that hold the track: the album by its title, the track by
 *  its title, its artist (the track's, or the album's) and its length within the slack. */
export function copiesOfTrack(
  query: TrackInfoQuery,
  pools: readonly MediaIndexPools[],
): TrackOnCopy[] {
  if (!query.album) return [];
  const albumKey = nameKey(query.album);
  const artistKey = nameKey(query.artist);
  const titleKey = nameKey(query.title);
  const out: TrackOnCopy[] = [];
  for (const pool of pools)
    for (const album of pool.albums) {
      if (nameKey(album.title) !== albumKey) continue;
      const tracks = albumTracksOf(album, pool);
      const at = tracks.findIndex(
        (t) =>
          nameKey(t.title) === titleKey &&
          [t.artist, t.albumArtist, album.artist].some((a) => nameKey(a) === artistKey) &&
          (query.duration == null ||
            t.durationSecs == null ||
            Math.abs(t.durationSecs - query.duration) <= COPY_SECS_SLACK),
      );
      if (at >= 0) out.push({ album, tracks, at });
    }
  return out;
}

/** A track read from its copy's release. */
export interface MatchedTrack {
  release: MbReleaseAnswer;
  track: MbReleaseTrack;
}

/** What the release path leans on, so a test can stand in for the indexes and the network. */
export interface ReleaseTrackDeps {
  pools(): readonly MediaIndexPools[];
  match(album: MediaNode, tracks: readonly MediaNode[]): Promise<AlbumMatch | null>;
  ask(url: string, urgent: boolean): Promise<Fetched>;
}

/** The indexes, MusicBrainz, and a match made on the urgent lane, reading the files' tags through
 *  the streamer at `host`. */
const releaseDeps = (host: string | null): ReleaseTrackDeps => ({
  pools: indexPools,
  match: (album, tracks) => matchAlbum(album, tracks, { urgent: true }, matchDeps(host)),
  ask: mbFetch,
});

/**
 * The query's track on its copy's matched release, or null (see the note above). Of two copies
 * holding the track (a CD rip and a hi-res download), one already matched is read first.
 * `fresh` asks for the release again (the panel's refresh), keeping the new answer; when that
 * goes unanswered, the kept one stands. `host`: the connected streamer, through which a match
 * reads the files' tags (null: none read).
 */
/** The copy of the query's album that is playing it, as far as the indexes can tell: of two
 *  holding the track (a CD rip and a hi-res download), one already matched first. */
export function copyForTrack(
  query: TrackInfoQuery,
  pools: readonly MediaIndexPools[],
): TrackOnCopy | null {
  const copies = copiesOfTrack(query, pools);
  return (
    copies.find((c) => c.album.copy && matchOf(c.album.copy.key)?.release) ?? copies[0] ?? null
  );
}

export async function matchedTrackOf(
  query: TrackInfoQuery,
  fresh: boolean,
  host: string | null,
  deps: ReleaseTrackDeps = releaseDeps(host),
): Promise<MatchedTrack | null> {
  const on = copyForTrack(query, deps.pools());
  if (!on) return null;
  const match = await deps.match(on.album, on.tracks);
  if (!match?.release) return null;
  const kept = keptRelease(match.release);
  const release =
    (!fresh && kept) || (await releaseAnswer(match.release, true, deps.ask, true)) || kept;
  if (!release) return null;
  if (release !== kept) keepRelease(release);
  const copy = on.tracks.map((t) => ({ title: t.title, secs: t.durationSecs }));
  const track = releaseTrackAt(copy, on.at, release);
  return track ? { release, track } : null;
}
