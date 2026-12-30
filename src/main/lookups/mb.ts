// Shared MusicBrainz / Wikidata / Wikipedia plumbing for the context lookups
// (artist bios, album details). MusicBrainz enforces ONE request per second
// per IP and an identifying User-Agent (violators get 100% declined) — every
// MB call from anywhere in the app goes through the single spacing gate here.
import { loggedFetch, USER_AGENT } from "../netlog";
import type { ServiceId } from "@shared/services";
import { enwikiTitleOf, entityIn, type WdEntity } from "./wikidataFacts";
import { askPaused, pauseOfService, retryAfterMs } from "./servicePause";

// Env overrides let test harnesses point each hop at a local server.
export const MB = process.env["TASTYTUNES_MB_URL"] ?? "https://musicbrainz.org";
export const WD = process.env["TASTYTUNES_WD_URL"] ?? "https://www.wikidata.org";
export const WIKI = process.env["TASTYTUNES_WIKI_URL"] ?? "https://en.wikipedia.org";

/** ok = an answer; missing = authoritative 404; error = we never really asked
 *  (status when the server said so — 503 is MusicBrainz refusing the pace;
 *  dropped when the gate discarded a speculative request unsent; againMs when MusicBrainz is busy
 *  with everyone, not refusing us, and said how soon to ask again). */
export type Fetched =
  | { kind: "ok"; body: unknown }
  | { kind: "missing" }
  | { kind: "error"; status?: number; dropped?: boolean; againMs?: number };

/** A JSON answer from one of the lookups' services. Wikimedia's and the Cover Art Archive's 429s
 *  hold their services' requests until the Retry-After (lookups/servicePause), the refused one
 *  asked again after a short pause; a request asked during a long pause answers as a failure,
 *  which no lookup keeps. */
export async function getJson(
  service: ServiceId,
  url: string,
  /** Sent as JSON, for a question too long for an address (a list of artists): a POST. */
  body?: unknown,
  /** How long its answer may take: longer for the few that are lists of everything. */
  timeoutMs = 10_000,
  /** The listener's own token, for an answer the service keeps for its members. */
  token?: string,
): Promise<Fetched> {
  try {
    const res = await askPaused(pauseOfService(service), () =>
      loggedFetch(service, url, {
        ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
        headers: {
          "user-agent": USER_AGENT,
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(token ? { authorization: `Token ${token}` } : {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
      }),
    );
    if (!res) return { kind: "error", status: 429 };
    if (res.status === 404) return { kind: "missing" };
    if (!res.ok) {
      const againMs = busyWithAll(res);
      return { kind: "error", status: res.status, ...(againMs === null ? {} : { againMs }) };
    }
    return { kind: "ok", body: await res.json() };
  } catch {
    return { kind: "error" };
  }
}

/** How soon MusicBrainz asks to be asked again when it is turning everyone away: its 503 names whose
 *  limit was reached, "global" for its own (measured: half of all requests on a busy day, asked two
 *  seconds apart, each with "Retry-After: 1"). Null for any other refusal, our own pace included. */
function busyWithAll(res: Response): number | null {
  return res.status === 503 && res.headers.get("x-ratelimit-who")?.trim() === "global"
    ? retryAfterMs(res.headers.get("retry-after"))
    : null;
}

/** A URL's part as text; a malformed escape stays as it was rather than throwing. */
export function decoded(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** An article's title from its address, or empty for none. */
export const articleTitleOf = (url: string | null | undefined): string =>
  decoded((url?.split("/wiki/")[1] ?? "").split(/[?#]/)[0]);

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
// BUSY WITH EVERYONE (0.20.0): MusicBrainz overloaded turns half of all requests away whatever their
// pace, and says to ask again in a second. A lookup someone waits on does, up to four times in all,
// never faster than the plain pace; the other lanes keep the long pause and the one retry, and so
// does every lane when the refusal is of our own pace. A refused request goes back in the queue to
// wait, so one no one waits on never holds up, through its pause, one someone does.
export type MbLane = "urgent" | "speculative" | "background";
const LANE_RANK: Record<MbLane, number> = { urgent: 0, speculative: 1, background: 2 };
interface MbJob {
  url: string;
  lane: MbLane;
  /** Its place in the order asked: the waiting cap drops the oldest. */
  seq: number;
  /** How many times it was sent and refused. */
  refused: number;
  /** Everyone waiting on this address, the first ask's first. */
  resolvers: Array<(got: Fetched) => void>;
}
const MB_SPACING_MS = 1100;
/** The background lane's pace, and how long after the last asked-for lookup it waits. */
const MB_BACKGROUND_SPACING_MS = 2000;
const MB_BACKGROUND_QUIET_MS = 10_000;
const MB_BACKOFF_MIN_MS = 2000;
const MB_BACKOFF_MAX_MS = 30_000;
/** How many times a request is sent before a refusal is its answer: one someone waits on while
 *  MusicBrainz is busy with everyone, and any other. */
const MB_TRIES_WAITED_ON = 4;
const MB_TRIES = 2;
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
/** The same for a lookup someone waits on: sooner, when MusicBrainz is busy with everyone. */
let mbUrgentNotBefore = 0;
let mbSeq = 0;
/** When the last lookup someone asked for was answered. */
let mbUrgentAt = 0;
/** Cuts the pump's wait short, so it looks at the queue again. */
let mbWake: (() => void) | null = null;

/** An answer for another caller: its own copy of the body. */
const shared = (got: Fetched): Fetched =>
  got.kind === "ok" ? { kind: "ok", body: structuredClone(got.body) } : got;

/** Puts a job behind every waiting one of its lane or a more pressing one, ahead of the rest; one
 *  already sent and refused goes ahead of its lane, being next in it. */
function queueJob(job: MbJob): void {
  const behind = mbQueue.findIndex((j) =>
    job.refused > 0
      ? LANE_RANK[j.lane] >= LANE_RANK[job.lane]
      : LANE_RANK[j.lane] > LANE_RANK[job.lane],
  );
  if (behind < 0) mbQueue.push(job);
  else mbQueue.splice(behind, 0, job);
}

/** A MusicBrainz request through the gate: `true` for a lookup someone asked for, `false` for one
 *  on their behalf they may never wait on (a cover on screen), or the background lane. */
export function mbFetch(
  url: string,
  urgent: boolean | MbLane = false,
  fresh = false,
): Promise<Fetched> {
  const lane: MbLane = urgent === true ? "urgent" : urgent === false ? "speculative" : urgent;
  forgetAnswered(Date.now());
  // a refresh someone pressed: the last minute's answer is what they are asking past
  if (fresh) mbAnswered.delete(url);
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
    const job: MbJob = { url, lane, seq: mbSeq++, refused: 0, resolvers: [resolve] };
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

/** When a job may go out: at its lane's pace, after a 503's pause, and a background one only once
 *  the last lookup someone asked for is the quiet time behind. */
const sendAt = (job: MbJob): number =>
  job.lane === "background"
    ? Math.max(
        mbLastAt + MB_BACKGROUND_SPACING_MS,
        mbNotBefore,
        mbUrgentAt + MB_BACKGROUND_QUIET_MS,
      )
    : Math.max(mbLastAt + MB_SPACING_MS, job.lane === "urgent" ? mbUrgentNotBefore : mbNotBefore);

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

/** One request: a 503 pauses the gate, two seconds doubling to thirty (for a lookup someone waits
 *  on, as long as MusicBrainz says when it is busy with everyone); a success forgets it. */
async function send(url: string): Promise<Fetched> {
  mbLastAt = Date.now();
  const got = await getJson("musicbrainz", url);
  if (got.kind === "error" && got.status === 503) {
    mbBackoff = mbBackoff === 0 ? MB_BACKOFF_MIN_MS : Math.min(mbBackoff * 2, MB_BACKOFF_MAX_MS);
    mbNotBefore = Date.now() + mbBackoff;
    mbUrgentNotBefore = Date.now() + Math.min(got.againMs ?? mbBackoff, MB_BACKOFF_MAX_MS);
  } else if (got.kind !== "error") {
    mbBackoff = 0;
    mbNotBefore = 0;
    mbUrgentNotBefore = 0;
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
      const got = await send(job.url);
      // refused: back in the queue for its next try after the pause, until a refusal is the answer
      if (got.kind === "error" && got.status === 503) {
        job.refused++;
        const tries =
          job.lane === "urgent" && got.againMs !== undefined ? MB_TRIES_WAITED_ON : MB_TRIES;
        if (job.refused < tries) {
          queueJob(job);
          continue;
        }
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

/** The score out of 100 a MusicBrainz search hit has to reach to be taken for what was asked. */
export const MIN_MATCH_SCORE = 75;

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
  sameSong: (hit: T) => boolean,
): T[] {
  const kept = hits.filter((h) => !h.video);
  const top = Math.max(0, ...hits.map((h) => h.score ?? 0));
  const best = Math.max(0, ...kept.map((h) => h.score ?? 0));
  const videoTopped = best > 0 && best < top;
  return kept.filter(
    (h) =>
      (h.score ?? 0) >= MIN_MATCH_SCORE ||
      (videoTopped && ((h.score ?? 0) * 100) / best >= MIN_MATCH_SCORE && sameSong(h)),
  );
}

export interface MbRelation {
  type?: string;
  url?: { resource?: string };
}

/** The Wikidata entry's id a set of MusicBrainz relations links, or null. */
export function wikidataIdIn(rels: readonly MbRelation[]): string | null {
  const linked = rels.find((r) => r.type === "wikidata")?.url?.resource;
  return /\/wiki\/(Q\d+)(?:[?#/]|$)/.exec(linked ?? "")?.[1] ?? null;
}

/** The title of the English article a set of MusicBrainz relations links outright, or null. The
 *  summary is read from the English Wikipedia, where another language's title is no article, or
 *  another subject's: a link to one of those says nothing here, and the Wikidata entry is asked. */
function englishArticleIn(rels: readonly MbRelation[]): string | null {
  for (const r of rels) {
    if (r.type !== "wikipedia") continue;
    const [, path] =
      /^https?:\/\/en\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/i.exec(r.url?.resource ?? "") ?? [];
    if (!path) continue;
    try {
      return decodeURIComponent(path);
    } catch {
      return path; // a malformed escape: as it was written
    }
  }
  return null;
}

/**
 * Resolve a Wikipedia summary from MB url-rels: a direct link to the English
 * article (legacy) or wikidata -> enwiki sitelink -> REST summary. `definitive:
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
  let title = englishArticleIn(rels);

  const qid = wikidataIdIn(rels);
  let entity: WdEntity | null | undefined = undefined;

  if (title) {
    // the summary is settled by the direct link; an entry that can't be read now is read later
    if (qid && readEntity) entity = await wikidataEntity(qid);
  } else if (qid) {
    entity = await wikidataEntity(qid);
    if (entity === undefined) definitive = false;
    else title = entity ? enwikiTitleOf(entity) : null;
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
