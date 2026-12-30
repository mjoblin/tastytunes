import type { ServiceId } from "@shared/services";
import { loggedFetch } from "../netlog";

/**
 * HOW A SERVICE IS ASKED: every request to a service on the internet goes through here, under the
 * one table of what each service asks of its callers (RULES): how long to keep away after a refusal,
 * how many requests at once, how far apart. A new service is a row. (MusicBrainz's one request a
 * second has lanes of its own, for who is waiting: lookups/mb mbFetch. The app's name goes with every
 * request from netlog.)
 *
 * A REFUSAL is a 429, a 503, or a 403 that names a limit. Until the time it names nothing more is
 * sent to that service. A request asked within a short wait of the pause's end waits it out; one
 * asked further off answers as a failure, which no lookup keeps, so the next look asks again. The
 * refused request is asked again after the pause, while the wait fits its own time.
 */
export type ServiceGroup =
  | "wikimedia"
  | "wdqs"
  | "caa"
  | "listenbrainz"
  | "lrclib"
  | "fanart"
  | "radio-browser"
  | "github"
  | "discogs";

/** What of a service a request is for, where one is limited more than another. */
type Kind = "picture" | "action" | "other";

interface Rules {
  /** The pause when a refusal names none. */
  defaultMs: number;
  /** The longest a request waits through a pause rather than failing. */
  waitMaxMs: number;
  /** How many requests at once, in all and of one kind. */
  atOnce?: number;
  atOnceOf?: Partial<Record<Kind, number>>;
  /** The least time between one request and the next. */
  spacingMs?: number;
  /** With fewer than this many requests left, by its own count in its answers, the next waits for
   *  the count to start over. */
  low?: number;
  /** The most added to a pause it names, as a share of it, so its callers don't all come back at
   *  once. */
  jitter?: number;
}

const RULES: Record<ServiceGroup, Rules> = {
  // Wikipedia, Wikidata and Commons, pictures included: 200 requests a minute for a client that
  // names itself, three at once, of which two for pictures and one to the action API; at least five
  // seconds away after a refusal that names no time
  // (mediawiki.org Wikimedia_APIs/Rate_limits, wikitech.wikimedia.org Robot_policy)
  wikimedia: {
    defaultMs: 5_000,
    waitMaxMs: 10_000,
    atOnce: 3,
    atOnceOf: { picture: 2, action: 1 },
  },
  // Wikidata's query service: about four a second
  // (wikidata.org Wikidata:SPARQL_query_service/API)
  wdqs: { defaultMs: 5_000, waitMaxMs: 10_000, atOnce: 3, spacingMs: 250 },
  // The Cover Art Archive and archive.org, where its pictures are: no limit in numbers, a burst
  // refused with "Retry-After: 2" (measured: one ask in thirteen refused one at a time, one in six
  // at six at once), and an artist's row of covers is such a burst. A refusal read as "no picture"
  // left a cover a plain disc until the row was drawn again
  caa: { defaultMs: 2_000, waitMaxMs: 10_000 },
  // one request a second at the most, and the count in its answers kept to
  // (listenbrainz.readthedocs.io, API › Rate limiting)
  listenbrainz: { defaultMs: 5_000, waitMaxMs: 10_000, spacingMs: 1_000, low: 1 },
  // 90 a minute for a client that names itself, a short beat between one and the next: two at once
  // here, so a song's words never wait behind a slow answer for the one skipped past
  // (lrclib.net/docs)
  lrclib: { defaultMs: 5_000, waitMaxMs: 10_000, atOnce: 2, spacingMs: 300, jitter: 0.3 },
  fanart: { defaultMs: 5_000, waitMaxMs: 10_000 },
  "radio-browser": { defaultMs: 2_000, waitMaxMs: 10_000 },
  // sixty an hour for one address, a minute away after a refusal that names no time
  // (docs.github.com, Rate limits for the REST API)
  github: { defaultMs: 60_000, waitMaxMs: 10_000, low: 1 },
  // sixty a minute with a token, over a moving minute: in turn, a second apart, and a minute's pause
  // when what is left runs low. A wait past three seconds is no answer now, rather than a screen
  // kept waiting
  discogs: { defaultMs: 60_000, waitMaxMs: 3_000, atOnce: 1, spacingMs: 1_100, low: 5 },
};

/** The longest pause kept, whatever a refusal names. */
export const PAUSE_MAX_MS = 60 * 60_000;

/** The Cover Art Archive's address (the harness points it at a local stand-in). */
export const CAA = process.env["TASTYTUNES_CAA_URL"] ?? "https://coverartarchive.org";
const ARCHIVE_ORIGIN = new URL(CAA).origin;
/** Commons' address (the harness points it at a local stand-in): its pictures are under Wikimedia's
 *  limits too. */
const COMMONS_ORIGIN = new URL(
  process.env["TASTYTUNES_COMMONS_URL"] ?? "https://commons.wikimedia.org",
).origin;

/** The rules a service's request goes by, or null for one with a pace of its own (MusicBrainz) or
 *  none (this computer's network). */
export function groupOf(service: ServiceId, url: string): ServiceGroup | null {
  switch (service) {
    case "wikidata":
      return kindOf(url) === "query" ? "wdqs" : "wikimedia";
    case "wikipedia":
    case "commons":
      return "wikimedia";
    case "caa":
    case "listenbrainz":
    case "lrclib":
    case "fanart":
    case "radio-browser":
    case "github":
    case "discogs":
      return service;
    default:
      return null;
  }
}

/** The rules a picture's address goes by, by its host: the archive's; Wikimedia's for its picture
 *  hosts, which share one limit with its articles and entries (0.18.0: a refused face had been asked
 *  again at once, twice); or none. */
export const groupOfPicture = (url: URL): ServiceGroup | null =>
  url.origin === ARCHIVE_ORIGIN || /(^|\.)archive\.org$/.test(url.hostname)
    ? "caa"
    : url.origin === COMMONS_ORIGIN || /(^|\.)wikimedia\.org$/.test(url.hostname)
      ? "wikimedia"
      : null;

function kindOf(url: string): Kind | "query" {
  const path = URL.canParse(url) ? new URL(url).pathname : "";
  return path === "/sparql" ? "query" : path === "/w/api.php" ? "action" : "other";
}

/** The time by a clock that only goes forward: the computer's own set back would hold a service
 *  unasked until it caught up. */
const clock = (): number => performance.now();
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface Waiting {
  kind: Kind;
  go: () => void;
}
interface State {
  /** When it may be asked again, and when it was last asked (`clock`). */
  notBefore: number;
  askedAt: number;
  out: Record<Kind, number>;
  line: Waiting[];
}
const states = new Map<ServiceGroup, State>();
function stateOf(group: ServiceGroup): State {
  let s = states.get(group);
  if (!s) {
    s = {
      notBefore: -Infinity,
      askedAt: -Infinity,
      out: { picture: 0, action: 0, other: 0 },
      line: [],
    };
    states.set(group, s);
  }
  return s;
}

/** Whether one more request of a kind may go out beside those that are. */
function hasRoom(group: ServiceGroup, kind: Kind): boolean {
  const { atOnce = Infinity, atOnceOf = {} } = RULES[group];
  const { out } = stateOf(group);
  return out.picture + out.action + out.other < atOnce && out[kind] < (atOnceOf[kind] ?? Infinity);
}

/** The next in line there is room for: words before pictures, in the order asked; of pictures the
 *  newest, since what a screen draws now goes ahead of what it asked for and has since left. */
function nextIn(group: ServiceGroup): Waiting | undefined {
  const { line } = stateOf(group);
  const free = line.filter((w) => hasRoom(group, w.kind));
  const next = free.find((w) => w.kind !== "picture") ?? free.at(-1);
  if (next) line.splice(line.indexOf(next), 1);
  return next;
}

/** One ask in its service's turn, held until its answer has been read: no more at once than the
 *  service allows. */
export async function inTurn<T>(
  group: ServiceGroup | null,
  kind: Kind,
  run: () => Promise<T>,
): Promise<T> {
  if (!group) return run();
  const s = stateOf(group);
  if (hasRoom(group, kind)) s.out[kind]++;
  else await new Promise<void>((go) => s.line.push({ kind, go }));
  try {
    return await run();
  } finally {
    s.out[kind]--;
    // its place is taken for the next one before that one runs, so no other slips in between
    for (let next = nextIn(group); next; next = nextIn(group)) {
      s.out[next.kind]++;
      next.go();
    }
  }
}

/** A Retry-After header in milliseconds: seconds, or an HTTP date; null when it says neither. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  const s = header?.trim() ?? "";
  if (/^\d+$/.test(s)) return Number(s) * 1000;
  const at = s ? Date.parse(s) : NaN;
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

const seconds = (header: string | null): number | null =>
  header !== null && /^\d+$/.test(header.trim()) ? Number(header) : null;

/** How long an answer says to keep away: its Retry-After, else when its count of requests starts
 *  over (in seconds, or as a time); null when it says neither. */
function pauseNamed(h: Headers): number | null {
  const after = retryAfterMs(h.get("retry-after"));
  if (after !== null) return after;
  const inSecs = seconds(h.get("x-ratelimit-reset-in"));
  if (inSecs !== null) return inSecs * 1000;
  const at = seconds(h.get("x-ratelimit-reset"));
  return at === null ? null : Math.max(0, at * 1000 - Date.now());
}

/** How many requests are left by the service's own count; null when it keeps none. */
const requestsLeft = (h: Headers): number | null =>
  seconds(h.get("x-ratelimit-remaining") ?? h.get("x-discogs-ratelimit-remaining"));

const refuses = (res: Response): boolean =>
  res.status === 429 ||
  res.status === 503 ||
  // GitHub's word for a limit reached; any other 403 is about the request
  (res.status === 403 && (res.headers.has("retry-after") || requestsLeft(res.headers) === 0));

/** Keeps the service unasked for a time from now, never less than it already was. */
function keepAway(group: ServiceGroup, ms: number): void {
  const s = stateOf(group);
  s.notBefore = Math.max(s.notBefore, clock() + Math.min(ms, PAUSE_MAX_MS));
}

/**
 * One request under its group's rules (none for a null group): sent once a pause already noted is
 * waited out and the last request is far enough behind, and asked again after a refusal's own pause,
 * `tries` times in all, while each wait fits (`waitMs`, read before each wait: what is left of the
 * request's own time). A 503 that names no time is a service in trouble: it is left alone a while,
 * and that is this request's answer. Null when a pause was too far off to wait for, nothing sent;
 * else the last answer, which may be the refusal.
 */
export async function askPaused(
  group: ServiceGroup | null,
  send: () => Promise<Response>,
  opts: { tries?: number; waitMs?: () => number } = {},
): Promise<Response | null> {
  if (!group) return send();
  const rules = RULES[group];
  const s = stateOf(group);
  const mayWait = (): number => Math.min(rules.waitMaxMs, opts.waitMs?.() ?? Infinity);
  const tries = opts.tries ?? 2;
  for (let n = 1; ; n++) {
    for (;;) {
      const now = clock();
      if (s.notBefore - now > mayWait()) return null;
      const wait = Math.max(s.notBefore, s.askedAt + (rules.spacingMs ?? 0)) - now;
      if (wait <= 0) break;
      await sleep(wait);
    }
    s.askedAt = clock();
    const res = await send();
    const named = pauseNamed(res.headers);
    if (!refuses(res)) {
      const left = requestsLeft(res.headers);
      if (left !== null && left < (rules.low ?? 0)) keepAway(group, named ?? rules.defaultMs);
      return res;
    }
    const pause = (named ?? rules.defaultMs) * (1 + Math.random() * (rules.jitter ?? 0));
    keepAway(group, pause);
    if (n >= tries || pause > mayWait() || (res.status === 503 && named === null)) return res;
    // the refusal's page unread, its connection let go
    await res.body?.cancel().catch(() => undefined);
  }
}

/**
 * A request to a service on the internet, in its turn and under its rules, its answer read by
 * `read` before the next takes its place. `init` is made as it is sent, so its own time starts then,
 * not while it waits. Null when the service asked for a pause too long to wait out: nothing sent.
 */
export function askService<T>(
  service: ServiceId,
  url: string,
  init: () => RequestInit,
  read: (res: Response) => T | Promise<T>,
): Promise<T | null> {
  const group = groupOf(service, url);
  const kind = kindOf(url);
  return inTurn(group, kind === "query" ? "other" : kind, async () => {
    const res = await askPaused(group, () => loggedFetch(service, url, init()));
    return res && read(res);
  });
}

/** A request to the Cover Art Archive (its pictures and its listings). Null when the pause it asked
 *  for was too far off to wait for. */
export const archiveFetch = (url: string, init: RequestInit): Promise<Response | null> =>
  askService(
    "caa",
    url,
    () => init,
    (res) => res,
  );
