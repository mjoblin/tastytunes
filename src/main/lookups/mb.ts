// Shared MusicBrainz / Wikidata / Wikipedia plumbing for the context lookups
// (artist bios, album details). MusicBrainz enforces ONE request per second
// per IP and an identifying User-Agent (violators get 100% declined) — every
// MB call from anywhere in the app goes through the single spacing gate here.
import { loggedFetch, USER_AGENT } from "../netlog";
import type { ServiceId } from "@shared/services";
import { entityIn, type WdEntity } from "./wikidataFacts";

// Env overrides let test harnesses point each hop at a local server.
export const MB = process.env["TASTYTUNES_MB_URL"] ?? "https://musicbrainz.org";
export const WD = process.env["TASTYTUNES_WD_URL"] ?? "https://www.wikidata.org";
export const WIKI = process.env["TASTYTUNES_WIKI_URL"] ?? "https://en.wikipedia.org";

/** ok = an answer; missing = authoritative 404; error = we never really asked
 *  (status when the server said so — 503 is MusicBrainz refusing the pace;
 *  dropped when the gate discarded a speculative request unsent). */
export type Fetched =
  | { kind: "ok"; body: unknown }
  | { kind: "missing" }
  | { kind: "error"; status?: number; dropped?: boolean };

// WIKIMEDIA'S PAUSE (0.17.0-rc.5). Wikipedia, Wikidata and Commons answer a client over its limit
// (for 2026, 200 requests a minute for one that names itself, as USER_AGENT does, and three at
// once) with a 429 and a Retry-After. Until that time no Wikimedia request is sent: one asked
// within a short wait waits for it, and one asked further off answers as a failure, which no
// lookup keeps, so the next look asks again. The refused request is retried once after a short
// pause, as MusicBrainz's gate retries a 503.
const WIKIMEDIA: ReadonlySet<ServiceId> = new Set<ServiceId>(["wikipedia", "wikidata", "commons"]);
/** The longest pause a request waits through rather than failing. */
const WIKIMEDIA_WAIT_MAX_MS = 10_000;
/** The pause when a 429 names none, and the longest honoured. */
const WIKIMEDIA_PAUSE_MS = 5_000;
const WIKIMEDIA_PAUSE_MAX_MS = 5 * 60_000;
let wikimediaNotBefore = 0;

/** A Retry-After header in milliseconds: seconds, or an HTTP date; null when it says neither. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  const s = header?.trim() ?? "";
  if (/^\d+$/.test(s)) return Number(s) * 1000;
  const at = s ? Date.parse(s) : NaN;
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

export async function getJson(service: ServiceId, url: string, retried = false): Promise<Fetched> {
  const wikimedia = WIKIMEDIA.has(service);
  if (wikimedia) {
    const wait = wikimediaNotBefore - Date.now();
    if (wait > WIKIMEDIA_WAIT_MAX_MS) return { kind: "error", status: 429 };
    if (wait > 0) await sleep(wait);
  }
  try {
    const res = await loggedFetch(service, url, {
      headers: { "user-agent": USER_AGENT, accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) return { kind: "missing" };
    if (wikimedia && res.status === 429) {
      const pause = Math.min(
        retryAfterMs(res.headers.get("retry-after")) ?? WIKIMEDIA_PAUSE_MS,
        WIKIMEDIA_PAUSE_MAX_MS,
      );
      wikimediaNotBefore = Math.max(wikimediaNotBefore, Date.now() + pause);
      if (!retried && pause <= WIKIMEDIA_WAIT_MAX_MS) return getJson(service, url, true);
      return { kind: "error", status: 429 };
    }
    if (!res.ok) return { kind: "error", status: res.status };
    return { kind: "ok", body: await res.json() };
  } catch {
    return { kind: "error" };
  }
}

/** A Wikidata entry, downloaded whole: the entry, null when Wikidata has no such entry, undefined
 *  when it couldn't be asked (no answer to keep). */
export async function wikidataEntity(qid: string): Promise<WdEntity | null | undefined> {
  const got = await getJson("wikidata", `${WD}/wiki/Special:EntityData/${qid}.json`);
  if (got.kind === "error") return undefined;
  if (got.kind === "missing") return null;
  return entityIn(got.body, qid);
}

// The MusicBrainz 1 rps gate: calls queue behind each other, spaced >= 1.1s.
// TWO LANES (2026-09-12): a lookup the user asked for — the context panel's
// tab, an opened row on History's Elsewhere, an agent's question — goes ahead
// of every speculative one still waiting (cover art for rows on screen),
// behind only the urgent ones already there. The pace is the same either way.
// GENTLE (same day, after a log showing four refusals in ten at the published
// pace; the app should never be a demanding client of MusicBrainz):
// a 503 pauses the gate, two seconds doubling to thirty, the refused request
// is retried ONCE after the pause, and a success forgets the pause; and the
// speculative lane holds at most MB_SPECULATIVE_MAX waiting requests — beyond
// that the oldest are discarded unsent, since their rows have scrolled away,
// and answer as an error so nothing caches. Urgent requests are never dropped.
interface MbJob {
  url: string;
  urgent: boolean;
  resolve(got: Fetched): void;
}
const MB_SPACING_MS = 1100;
const MB_BACKOFF_MIN_MS = 2000;
const MB_BACKOFF_MAX_MS = 30_000;
const MB_SPECULATIVE_MAX = 8;
const mbQueue: MbJob[] = [];
let mbPumping = false;
let mbLastAt = 0;
let mbBackoff = 0;
let mbNotBefore = 0;
export function mbFetch(url: string, urgent = false): Promise<Fetched> {
  return new Promise((resolve) => {
    const job: MbJob = { url, urgent, resolve };
    if (urgent) {
      const firstWaiting = mbQueue.findIndex((j) => !j.urgent);
      if (firstWaiting < 0) mbQueue.push(job);
      else mbQueue.splice(firstWaiting, 0, job);
    } else {
      mbQueue.push(job);
      const waiting = mbQueue.filter((j) => !j.urgent);
      while (waiting.length > MB_SPECULATIVE_MAX) {
        const stale = waiting.shift() as MbJob;
        mbQueue.splice(mbQueue.indexOf(stale), 1);
        stale.resolve({ kind: "error", dropped: true });
      }
    }
    void pumpMb();
  });
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** One request at the gate's pace, honouring a pause a 503 imposed. */
async function paced(url: string): Promise<Fetched> {
  const wait = Math.max(mbLastAt + MB_SPACING_MS, mbNotBefore) - Date.now();
  if (wait > 0) await sleep(wait);
  mbLastAt = Date.now();
  const got = await getJson("musicbrainz", url);
  if (got.kind === "error" && got.status === 503) {
    mbBackoff = mbBackoff === 0 ? MB_BACKOFF_MIN_MS : Math.min(mbBackoff * 2, MB_BACKOFF_MAX_MS);
    mbNotBefore = Date.now() + mbBackoff;
  } else if (got.kind !== "error") {
    mbBackoff = 0;
    mbNotBefore = 0;
  }
  return got;
}
async function pumpMb(): Promise<void> {
  if (mbPumping) return;
  mbPumping = true;
  try {
    for (let job = mbQueue.shift(); job; job = mbQueue.shift()) {
      let got = await paced(job.url);
      // one retry after the pause; a second refusal is the answer for now
      if (got.kind === "error" && got.status === 503) got = await paced(job.url);
      job.resolve(got);
    }
  } finally {
    mbPumping = false;
  }
}

/**
 * A RECORDING SEARCH'S HITS, NO VIDEO SETTING THE SCALE (0.17.0). MusicBrainz scores each hit
 * against the best one, so when a music video of the song tops the search at 100, the recording
 * itself, on hundreds of releases, can land at 55 and fall under the bar, and a lookup that
 * then drops videos is left with nothing. The videos go first. A hit that clears the bar stays;
 * when a video topped the search, a hit that clears it against the best of what remains stays
 * too, but only if it is the same song (`sameSong`), so a weak fuzzy hit is never promoted.
 */
export function hitsWithoutVideos<T extends { score?: number; video?: boolean | null }>(
  hits: readonly T[],
  min: number,
  sameSong: (hit: T) => boolean,
): T[] {
  const kept = hits.filter((h) => !h.video);
  const top = Math.max(0, ...hits.map((h) => h.score ?? 0));
  const best = Math.max(0, ...kept.map((h) => h.score ?? 0));
  const videoTopped = best > 0 && best < top;
  return kept.filter(
    (h) =>
      (h.score ?? 0) >= min || (videoTopped && ((h.score ?? 0) * 100) / best >= min && sameSong(h)),
  );
}

export interface MbRelation {
  type?: string;
  url?: { resource?: string };
}

/** The MusicBrainz id at the end of an artist's, a release group's or a recording's page address
 *  (the musicbrainzUrl a held answer keeps), or null. */
export function mbIdIn(
  url: string | null | undefined,
  kind: "artist" | "release-group" | "recording",
): string | null {
  const id = url?.split(`/${kind}/`)[1]?.split(/[?#/]/)[0] ?? "";
  return /^[0-9a-f-]{36}$/.test(id) ? id : null;
}

/** The Wikidata entry's id a set of MusicBrainz relations links, or null. */
export function wikidataIdIn(rels: readonly MbRelation[]): string | null {
  const linked = rels.find((r) => r.type === "wikidata")?.url?.resource;
  return /\/wiki\/(Q\d+)(?:[?#/]|$)/.exec(linked ?? "")?.[1] ?? null;
}

/**
 * Resolve a Wikipedia summary from MB url-rels: a direct wikipedia rel
 * (legacy) or wikidata -> enwiki sitelink -> REST summary. `definitive:
 * false` means a transient failure somewhere in the chain — show what we
 * have, but don't cache it.
 *
 * THE WIKIDATA ENTRY (0.17.0-rc.5) rides along: its id, and the entry itself whenever it was
 * downloaded, for the facts in it (wikidataFacts). With no direct link the entry is downloaded
 * anyway to find the article, so its facts cost nothing; with one, the entry is one more request,
 * made only when `readEntity` says someone is looking (a lookup no one waits on, as the
 * background artist pass's, never grows). `entity` is undefined when it wasn't read or couldn't
 * be, null when Wikidata has no such entry.
 */
export async function wikipediaFromRels(
  rels: MbRelation[],
  { readEntity = false }: { readEntity?: boolean } = {},
): Promise<{
  summary: string | null;
  wikipediaUrl: string | null;
  /** The article's lead picture (Wikipedia's thumbnail, about 320 px), or null. */
  image: string | null;
  definitive: boolean;
  /** The Wikidata entry's id MusicBrainz links, or null. */
  wikidata: string | null;
  entity: WdEntity | null | undefined;
}> {
  let definitive = true;
  let title: string | null = null;

  const qid = wikidataIdIn(rels);
  let entity: WdEntity | null | undefined = undefined;

  const wikipedia = rels.find((r) => r.type === "wikipedia")?.url?.resource;
  if (wikipedia) {
    title = decodeURIComponent(wikipedia.split("/wiki/")[1] ?? "");
    // the summary is settled by the direct link; an entry that can't be read now is read later
    if (qid && readEntity) entity = await wikidataEntity(qid);
  } else if (qid) {
    entity = await wikidataEntity(qid);
    if (entity === undefined) definitive = false;
    else title = entity?.sitelinks?.["enwiki"]?.title ?? null;
    // null = no such entity: an answer, stays definitive
  }
  // no wikidata relation at all: an answer — no summary to link

  let summary: string | null = null;
  let wikipediaUrl: string | null = null;
  let image: string | null = null;
  if (title) {
    const summaryGot = await getJson(
      "wikipedia",
      `${WIKI}/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
    );
    if (summaryGot.kind === "error") {
      definitive = false;
    } else if (summaryGot.kind === "ok") {
      const s = summaryGot.body as {
        extract?: string;
        content_urls?: { desktop?: { page?: string } };
        thumbnail?: { source?: string };
      };
      // the lead picture rides the same answer (an artist's photo, 2026-10-11)
      image = typeof s.thumbnail?.source === "string" ? s.thumbnail.source : null;
      if (s.extract) {
        summary = s.extract;
        wikipediaUrl =
          s.content_urls?.desktop?.page ??
          `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`;
      }
    }
    // 'missing' = the article is gone: an answer, stays definitive
  }

  return { summary, wikipediaUrl, image, definitive, wikidata: qid, entity };
}
