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
// SHARED (0.18.0, the release chooser spinning a minute while MusicBrainz refused half the
// requests, the album's notes and the chooser each asking it the same search): an address asked
// while it waits or is being asked joins that request (an urgent ask moving a waiting speculative
// one up, never dropped), and a real answer (found or missing, never an error) is shared with an
// identical ask for a minute; each caller gets its own copy of the body, so none can alter
// another's.
// THREE LANES, THE BACKGROUND STEPPING ASIDE (0.18.0, after the chooser's spin): the
// library's own passes (every album matched, artists' photos fetched ahead) take a background lane
// behind the covers on screen, two seconds apart rather than 1.1, and none goes out until ten
// seconds after the last lookup someone asked for was answered, so a run of them (the chooser's
// three, a screen opening) has MusicBrainz to itself. The pump looks at the queue again whenever
// an ask arrives, so a background request waiting its turn never holds up one someone asked for.
export type MbLane = "urgent" | "speculative" | "background";
const LANE_RANK: Record<MbLane, number> = { urgent: 0, speculative: 1, background: 2 };
interface MbJob {
  url: string;
  lane: MbLane;
  /** Its place in the order asked: the waiting cap drops the oldest. */
  seq: number;
  /** Everyone waiting on this address, the first ask's first. */
  resolvers: Array<(got: Fetched) => void>;
}
const MB_SPACING_MS = 1100;
/** The background lane's pace, and how long after the last asked-for lookup it waits. */
const MB_BACKGROUND_SPACING_MS = 2000;
const MB_BACKGROUND_QUIET_MS = 10_000;
const MB_BACKOFF_MIN_MS = 2000;
const MB_BACKOFF_MAX_MS = 30_000;
const MB_SPECULATIVE_MAX = 8;
/** How long a real answer is shared with an identical ask after it, and how many are kept. */
const MB_SHARED_MS = 60_000;
const MB_SHARED_MAX = 200;
const mbQueue: MbJob[] = [];
/** The addresses waiting or being asked, by address. */
const mbAsking = new Map<string, MbJob>();
/** The real answers of the last minute, by address, oldest first: an answer leaves when it is a
 *  minute old, at most 200 stay, and the background lane's are not kept (the album pass asks whole
 *  releases, ~200 KB of parsed JSON each, which the release store keeps anyway). */
const mbAnswered = new Map<string, { at: number; got: Fetched }>();

/** Forgets the answers past their minute: the oldest are first, so the sweep stops at the first
 *  still fresh. */
function forgetAnswered(now: number): void {
  for (const [url, a] of mbAnswered) {
    if (now - a.at < MB_SHARED_MS) break;
    mbAnswered.delete(url);
  }
}

let mbPumping = false;
let mbLastAt = 0;
let mbBackoff = 0;
let mbNotBefore = 0;
let mbSeq = 0;
/** When the last lookup someone asked for was answered. */
let mbUrgentAt = 0;
/** Cuts the pump's wait short, so it looks at the queue again. */
let mbWake: (() => void) | null = null;

/** An answer for another caller: its own copy of the body. */
const shared = (got: Fetched): Fetched =>
  got.kind === "ok" ? { kind: "ok", body: structuredClone(got.body) } : got;

/** Puts a job behind every waiting one of its lane or a more pressing one, ahead of the rest. */
function queueJob(job: MbJob): void {
  const behind = mbQueue.findIndex((j) => LANE_RANK[j.lane] > LANE_RANK[job.lane]);
  if (behind < 0) mbQueue.push(job);
  else mbQueue.splice(behind, 0, job);
}

/** A MusicBrainz request through the gate: `true` for a lookup someone asked for, `false` for one
 *  on their behalf they may never wait on (a cover on screen), or the background lane. */
export function mbFetch(url: string, urgent: boolean | MbLane = false): Promise<Fetched> {
  const lane: MbLane = urgent === true ? "urgent" : urgent === false ? "speculative" : urgent;
  forgetAnswered(Date.now());
  const answered = mbAnswered.get(url);
  if (answered && Date.now() - answered.at < MB_SHARED_MS)
    return Promise.resolve(shared(answered.got));
  return new Promise((resolve) => {
    const asking = mbAsking.get(url);
    if (asking) {
      asking.resolvers.push(resolve);
      if (LANE_RANK[lane] < LANE_RANK[asking.lane]) {
        asking.lane = lane;
        const at = mbQueue.indexOf(asking);
        if (at >= 0) {
          mbQueue.splice(at, 1);
          queueJob(asking);
        }
      }
      mbWake?.();
      return;
    }
    const job: MbJob = { url, lane, seq: mbSeq++, resolvers: [resolve] };
    mbAsking.set(url, job);
    queueJob(job);
    // the covers on screen are capped, the oldest dropped; the album pass's background requests
    // never are (it asks one at a time, and one dropped could end it)
    if (lane === "speculative") {
      const waiting = mbQueue.filter((j) => j.lane === "speculative").sort((a, b) => a.seq - b.seq);
      while (waiting.length > MB_SPECULATIVE_MAX) {
        const stale = waiting.shift() as MbJob;
        mbQueue.splice(mbQueue.indexOf(stale), 1);
        mbAsking.delete(stale.url);
        for (const r of stale.resolvers) r({ kind: "error", dropped: true });
      }
    }
    mbWake?.();
    void pumpMb();
  });
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** When a job may go out: at its lane's pace, after a 503's pause, and a background one only once
 *  the last lookup someone asked for is the quiet time behind. */
const sendAt = (job: MbJob): number =>
  job.lane === "background"
    ? Math.max(
        mbLastAt + MB_BACKGROUND_SPACING_MS,
        mbNotBefore,
        mbUrgentAt + MB_BACKGROUND_QUIET_MS,
      )
    : Math.max(mbLastAt + MB_SPACING_MS, mbNotBefore);

/** The pump's wait for the queue's head, cut short by an arriving ask. */
const nap = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    const t = setTimeout(() => {
      mbWake = null;
      resolve();
    }, ms);
    mbWake = () => {
      clearTimeout(t);
      mbWake = null;
      resolve();
    };
  });

/** One request: a 503 pauses the gate, two seconds doubling to thirty; a success forgets it. */
async function send(url: string): Promise<Fetched> {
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
    while (mbQueue.length > 0) {
      const job = mbQueue[0];
      const wait = sendAt(job) - Date.now();
      // not yet: wait, then look again (an ask may have come ahead of it meanwhile)
      if (wait > 0) {
        await nap(wait);
        continue;
      }
      mbQueue.shift();
      let got = await send(job.url);
      // one retry after the pause; a second refusal is the answer for now
      if (got.kind === "error" && got.status === 503) {
        await sleep(Math.max(mbLastAt + MB_SPACING_MS, mbNotBefore) - Date.now());
        got = await send(job.url);
      }
      if (job.lane === "urgent") mbUrgentAt = Date.now();
      mbAsking.delete(job.url);
      forgetAnswered(Date.now());
      if (got.kind !== "error" && job.lane !== "background") {
        mbAnswered.delete(job.url);
        mbAnswered.set(job.url, { at: Date.now(), got: shared(got) });
        for (const old of mbAnswered.keys()) {
          if (mbAnswered.size <= MB_SHARED_MAX) break;
          mbAnswered.delete(old);
        }
      }
      job.resolvers.forEach((r, i) => r(i === 0 ? got : shared(got)));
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
