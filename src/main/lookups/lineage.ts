import { plainKey } from "@shared/keys";
import { saidArtistOn, type LineageLine, type MediaIndexPools } from "@shared/model";
import { isMbid } from "@shared/mbid";
import { DiskCache } from "./diskCache";
import { creditPhrase } from "./leadCredit";
import { MB, mbFetch, type Fetched } from "./mb";

/**
 * A RECORDING'S LINEAGE (0.18.0, Liner Notes step 4): where it comes from and where it went, from
 * its links to other recordings on MusicBrainz: a remix of another, remixed as another, the
 * material it samples, where it was sampled, what it mashes up and where it was mashed up. One
 * request by the recording's id (its notes' answer names it), asked when someone looks, kept.
 * Whether it is a cover is its notes' own (the performance's attributes); this is the rest. The
 * same request names the song it performs and who recorded it, for who else has (lookups/covers).
 */

/** Recordings kept. */
const CACHE_MAX = 2000;
/** The cache's version: 2 since the remix link's direction was read the right way round (the
 *  lines kept before it carry the wrong kind); 3 since a line keeps its artist's id; 4 since the
 *  song and its artists are kept with them. */
const CACHE_VERSION = 4;
const cache = new DiskCache<RecordingLinks>("lineage", CACHE_MAX, CACHE_VERSION);
/** One ask at a time per recording. */
const asking = new Map<string, Promise<RecordingLinks | null>>();

/** What one recording's links say. */
export interface RecordingLinks {
  lines: LineageLine[];
  /** The one song it performs, by its MusicBrainz work id; null for a medley or none linked. */
  song: string | null;
  /** The artists credited on it, by their MusicBrainz ids. */
  by: string[];
}
/** Lines kept a recording (a much-sampled song is linked by hundreds), and of any one kind, so a
 *  song mashed up a dozen times still shows its remixes and samples. */
const LINES_MAX = 12;
const KIND_MAX = 4;
/** The kinds in the order shown: where it comes from, then where it went. */
const ORDER: LineageLine["kind"][] = [
  "remix-of",
  "samples",
  "mashes-up",
  "remixed-as",
  "sampled-in",
  "mashed-up-in",
];

interface MbRecordingLink {
  type?: string;
  direction?: "forward" | "backward";
  "target-type"?: string;
  work?: { id?: string };
  recording?: {
    id?: string;
    title?: string;
    "artist-credit"?: Array<{ name?: string; joinphrase?: string; artist?: { id?: string } }>;
  };
}

/** The kinds read, each by its direction from this recording's side. MusicBrainz's link points
 *  from the newer recording to the one it draws on: a remix is a remix of the original (so the
 *  original lists its remixes backward), and a recording samples, or mashes up, the earlier one. */
const KINDS: Record<string, { forward: LineageLine["kind"]; backward: LineageLine["kind"] }> = {
  remix: { forward: "remix-of", backward: "remixed-as" },
  "samples material": { forward: "samples", backward: "sampled-in" },
  "mashes up": { forward: "mashes-up", backward: "mashed-up-in" },
};

/** The lines a recording's answer gives: the kinds above, each other recording once a kind, in
 *  ORDER, four of a kind at most. */
export function lineageIn(body: unknown): LineageLine[] {
  const links = (body as { relations?: MbRecordingLink[] } | null)?.relations ?? [];
  const out: LineageLine[] = [];
  const seen = new Set<string>();
  for (const l of links) {
    const kind = l.type
      ? KINDS[l.type]?.[l.direction === "backward" ? "backward" : "forward"]
      : null;
    const r = l.recording;
    if (!kind || l["target-type"] !== "recording" || !r?.id || !r.title) continue;
    const key = `${kind}|${r.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const artist = creditPhrase(r["artist-credit"]).trim() || null;
    // one artist alone credited: their id, so their name can lead to them (never a shared credit's)
    const credits = r["artist-credit"] ?? [];
    const artistId = credits.length === 1 ? (credits[0].artist?.id ?? null) : null;
    out.push({ kind, title: r.title, artist, artistId, recording: r.id });
  }
  return ORDER.flatMap((k) => out.filter((l) => l.kind === k).slice(0, KIND_MAX)).slice(
    0,
    LINES_MAX,
  );
}

/** The one song a recording's answer says it performs, and who is credited on it. */
export function songIn(body: unknown): Pick<RecordingLinks, "song" | "by"> {
  const b = body as {
    relations?: MbRecordingLink[];
    "artist-credit"?: Array<{ artist?: { id?: string } }>;
  } | null;
  const songs = new Set(
    (b?.relations ?? []).flatMap((l) => (l.type === "performance" ? (l.work?.id ?? []) : [])),
  );
  return {
    song: songs.size === 1 ? [...songs][0] : null,
    by: (b?.["artist-credit"] ?? []).flatMap((c) => c.artist?.id ?? []),
  };
}

const NO_LINKS: RecordingLinks = { lines: [], song: null, by: [] };

/** What a recording's links say: kept, else asked (someone is looking). null when it couldn't be
 *  asked. */
export async function recordingLinks(
  id: string,
  ask: (url: string, urgent: boolean) => Promise<Fetched> = mbFetch,
): Promise<RecordingLinks | null> {
  if (!isMbid(id)) return null;
  const kept = cache.get(id);
  if (kept !== undefined) return kept ?? NO_LINKS;
  const pending = asking.get(id);
  if (pending) return pending;
  const p = ask(
    `${MB}/ws/2/recording/${id}?inc=recording-rels+work-rels+artist-credits&fmt=json`,
    true,
  )
    .then((got) => {
      if (got.kind === "error") return null;
      const links =
        got.kind === "ok" ? { lines: lineageIn(got.body), ...songIn(got.body) } : NO_LINKS;
      cache.set(id, links);
      return links;
    })
    .finally(() => asking.delete(id));
  asking.set(id, p);
  return p;
}

/** A recording's lineage: null when it couldn't be asked, an empty list when it has none. */
export async function recordingLineage(
  id: string,
  ask?: (url: string, urgent: boolean) => Promise<Fetched>,
): Promise<LineageLine[] | null> {
  return (await recordingLinks(id, ask))?.lines ?? null;
}

/** Each line with the library's copy of its recording, where it has one: a track of the artist's by
 *  its whole title, since a remix is told from its original by the words after it. */
export function withLineCopies(
  lines: readonly LineageLine[],
  pools: readonly MediaIndexPools[],
): LineageLine[] {
  const wanted = new Set(lines.map((l) => plainKey(l.title)));
  const titled = pools.flatMap((p) => p.tracks).filter((t) => wanted.has(plainKey(t.title)));
  return lines.map((l) => ({
    ...l,
    copy:
      titled.find(
        (t) =>
          plainKey(t.title) === plainKey(l.title) && l.artist != null && saidArtistOn(l.artist, t),
      ) ?? null,
  }));
}
