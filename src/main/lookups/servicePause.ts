import type { ServiceId } from "@shared/services";
import { loggedFetch } from "../netlog";

/**
 * A SERVICE'S PAUSE: a service over its limit answers 429 with a Retry-After, and until that time
 * nothing more is sent to it. A request asked within a short wait of the pause's end waits it out;
 * one asked further off answers as a failure, which no lookup keeps, so the next look asks again.
 * The refused request is asked again after the pause, while the wait fits its own time. One home
 * for every service that answers so (Wikimedia's was mb's getJson's own until 0.18.0).
 *
 * - WIKIMEDIA (0.17.0-rc.5): Wikipedia, Wikidata and Commons allow a client that names itself, as
 *   USER_AGENT does, 200 requests a minute and three at once; one pause for the three.
 * - THE COVER ART ARCHIVE (0.18.0): its gateway refuses a burst of covers with a 429 and
 *   "Retry-After: 2" (measured: one ask in thirteen refused one at a time, one in six at six at
 *   once), and an artist's row of covers is such a burst. A refusal read as "no picture" left a
 *   cover a plain disc until the row was drawn again; now the row's other asks wait the two
 *   seconds out with it, and the refused one is asked again.
 */
export type PauseGroup = "wikimedia" | "caa";

interface PauseRule {
  /** The pause when a 429 names none. */
  defaultMs: number;
  /** The longest pause honoured. */
  maxMs: number;
  /** The longest a request waits through rather than failing. */
  waitMaxMs: number;
}

const RULES: Record<PauseGroup, PauseRule> = {
  wikimedia: { defaultMs: 5_000, maxMs: 5 * 60_000, waitMaxMs: 10_000 },
  caa: { defaultMs: 2_000, maxMs: 60_000, waitMaxMs: 10_000 },
};

/** The Cover Art Archive's address (the harness points it at a local stand-in). */
export const CAA = process.env["TASTYTUNES_CAA_URL"] ?? "https://coverartarchive.org";
const ARCHIVE_ORIGIN = new URL(CAA).origin;

/** When each group may be asked again (ms since the epoch). */
const notBefore = new Map<PauseGroup, number>();
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** The pause a service's requests keep, or null for none. */
export function pauseOfService(service: ServiceId): PauseGroup | null {
  if (service === "wikipedia" || service === "wikidata" || service === "commons")
    return "wikimedia";
  return service === "caa" ? "caa" : null;
}

/** Commons' address (the harness points it at a local stand-in): its pictures keep Wikimedia's
 *  pause too. */
const COMMONS_ORIGIN = new URL(
  process.env["TASTYTUNES_COMMONS_URL"] ?? "https://commons.wikimedia.org",
).origin;

/** The pause a request to this address keeps, by its host: the archive's; Wikimedia's for its
 *  picture hosts, which share one limit with its articles and entries (0.18.0: a refused face had
 *  been asked again at once, twice); or none. */
export const pauseOfUrl = (url: URL): PauseGroup | null =>
  url.origin === ARCHIVE_ORIGIN
    ? "caa"
    : url.origin === COMMONS_ORIGIN || /(^|\.)wikimedia\.org$/.test(url.hostname)
      ? "wikimedia"
      : null;

/** A Retry-After header in milliseconds: seconds, or an HTTP date; null when it says neither. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  const s = header?.trim() ?? "";
  if (/^\d+$/.test(s)) return Number(s) * 1000;
  const at = s ? Date.parse(s) : NaN;
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

/** The longest a request of `group` may wait: the group's own, or less where its time is short. */
const waitAllowed = (group: PauseGroup, waitMs: number | undefined): number =>
  Math.min(RULES[group].waitMaxMs, waitMs ?? Infinity);

/**
 * One request under its group's pause (none for a null group): sent once a pause already noted is
 * waited out, and asked again after a 429's own pause (or a 503 naming one), `tries` times in all,
 * while each wait fits
 * (`waitMs`, read before each wait: what is left of the request's own time). Null when a pause was
 * too far off to wait for, nothing sent; else the last answer, which may be the 429.
 */
export async function askPaused(
  group: PauseGroup | null,
  send: () => Promise<Response>,
  opts: { tries?: number; waitMs?: () => number } = {},
): Promise<Response | null> {
  if (!group) return send();
  const tries = opts.tries ?? 2;
  for (let n = 1; ; n++) {
    const wait = (notBefore.get(group) ?? 0) - Date.now();
    if (wait > 0) {
      if (wait > waitAllowed(group, opts.waitMs?.())) return null;
      await sleep(wait);
    }
    const res = await send();
    // a 503 that names its pause is the same refusal, worded as MusicBrainz's own gate words it
    if (res.status !== 429 && !(res.status === 503 && res.headers.has("retry-after"))) return res;
    const rule = RULES[group];
    const pause = Math.min(
      retryAfterMs(res.headers.get("retry-after")) ?? rule.defaultMs,
      rule.maxMs,
    );
    notBefore.set(group, Math.max(notBefore.get(group) ?? 0, Date.now() + pause));
    if (n >= tries || pause > waitAllowed(group, opts.waitMs?.())) return res;
    // the refusal's page unread, its connection let go
    await res.body?.cancel().catch(() => undefined);
  }
}

/** A request to the Cover Art Archive (its pictures and its listings), under its pause. Null when
 *  the pause was too far off to wait for. */
export const archiveFetch = (url: string, init: RequestInit): Promise<Response | null> =>
  askPaused("caa", () => loggedFetch("caa", url, init));
