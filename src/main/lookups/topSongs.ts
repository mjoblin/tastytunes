import { isRecord } from "@shared/guards";
import { plainKey } from "@shared/keys";
import { mbidOf } from "@shared/mbid";
import { trackArtists, type MediaIndexPools, type MediaNode, type TopSong } from "@shared/model";
import { DiskCache } from "./diskCache";
import { LB } from "./listenbrainz";
import { getJson, type Fetched } from "./mb";
import { titleCore } from "./releaseMatch";

/**
 * AN ARTIST'S MOST-PLAYED SONGS (0.20.0, Liner Notes' Artist tab): ListenBrainz's count of what
 * everyone there plays, by the artist's MusicBrainz id, the most played first. THE LISTENER'S OWN
 * TOKEN GOES WITH IT: ListenBrainz answers this for most artists only with one (it keeps scrapers
 * out so), so nothing is asked, and no section shows, until one is saved in Settings › Connections.
 * The answer names every recording of theirs (some two megabytes for a well-known band), so it is
 * asked once an artist, its top kept a month.
 */
const STAND_MS = 30 * 24 * 60 * 60 * 1000;
/** Two megabytes on a slow line, or a slow day there. */
const TIMEOUT_MS = 30_000;
/** The most kept of an answer. */
const KEEP = 10;

/** One song as kept: what the list says of it. */
export type SongRow = Omit<TopSong, "copy">;

const cache = new DiskCache<{ rows: SongRow[]; at: number }>("topSongs", 3000);
/** One ask at a time per artist. */
const asking = new Map<string, Promise<SongRow[] | null>>();

/** The answer's songs, the most played first, each once: a song's live take and its remaster are
 *  recordings of their own there, and the one played most stands for it. */
export function songsIn(body: unknown): SongRow[] {
  const rows = (Array.isArray(body) ? body : [])
    .filter(isRecord)
    .map((r) => ({
      title: String(r.recording_name ?? "").trim(),
      artist: String(r.artist_name ?? "").trim(),
      album: String(r.release_name ?? "").trim() || null,
      seconds: typeof r.length === "number" && r.length > 0 ? Math.round(r.length / 1000) : null,
      plays: typeof r.total_listen_count === "number" ? r.total_listen_count : 0,
    }))
    .filter((r) => r.title && r.artist && r.plays > 0)
    .sort((a, b) => b.plays - a.plays);
  const seen = new Set<string>();
  const out: SongRow[] = [];
  for (const r of rows) {
    const core = titleCore(r.title);
    if (seen.has(core)) continue;
    seen.add(core);
    out.push(r);
    if (out.length >= KEEP) break;
  }
  return out;
}

/** The artist's songs by their MusicBrainz id: kept, else asked with the token; null when it wasn't
 *  answered and nothing is kept. */
export async function topSongsOf(
  mbid: string,
  token: string,
  ask: (url: string, token: string) => Promise<Fetched> = (url, t) =>
    getJson("listenbrainz", url, undefined, TIMEOUT_MS, t),
): Promise<SongRow[] | null> {
  const id = mbidOf(mbid);
  if (!id || !token) return null;
  const kept = cache.get(id);
  if (kept && Date.now() - kept.at < STAND_MS) return kept.rows;
  let asked = asking.get(id);
  if (!asked) {
    asked = ask(`${LB}/1/popularity/top-recordings-for-artist/${id}`, token)
      .then((got) => {
        if (got.kind === "error") return kept?.rows ?? null;
        const rows = got.kind === "ok" ? songsIn(got.body) : [];
        cache.set(id, { rows, at: Date.now() });
        return rows;
      })
      .finally(() => asking.delete(id));
    asking.set(id, asked);
  }
  return asked;
}

/** Each song with the library's copy of it, where it has one: a track of the artist's by the title
 *  (an edition's words aside), the one on the album ListenBrainz names before any other. */
export function withSongCopies(
  rows: readonly SongRow[],
  artist: string,
  pools: readonly MediaIndexPools[],
): TopSong[] {
  const want = plainKey(artist);
  const wanted = new Set(rows.map((r) => titleCore(r.title)));
  const byTitle = new Map<string, MediaNode[]>();
  for (const pool of pools)
    for (const t of pool.tracks) {
      // theirs as a performer or by the album they're the artist of
      if (plainKey(t.albumArtist) !== want && !trackArtists(t).some((a) => plainKey(a) === want))
        continue;
      const core = titleCore(t.title);
      if (wanted.has(core)) byTitle.set(core, [...(byTitle.get(core) ?? []), t]);
    }
  return rows.map((r) => {
    const copies = byTitle.get(titleCore(r.title)) ?? [];
    const album = titleCore(r.album);
    const plain = plainKey(r.title);
    const copy =
      copies.find((t) => titleCore(t.album) === album) ??
      copies.find((t) => plainKey(t.title) === plain) ??
      copies[0];
    return { ...r, copy: copy ?? null };
  });
}
