// Everything the library knows about a thing a LIST holds only a ref to —
// a queue row, a favorite, a playlist item, a recent, a search hit — for the
// Info modal. Three tiers, cheapest first, the same order resolveContent
// walks for playback:
//   1. the index by identity (server + object id, when the ref carries them)
//   2. the index by CONTENT (title, then artist when both sides claim one,
//      album as the tie-break — resolveContent's matching rule)
//   3. a live BrowseMetadata, when server + id are known but not indexed
// Null when nothing is found; the caller shows what the list knew.
import {
  albumTracksOf,
  artistSummary,
  copiesOf,
  discTrackCount,
  nodeFacts,
  trackArtists,
  trackInAlbumOf,
  type MediaInfoQuery,
  LookupPurpose,
  type MediaInfoTarget,
  type MediaNode,
} from "@shared/model";
import { pools, revalidate } from "./mediaIndex";
import { browseMetadataNode, serverUdnForArt } from "./upnpBrowser";
import { nameKey } from "@shared/keys";
import { genresIn } from "../lookups/groupGenres";

/** How far a library track's length may stray from a disc track's and still be its twin: the
 *  same recording ripped differs by a second or so of pregap and rounding, another master or
 *  edit by more. */
const CONTENT_DURATION_SLACK_SECS = 2;

function contentMatch(q: MediaInfoQuery, n: MediaNode): boolean {
  if (nameKey(n.title) !== nameKey(q.title)) return false;
  if (
    q.artist &&
    n.artist &&
    !trackInAlbumOf(n, q.artist) &&
    nameKey(n.artist) !== nameKey(q.artist)
  )
    return false;
  // A DISC'S TWIN MUST LAST AS LONG (0.12.0, a user saw a CD track draw its library twin's
  // waveform and scenes): the query carries the disc's length, and a library track of the same
  // names that runs longer or shorter (another master, an edit) is not the one playing, nor one
  // whose length is unknown
  if (q.durationSecs != null)
    return (
      n.durationSecs != null &&
      Math.abs(n.durationSecs - q.durationSecs) <= CONTENT_DURATION_SLACK_SECS
    );
  return true;
}

/** A page for a name the index only knows as a CREDIT (a guest singer, a composer) — no entity node exists, so one is made. */
function creditedArtistNode(
  name: string,
  pool: {
    udn: string;
    serverName: string;
    albums: ReadonlyArray<MediaNode>;
    tracks: ReadonlyArray<MediaNode>;
  },
): MediaNode | null {
  const key = nameKey(name);
  const credited =
    pool.albums.some((a) => nameKey(a.artist) === key) ||
    pool.tracks.some(
      (t) =>
        trackArtists(t).some((x) => nameKey(x) === key) ||
        (t.composers ?? []).some((c) => nameKey(c) === key),
    );
  if (!credited) return null;
  return {
    id: "",
    parentId: null,
    title: name.trim(),
    upnpClass: "object.container.person.musicArtist",
    isContainer: true,
    artUrl: null,
    artist: null,
    album: null,
    year: null,
    trackNumber: null,
    durationSecs: null,
    serverUdn: pool.udn,
    serverName: pool.serverName,
  };
}

export async function lookupMediaInfo(
  host: string | null,
  q: MediaInfoQuery,
  purpose: LookupPurpose,
  confirmed = false,
): Promise<MediaInfoTarget | null> {
  const groups = pools();
  // an answer from a Browse-built index (the streamer's USB) is confirmed
  // against the device before it is handed out for an ACT: ids rotate there, and
  // a landing on a container that no longer answers is the user's "not found".
  // A SHOW is right by content from the index as it stands, and confirming can
  // rebuild, so a show never confirms (see LookupPurpose)
  const confirm = async (
    pool: (typeof groups)[number],
    target: MediaInfoTarget,
  ): Promise<MediaInfoTarget | null> => {
    if (purpose !== "act" || confirmed || !host || pool.profile?.strategy !== "browse")
      return target;
    if (!(await revalidate(host, pool.udn, target.node.id))) return target;
    return lookupMediaInfo(host, q, purpose, true);
  };
  const withAlbum = (pool: (typeof groups)[number], node: MediaNode): MediaInfoTarget => {
    const profile = pool.profile ? { serverProfile: pool.profile } : {};
    if (node.isContainer && /person|Artist/.test(node.upnpClass)) {
      const summary = artistSummary(node.title, pool, genresIn([pool]).album);
      return {
        node: node.artUrl ? node : { ...node, artUrl: summary.artUrl },
        artist: summary,
        serverName: pool.serverName,
        ...profile,
      };
    }
    // a track's "of 12" on its disc, for the Info modal's header (discTrackCount)
    const count = node.isContainer ? null : discTrackCount(node, pool);
    return {
      node,
      tracks: node.isContainer ? albumTracksOf(node, pool) : undefined,
      serverName: pool.serverName,
      ...profile,
      ...(count != null ? { discTrackCount: count } : {}),
    };
  };
  // 1. identity
  if (q.serverUdn && q.objectId) {
    const pool = groups.find((p) => p.udn === q.serverUdn);
    if (pool) {
      const hit =
        (q.kind === "track" ? pool.tracks : q.kind === "album" ? pool.albums : pool.artists).find(
          (n) => n.id === q.objectId,
        ) ?? [...pool.tracks, ...pool.albums, ...pool.artists].find((n) => n.id === q.objectId);
      if (hit) return confirm(pool, withAlbum(pool, hit));
    }
  }
  // 2. content, every ready index: the ref's own server first, else the server
  //    its art names (the one PLAYING it — the same album on the streamer's
  //    stick and on the media server used to land on whichever index came
  //    first, the stick's, while the media server played; 2026-09-16)
  const preferred = q.serverUdn ?? serverUdnForArt(q.artUrl);
  const ordered = [...groups].sort((a, b) =>
    a.udn === preferred ? -1 : b.udn === preferred ? 1 : 0,
  );
  for (const pool of ordered) {
    const candidates = (
      q.kind === "track" ? pool.tracks : q.kind === "album" ? pool.albums : pool.artists
    ).filter((n) => contentMatch(q, n));
    if (candidates.length === 0) continue;
    // prefer the same album (tracks) — a title recorded on several
    const onAlbum = q.album ? candidates.filter((n) => nameKey(n.album) === nameKey(q.album)) : [];
    const byArtist = candidates.filter(
      (n) => q.artist == null || nameKey(n.artist) === nameKey(q.artist),
    );
    const alike = onAlbum.length > 0 ? onAlbum : byArtist.length > 0 ? byArtist : candidates;
    // of those alike in every name (two movements called Allegro, a CD rip and a hi-res copy), the
    // one the asker's facts fit; the first when it has none, or none fits (0.20.0)
    const [best] = q.facts ? copiesOf(q.facts, alike, nodeFacts) : alike;
    return confirm(pool, withAlbum(pool, best));
  }
  // 2b. an artist the index knows only as a credit (guest, composer, or the
  //     album artist of a server without person entities) still gets a page
  if (q.kind === "artist") {
    for (const pool of ordered) {
      const node = creditedArtistNode(q.title, pool);
      if (node) return withAlbum(pool, node);
    }
  }
  // 3. live, when we know exactly what to ask for
  if (host && q.serverUdn && q.objectId) {
    const node = await browseMetadataNode(host, q.serverUdn, q.objectId);
    if (node) return { node, serverName: null };
  }
  return null;
}
