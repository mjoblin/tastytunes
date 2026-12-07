import { isRecord } from "@shared/guards";
import { DiskCache } from "./diskCache";
import { getJson } from "./mb";

/**
 * WHO THEIR LISTENERS ALSO PLAY (0.18.0, Liner Notes' Artist tab, "Similar artists"): ListenBrainz's
 * similar artists for an artist's MusicBrainz id, the artists people play in the same listening
 * sessions, most played together first. Its experimental ("labs") service: no key, no account, only
 * the id sent, and an answer it stops giving is simply no section. Asked once an artist and kept 30
 * days, as Wikidata's list of who names an artist as an influence is.
 */
export const LB_LABS = process.env["TASTYTUNES_LB_LABS_URL"] ?? "https://labs.api.listenbrainz.org";

/** The similarity ListenBrainz's own pages read: listening sessions over about twenty years. */
export const SIMILAR_ALGORITHM =
  "session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30";

const STAND_MS = 30 * 24 * 60 * 60 * 1000;
/** The most kept of an answer: the tab shows a dozen, the library's first, from these. */
const KEEP = 60;

export interface SimilarArtist {
  name: string;
  mbid: string;
}

const cache = new DiskCache<{ rows: SimilarArtist[]; at: number }>("similarArtists", 3000);

/** The answer's artists, most similar first, each once, never the artist asked about. */
export function similarIn(body: unknown, asked: string): SimilarArtist[] {
  const rows = Array.isArray(body) ? body : [];
  const seen = new Set<string>([asked.toLowerCase()]);
  const out: SimilarArtist[] = [];
  for (const r of rows) {
    if (!isRecord(r)) continue;
    const mbid = String(r.artist_mbid ?? "").toLowerCase();
    const name = String(r.name ?? "").trim();
    if (!/^[0-9a-f-]{36}$/.test(mbid) || !name || seen.has(mbid)) continue;
    seen.add(mbid);
    out.push({ name, mbid });
    if (out.length >= KEEP) break;
  }
  return out;
}

/** The artists similar to one, by their MusicBrainz id: kept, else asked; null when the service
 *  didn't answer and nothing is kept. */
export async function similarArtistsOf(mbid: string): Promise<SimilarArtist[] | null> {
  const id = mbid.toLowerCase();
  if (!/^[0-9a-f-]{36}$/.test(id)) return [];
  const kept = cache.get(id);
  if (kept && Date.now() - kept.at < STAND_MS) return kept.rows;
  const got = await getJson(
    "listenbrainz",
    `${LB_LABS}/similar-artists/json?artist_mbids=${id}&algorithm=${SIMILAR_ALGORITHM}`,
  );
  if (got.kind === "missing") {
    cache.set(id, { rows: [], at: Date.now() });
    return [];
  }
  if (got.kind !== "ok") return kept?.rows ?? null;
  const rows = similarIn(got.body, id);
  cache.set(id, { rows, at: Date.now() });
  return rows;
}
