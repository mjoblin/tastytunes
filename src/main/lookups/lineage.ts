import type { LineageLine } from "@shared/model";
import { DiskCache } from "./diskCache";
import { MB, mbFetch, type Fetched } from "./mb";

/**
 * A RECORDING'S LINEAGE (0.18.0, Liner Notes step 4): where it comes from and where it went, from
 * its links to other recordings on MusicBrainz: a remix of another, remixed as another, the
 * material it samples, where it was sampled, what it mashes up and where it was mashed up. One
 * request by the recording's id (its notes' answer names it), asked when someone looks, kept.
 * Whether it is a cover is its notes' own (the performance's attributes); this is the rest.
 */

/** Recordings kept. */
const CACHE_MAX = 2000;
/** The cache's version: 2 since the remix link's direction was read the right way round (the
 *  lines kept before it carry the wrong kind); 3 since a line keeps its artist's id. */
const CACHE_VERSION = 3;
const cache = new DiskCache<LineageLine[]>("lineage", CACHE_MAX, CACHE_VERSION);
/** One ask at a time per recording. */
const asking = new Map<string, Promise<LineageLine[] | null>>();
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

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface MbRecordingLink {
  type?: string;
  direction?: "forward" | "backward";
  "target-type"?: string;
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
    const artist =
      (r["artist-credit"] ?? [])
        .map((c) => `${c.name ?? ""}${c.joinphrase ?? ""}`)
        .join("")
        .trim() || null;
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

/** A recording's lineage: kept, else asked (someone is looking). null when it couldn't be asked;
 *  an empty list when it has none. */
export async function recordingLineage(
  id: string,
  ask: (url: string, urgent: boolean) => Promise<Fetched> = mbFetch,
): Promise<LineageLine[] | null> {
  if (!MBID.test(id)) return null;
  const kept = cache.get(id);
  if (kept !== undefined) return kept ?? [];
  const pending = asking.get(id);
  if (pending) return pending;
  const p = ask(`${MB}/ws/2/recording/${id}?inc=recording-rels+artist-credits&fmt=json`, true)
    .then((got) => {
      if (got.kind === "error") return null;
      const lines = got.kind === "ok" ? lineageIn(got.body) : [];
      cache.set(id, lines);
      return lines;
    })
    .finally(() => asking.delete(id));
  asking.set(id, p);
  return p;
}
