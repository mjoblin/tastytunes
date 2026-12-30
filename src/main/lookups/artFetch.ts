import { knownServerHost, serversListed } from "../media/upnpBrowser";
import { loggedFetch, USER_AGENT } from "../netlog";
import { allowed, localOnly, streamerCommand } from "./fetchGuard";
import { askPaused, groupOfPicture, inTurn } from "./askService";
import { ART_MAX_BYTES } from "@shared/artUrl";
import { mediaType } from "@shared/keys";
import { pictureType } from "@shared/pictureType";

/**
 * A PICTURE, AND ONLY A PICTURE, FROM WHERE A PICTURE CAN COME (0.10.0). The renderer asks
 * main for album art as a data URL (the scenes' palette, the deck scenes' covers), and main
 * used to fetch any http(s) URL and hand back whatever came, which let a page that was not
 * the app's read anything on the network through it.
 * Now a URL on a private or loopback address is fetched only when it is the streamer's or
 * a media server's the app knows (lookups/fetchGuard); an address on the internet is
 * fetched as before. A redirect is followed by hand so every hop is checked, the answer
 * must be a picture (by its type, or by its first bytes when a server calls it
 * octet-stream), and it is refused past the size limit before it is all read. No hop is ever a
 * StreamMagic command, on the streamer's own trusted host least of all: a GET there acts, and a
 * picture's address can come from outside (a server's answer, a redirect).
 * ONE HOME FOR EVERY PICTURE FETCH: the thumbnails behind the tt-art scheme fetched their
 * origin with a bare fetch, any URL, uncapped, and stored whatever came; they now come
 * through fetchPicture too, with their own limits.
 */

/** The hosts on the local network a picture may come from: the streamer, and the media
 *  servers the app knows. */
export function artHostTrust(streamer: string | null): (hostname: string) => boolean {
  let own: string | null = null;
  try {
    own = streamer ? new URL(`http://${streamer}`).hostname.replace(/^\[|\]$/g, "") : null;
  } catch {
    own = null;
  }
  return (hostname) => (own != null && hostname === own) || knownServerHost(hostname);
}

/** The hosts the picture at `raw` may come from (artHostTrust), asked once the app can say: a host on
 *  the local network it doesn't know yet waits for the streamer's server listing in flight, however
 *  long that takes, as a cover drawn in the app's first seconds is on a server not yet listed. */
export async function artTrustFor(
  raw: string,
  streamer: () => string | null,
): Promise<(hostname: string) => boolean> {
  const host = URL.canParse(raw) ? new URL(raw).hostname.replace(/^\[|\]$/g, "") : null;
  if (host != null && localOnly(host) && !artHostTrust(streamer())(host)) await serversListed();
  return artHostTrust(streamer());
}

const MAX_REDIRECTS = 3;

/**
 * A PICTURE THAT ISN'T THERE IS REMEMBERED A WHILE (0.18.0): an internet address that answered "not
 * there" (404, 410) is answered so again for MISS_MS without asking. A second screen asks a failed
 * picture twice more (lib/artRetry: a failure for a moment can work on a second try), and a page
 * can't tell a moment's failure from a cover the Cover Art Archive doesn't have: a discography of a
 * dozen such albums sent thirty-six asks where it sent twelve, each time the row was drawn. A
 * failure (a timeout, a 5xx, no answer) is never remembered, and neither is the local network,
 * where the streamer's drive renumbers its pictures across a standby and an address comes back.
 */
const MISS_MS = 10 * 60 * 1000;
const MISS_MAX = 2000;
const misses = new Map<string, number>();
function missedRecently(raw: string): boolean {
  const at = misses.get(raw);
  if (at == null) return false;
  if (Date.now() - at <= MISS_MS) return true;
  misses.delete(raw);
  return false;
}
function noteMiss(raw: string): void {
  misses.delete(raw);
  misses.set(raw, Date.now());
  while (misses.size > MISS_MAX) misses.delete(misses.keys().next().value!);
}

/** WHY A PICTURE DIDN'T COME (0.18.0): the last failure of each address, kept a while, so the display
 *  server can say in its log what became of a page's pictures: "not there" (the archive's answer,
 *  remembered as a miss) apart from a failure and its kind. Bounded, the oldest let go. A server's
 *  own answer names the host that gave it (the hop's, past any redirect), so the log says whether
 *  the streamer or a service answered. */
export type PictureMiss =
  | "not there"
  | "refused"
  | "out of time"
  | "unreachable"
  | "not allowed"
  | "not a picture"
  | "too big"
  | `answered ${number} by ${string}`
  | "other";
const FAILURES_MAX = 500;
const failures = new Map<string, PictureMiss>();
function noteFailure(raw: string, kind: PictureMiss): null {
  failures.delete(raw);
  failures.set(raw, kind);
  while (failures.size > FAILURES_MAX) failures.delete(failures.keys().next().value!);
  return null;
}

/** Why the picture at `raw` didn't come the last time it was asked, or null when nothing failed. */
export function whyMissing(raw: string): PictureMiss | null {
  return missedRecently(raw) ? "not there" : (failures.get(raw) ?? null);
}

export interface PictureLimits {
  maxBytes: number;
  timeoutMs: number;
  /** Shown in the requests console (the renderer's own asks); the thumbnail cache's origin
   *  fetches on the local network are not, or a first browse would fill it. A hop to the
   *  internet always is. */
  logged: boolean;
  /** Nothing on screen waits for it, so a held cover the streamer is refusing gets all the time
   *  given (holdPicture). */
  patient?: boolean;
}

type Picture = {
  bytes: Buffer;
  type: string;
  /** How long the picture may be shown without asking for it again, by its server's own word
   *  (keepMs); none from the local network. */
  keepMs?: number;
};

/** The longest a picture is kept on its server's word, whatever it says. */
const KEEP_MAX_MS = 30 * 24 * 60 * 60 * 1000;

/** How long an answer may be reused without asking again, as a browser reads its headers: never when
 *  it says so, else for its max-age, else until it expires, else a tenth of its age when last
 *  changed. */
export function keepMs(headers: Headers, now = Date.now()): number {
  const bounded = (ms: number): number =>
    Number.isFinite(ms) ? Math.min(KEEP_MAX_MS, Math.max(0, ms)) : 0;
  const control = (headers.get("cache-control") ?? "").toLowerCase();
  if (/no-store|no-cache/.test(control)) return 0;
  const age = /(?:^|[\s,])max-age="?(\d+)/.exec(control);
  if (age) return bounded(Number(age[1]) * 1000);
  const expires = headers.get("expires");
  if (expires != null) return bounded(Date.parse(expires) - now);
  const changed = headers.get("last-modified");
  return changed != null ? bounded((now - Date.parse(changed)) / 10) : 0;
}

/** A release's scan at its reading size, by its address (lookups/releaseArt's `url`): not its 250 px
 *  thumbnail, nor a cover by its release group. */
const ARCHIVE_SCAN = /\/release\/[0-9a-f-]{36}\/\d+(?:-(?:500|1200|large))?\.\w+$/i;
/** How long a scan may take: the archive can be ten seconds and more before it sends the first
 *  byte, and someone is looking at the page it goes on. */
const SCAN_TIME_MS = 30_000;

/** How long the picture at `raw` may take: `usual`, but for a scan from the archive. */
export function pictureTimeMs(raw: string, usual: number): number {
  const url = URL.canParse(raw) ? new URL(raw) : null;
  return url && groupOfPicture(url) === "caa" && ARCHIVE_SCAN.test(url.pathname)
    ? SCAN_TIME_MS
    : usual;
}

/**
 * A STREAMER'S PASSING COVER, ASKED FOR ONCE AND HELD (0.18.0): an AirPlay or cast track's cover
 * comes from an address the streamer serves for that track only (lookups/recentArt), and its small
 * server answers it unreliably. It answers 500 for the cover being left while a track changes (the
 * first frame of a new track still names it), then 400 once it is retired, and for stretches of a
 * session it answers 500 to most asks for the current cover too, while an ask a moment later gets
 * it. Every surface used to ask on its own (the window's thumbnails, the macOS tile, each second
 * screen's cover, the log's copy a second on), and a second screen that lost showed no cover for
 * the track. So main asks once, the moment the address arrives (holdPicture, from the device
 * manager), and again a few times a beat apart while the server answers with an error rather
 * than "gone" (HOLD_RETRY_MS); every fetchPicture of a held address waits on that one answer
 * instead of asking the streamer. The last HELD_MAX are kept: a page opened mid-track, and an ask
 * for the cover being left while the track changes, are answered from them.
 *
 * A SCREEN WAITS A MOMENT, NOT THE WHOLE TWENTY SECONDS (0.19.0): once the streamer has refused a
 * cover for HOLD_WAIT_MS, whoever would show it is told it isn't here, and shows the next best (a
 * copy, the album's from the archive: lookups/passingCover) while the asks go on; it showed
 * nothing until they were spent. The app's own copy of the cover waits them out (`patient`), and
 * its landing tells every screen, so the streamer's picture still wins.
 */
const HELD_MAX = 4;
/** When a held ask that failed is made again: about twenty seconds in all. */
export const HOLD_RETRY_MS = [700, 1_500, 2_500, 4_000, 5_000, 6_000] as const;
/** How long after its first refusal a held cover is waited for by whoever would show it. */
export const HOLD_WAIT_MS = 3_000;
const HOLD_LIMITS: PictureLimits = { maxBytes: ART_MAX_BYTES, timeoutMs: 8_000, logged: false };
interface Held {
  answer: Promise<Picture | null>;
  /** Settles HOLD_WAIT_MS after the streamer first refused it; never while it hasn't. */
  refused: Promise<null>;
}
const held = new Map<string, Held>();

/** Ask for a passing cover now and hold the answer for every later fetchPicture of `raw`. */
export function holdPicture(raw: string, trusted: (hostname: string) => boolean): void {
  const have = held.get(raw);
  if (have) {
    held.delete(raw);
    held.set(raw, have);
    return;
  }
  let refuse = (): void => {};
  const refused = new Promise<null>((r) => {
    refuse = () => void setTimeout(() => r(null), HOLD_WAIT_MS).unref?.();
  });
  const ask = async (): Promise<Picture | null> => {
    for (let n = 0; ; n++) {
      const got = await fetchOnce(raw, trusted, HOLD_LIMITS).catch(() => null);
      if (got) return got;
      // a retired address (400, 404) never comes back; an error or no answer may, a beat on
      const why = failures.get(raw) ?? "";
      if (n >= HOLD_RETRY_MS.length || /^(answered 4\d\d|not there|not allowed)/.test(why))
        return null;
      if (n === 0) refuse();
      await new Promise((r) => setTimeout(r, HOLD_RETRY_MS[n]).unref?.());
    }
  };
  const answer: Promise<Picture | null> = ask().then((got) => {
    // a hold that came to nothing lets go, so the address is asked as any other
    if (!got && held.get(raw)?.answer === answer) held.delete(raw);
    return got;
  });
  held.set(raw, { answer, refused });
  while (held.size > HELD_MAX) held.delete(held.keys().next().value!);
}

/** The held answer, or null once `ms` has passed without one or, to whoever isn't patient, once the
 *  streamer has refused it a while. */
function heldWithin(hold: Held, ms: number, patient: boolean): Promise<Picture | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((r) => {
    timer = setTimeout(() => r(null), ms);
    timer.unref?.();
  });
  return Promise.race([hold.answer, late, ...(patient ? [] : [hold.refused])]).finally(() =>
    clearTimeout(timer),
  );
}

/** A picture from `raw`, checked at every hop, capped, and typed; null for anything else. A held
 *  passing cover (holdPicture) is the held answer, never a second ask of the streamer. */
export async function fetchPicture(
  raw: string,
  trusted: (hostname: string) => boolean,
  limits: PictureLimits,
): Promise<Picture | null> {
  const hold = held.get(raw);
  if (hold) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return null;
    }
    if (!(await allowed(url, trusted))) return noteFailure(raw, "not allowed");
    const got = await heldWithin(hold, limits.timeoutMs, limits.patient === true);
    if (got && got.bytes.length > limits.maxBytes) return noteFailure(raw, "too big");
    if (got || held.get(raw) === hold) return got;
    // the hold came to nothing and let go: asked as any other
  }
  return fetchOnce(raw, trusted, limits);
}

/** One picture fetch, as fetchPicture's callers knew it before a cover could be held. */
async function fetchOnce(
  raw: string,
  trusted: (hostname: string) => boolean,
  limits: PictureLimits,
): Promise<Picture | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  // an internet address that said "not there" a moment ago says so again, unasked
  if (missedRecently(raw)) return null;
  // the internet only: not a local address, and not a host the caller trusts as the streamer's or
  // a media server's (a dotted local name, a .lan or a router's own domain, isn't a local address)
  const outside = !localOnly(url.hostname) && !trusted(url.hostname);
  const miss = (kind: PictureMiss): null => noteFailure(raw, kind);
  try {
    const got = await fetchHops(raw, url, trusted, limits, outside, miss);
    // a picture that came forgets an earlier failure
    if (got) failures.delete(raw);
    return got;
  } catch (e) {
    const name = (e as Error)?.name;
    miss(name === "TimeoutError" || name === "AbortError" ? "out of time" : "unreachable");
    throw e;
  }
}

/**
 * One request, asked again when its connection wasn't made in time: fetch gives a connection ten
 * seconds, its secure handshake included, however long the request itself may take, and the
 * archive's handshake alone can pass that. Until the picture's own time is up, so a picture given
 * less than ten seconds is never asked for twice.
 */
async function connected(send: () => Promise<Response>, signal: AbortSignal): Promise<Response> {
  for (;;) {
    try {
      return await send();
    } catch (e) {
      const cause = (e as { cause?: { code?: string } } | null)?.cause;
      if (cause?.code !== "UND_ERR_CONNECT_TIMEOUT" || signal.aborted) throw e;
    }
  }
}

/** The hops of one picture fetch (fetchPicture), each failure said by its kind (`miss`). A hop to the
 *  Cover Art Archive or to Wikimedia goes under its rules (lookups/askService): a row of covers is a
 *  burst the archive refuses in part with a 429, which waited out is a picture, and read as "not
 *  there" was a plain disc until the row was drawn again. */
async function fetchHops(
  raw: string,
  start: URL,
  trusted: (hostname: string) => boolean,
  limits: PictureLimits,
  outside: boolean,
  miss: (kind: PictureMiss) => null,
): Promise<Picture | null> {
  let url = start;
  // a redirect that isn't a lasting one can lead elsewhere the next time, so what it led to isn't
  // kept under the first address (the archive's always leads to the same picture)
  let lasting = true;
  // the picture's own time, across its hops: a wait for its turn is not counted
  let left = limits.timeoutMs;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (streamerCommand(url) || !(await allowed(url, trusted))) return miss("not allowed");
    const here = url;
    const group = groupOfPicture(here);
    const got = await inTurn(group, "picture", async () => {
      const began = Date.now();
      try {
        return await oneHop(raw, here, group, left, limits, outside, miss);
      } finally {
        left = Math.max(0, left - (Date.now() - began));
      }
    });
    if (!got || !("to" in got))
      return got && { ...got, keepMs: outside && lasting ? got.keepMs : 0 };
    url = new URL(got.to, here);
    if (!got.lasting && groupOfPicture(start) !== "caa") lasting = false;
  }
  return miss("other");
}

/** One hop: the picture, where it sends us, or null for a failure (said by `miss`). */
async function oneHop(
  raw: string,
  here: URL,
  group: ReturnType<typeof groupOfPicture>,
  timeMs: number,
  limits: PictureLimits,
  outside: boolean,
  miss: (kind: PictureMiss) => null,
): Promise<Picture | { to: string; lasting: boolean } | null> {
  const signal = AbortSignal.timeout(timeMs);
  const deadline = Date.now() + timeMs;
  // the app's own User-Agent, as every lookup sends: Wikimedia refuses a generic one, and a
  // media server is none the worse for it
  const headers = { "User-Agent": USER_AGENT };
  const init: RequestInit = { signal, redirect: "manual", headers };
  // a hop that leaves the local network is always logged: the requests console lists every
  // request to the internet (0.16.0 left the thumbnail cache's origin fetches out of it)
  const res = await askPaused(
    group,
    () =>
      connected(
        () =>
          limits.logged || !localOnly(here.hostname)
            ? loggedFetch("art", here.href, init)
            : fetch(here, init),
        signal,
      ),
    // a wait leaves a second of the fetch's own time for the picture itself
    { waitMs: () => deadline - Date.now() - 1_000 },
  );
  if (!res) return miss("refused");
  if (res.status >= 300 && res.status < 400) {
    const to = res.headers.get("location");
    return to ? { to, lasting: res.status === 301 || res.status === 308 } : miss("other");
  }
  if (!res.ok || !res.body) {
    if (res.status === 404 || res.status === 410) {
      if (outside) noteMiss(raw);
      return miss("not there");
    }
    return miss(
      res.status === 429 || res.status === 503
        ? "refused"
        : `answered ${res.status} by ${here.hostname}`,
    );
  }
  const length = Number(res.headers.get("content-length") ?? 0);
  if (length > limits.maxBytes) return miss("too big");
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = res.body.getReader();
  for (;;) {
    // a fetch body's chunks are bytes; node's typings leave the stream's element untyped
    const { done, value } = (await reader.read()) as { done: boolean; value?: Uint8Array };
    if (done || !value) break;
    total += value.byteLength;
    if (total > limits.maxBytes) {
      await reader.cancel();
      return miss("too big");
    }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks);
  const declared = mediaType(res.headers.get("content-type"));
  // the type as sent when it names a kind; else ("image/*", none at all) what the bytes say
  const named = /^image\/[\w.+-]+$/.test(declared);
  const said = declared.startsWith("image/") ? declared : null;
  const type = named ? declared : (pictureType(bytes) ?? said);
  if (!type) return miss("not a picture");
  return { bytes, type, keepMs: keepMs(res.headers) };
}

/** The renderer's ask: a picture as a data URL, quick, a scan given its own time. */
export async function fetchArtDataUrl(
  raw: string,
  trusted: (hostname: string) => boolean,
): Promise<{ dataUrl: string } | null> {
  const got = await fetchPicture(raw, trusted, {
    maxBytes: ART_MAX_BYTES,
    timeoutMs: pictureTimeMs(raw, 5000),
    logged: true,
  });
  return got ? { dataUrl: `data:${got.type};base64,${got.bytes.toString("base64")}` } : null;
}
