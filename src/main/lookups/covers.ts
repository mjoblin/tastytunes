import { isRecord } from "@shared/guards";
import { mbidOf } from "@shared/mbid";
import { DiskCache } from "./diskCache";
import { recordingLinks } from "./lineage";
import { bestKnownFirst } from "./listenbrainz";
import { MB, mbFetch, type Fetched } from "./mb";

/**
 * WHO COVERED A SONG (0.19.0, Liner Notes' Track tab): the song's other recordings as MusicBrainz
 * lists them, those it marks as covers, each artist once. The song is the one the playing recording
 * performs (lookups/lineage names it), asked once when someone looks and kept 30 days, so every
 * recording of it shares the one answer. The best known artists first (ListenBrainz), since a much
 * covered song has hundreds; the artist whose recording is showing is left out of theirs.
 */
export interface CoverArtist {
  name: string;
  mbid: string;
}

const STAND_MS = 30 * 24 * 60 * 60 * 1000;
/** The most artists kept a song: the tab shows a row of them, four dozen when opened. */
const KEEP = 300;
/** Performances no one means by a cover: a few lines quoted live, a song in a medley, a backing
 *  track. */
const NOT_COVERS = new Set(["partial", "medley", "karaoke"]);

const cache = new DiskCache<{ rows: CoverArtist[]; at: number }>("songCovers", 2000);
/** One ask at a time per song. */
const asking = new Map<string, Promise<CoverArtist[] | null>>();

/** The artists a song's answer lists covers by, each once by the first name credited, those with
 *  the most recordings of it first. */
export function coversIn(body: unknown): CoverArtist[] {
  const links =
    isRecord(body) && Array.isArray(body.relations) ? (body.relations as unknown[]) : [];
  const found = new Map<string, CoverArtist & { times: number }>();
  for (const l of links) {
    if (!isRecord(l) || l.type !== "performance" || !isRecord(l.recording)) continue;
    const how = Array.isArray(l.attributes) ? l.attributes.map((a) => String(a)) : [];
    if (!how.includes("cover") || how.some((a) => NOT_COVERS.has(a))) continue;
    const credit = l.recording["artist-credit"];
    const first: unknown = Array.isArray(credit) ? credit[0] : null;
    if (!isRecord(first) || !isRecord(first.artist)) continue;
    const mbid = mbidOf(first.artist.id);
    const name = String(first.artist.name ?? "").trim();
    // MusicBrainz's stand-ins ("[unknown]", "[anonymous]") and a compilation's credit are no one
    if (!mbid || !name || name.startsWith("[") || name === "Various Artists") continue;
    const was = found.get(mbid);
    if (was) was.times++;
    else found.set(mbid, { name, mbid, times: 1 });
  }
  return [...found.values()]
    .sort((a, b) => b.times - a.times)
    .map(({ name, mbid }) => ({ name, mbid }));
}

/** Who covered the song a recording performs, but not the artist of the recording itself: an empty
 *  list for none on record, null when it couldn't be asked. */
export async function songCovers(
  recording: string,
  ask: (url: string, urgent: boolean) => Promise<Fetched> = mbFetch,
  ordered: (list: CoverArtist[]) => Promise<CoverArtist[]> = bestKnownFirst,
): Promise<CoverArtist[] | null> {
  const links = await recordingLinks(recording, ask);
  if (!links) return null;
  if (!links.song) return [];
  const rows = await coversOfSong(links.song, ask, ordered);
  return rows && rows.filter((r) => !links.by.includes(r.mbid));
}

function coversOfSong(
  song: string,
  ask: (url: string, urgent: boolean) => Promise<Fetched>,
  ordered: (list: CoverArtist[]) => Promise<CoverArtist[]>,
): Promise<CoverArtist[] | null> {
  const kept = cache.get(song);
  if (kept && Date.now() - kept.at < STAND_MS) return Promise.resolve(kept.rows);
  const pending = asking.get(song);
  if (pending) return pending;
  const p = ask(`${MB}/ws/2/work/${song}?inc=recording-rels+artist-credits&fmt=json`, true)
    .then(async (got) => {
      if (got.kind === "error") return kept?.rows ?? null;
      const rows = got.kind === "ok" ? (await ordered(coversIn(got.body))).slice(0, KEEP) : [];
      cache.set(song, { rows, at: Date.now() });
      return rows;
    })
    .finally(() => asking.delete(song));
  asking.set(song, p);
  return p;
}
