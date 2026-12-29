import { isRecord } from "@shared/guards";
import { isMbid } from "@shared/mbid";
import {
  streamingLinkOf,
  streamingPlaces,
  type StreamingLink,
  type StreamingPlace,
  type StreamingSubject,
} from "@shared/streaming";
import { knownAlbumGroup } from "./albumInfo";
import { knownArtistId } from "./artistInfo";
import { DiskCache } from "./diskCache";
import { MB, mbFetch, type Fetched } from "./mb";

/**
 * AN ALBUM'S OR AN ARTIST'S PAGES ON THE STREAMING SERVICES (0.20.0, shared/streaming): what
 * MusicBrainz links, asked once when someone opens the menu and kept 30 days. An artist's links
 * are its own; an album's are its releases', so its official ones are read together (one request,
 * a hundred releases). Read into numbers here, so the store holds no address. No service is asked
 * anything, and a track is never asked about: MusicBrainz links next to none of them.
 */
const STAND_MS = 30 * 24 * 60 * 60 * 1000;

const cache = new DiskCache<{ rows: StreamingLink[]; at: number }>("streamingLinks", 2000);
/** One ask at a time per album or artist. */
const asking = new Map<string, Promise<StreamingLink[]>>();

type Ask = (url: string, urgent: boolean) => Promise<Fetched>;

/** One entity's relations, read: the links to the four services that still stand. */
function linksIn(entity: unknown, kind: "album" | "artist", title: string | null): StreamingLink[] {
  if (!isRecord(entity) || !Array.isArray(entity.relations)) return [];
  return (entity.relations as unknown[]).flatMap((r) => {
    if (!isRecord(r) || r.ended === true || !isRecord(r.url)) return [];
    const link = streamingLinkOf(String(r.url.resource ?? ""), kind);
    return link ? [{ ...link, title }] : [];
  });
}

/** An answer's links: an artist's own, or each of an album's releases', in the order listed. */
export function streamingLinksIn(body: unknown, kind: "album" | "artist"): StreamingLink[] {
  if (kind === "artist") return linksIn(body, kind, null);
  const releases =
    isRecord(body) && Array.isArray(body.releases) ? (body.releases as unknown[]) : [];
  return releases.flatMap((r) =>
    linksIn(r, kind, isRecord(r) && typeof r.title === "string" ? r.title : null),
  );
}

const askUrl = (kind: "album" | "artist", id: string): string =>
  kind === "artist"
    ? // the notes' own address, so an artist whose page just loaded is not asked about twice (mb)
      `${MB}/ws/2/artist/${id}?inc=url-rels+artist-rels&fmt=json`
    : `${MB}/ws/2/release?release-group=${id}&status=official&inc=url-rels&limit=100&fmt=json`;

/** The links kept or asked for; none when MusicBrainz didn't answer, which is never kept. */
function linksFor(kind: "album" | "artist", id: string, ask: Ask): Promise<StreamingLink[]> {
  const key = `${kind}:${id}`;
  const kept = cache.get(key);
  if (kept && Date.now() - kept.at < STAND_MS) return Promise.resolve(kept.rows);
  const pending = asking.get(key);
  if (pending) return pending;
  const p = ask(askUrl(kind, id), true)
    .then((got) => {
      // unanswered: an older answer still stands in for it
      if (got.kind === "error") return kept?.rows ?? [];
      const rows = got.kind === "ok" ? streamingLinksIn(got.body, kind) : [];
      cache.set(key, { rows, at: Date.now() });
      return rows;
    })
    .finally(() => asking.delete(key));
  asking.set(key, p);
  return p;
}

/** Its MusicBrainz id: the asker's, else the one its notes were kept under, asking nothing. */
function idOf(s: StreamingSubject): string | null {
  if (s.kind === "track") return null;
  const id =
    s.id ?? (s.kind === "artist" ? knownArtistId(s.artist) : knownAlbumGroup(s.artist, s.title));
  return isMbid(id) ? id : null;
}

/** Where each service has it; `asks` off (Liner notes switched off) leaves the four searches. */
export async function streamingPlacesFor(
  subject: StreamingSubject,
  region: string | null,
  asks: boolean,
  ask: Ask = mbFetch,
): Promise<StreamingPlace[]> {
  const id = asks ? idOf(subject) : null;
  const links = id && subject.kind !== "track" ? await linksFor(subject.kind, id, ask) : [];
  return streamingPlaces(subject, links, region);
}
