import { isRecord } from "@shared/guards";
import { mbidOf } from "@shared/mbid";
import { devOverride } from "../app/devOverride";
import { getSecret } from "../data/secrets";
import { askService } from "./askService";
import { getJson, type Fetched } from "./mb";

/** ListenBrainz's service: the scrobbles, and how known an artist is. TASTYTUNES_LB_URL lets the
 *  test harnesses point both at a local server. */
export const LB = devOverride("TASTYTUNES_LB_URL") ?? "https://api.listenbrainz.org";

/** Tells ListenBrainz something of the listener's own (a listen, a heart), with their token; null
 *  when there is no token to send it with (one this system could not decrypt counts as none, and
 *  reads as unsaved from then on), it couldn't be reached, or it asked for a pause. */
export async function postWithToken(path: string, body: unknown): Promise<Response | null> {
  const token = await getSecret("lbToken");
  if (!token) return null;
  try {
    return await askService(
      "listenbrainz",
      `${LB}${path}`,
      () => ({
        method: "POST",
        headers: { authorization: `Token ${token}`, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      }),
      (res) => res,
    );
  } catch {
    return null;
  }
}

/** Whether a no is to what was sent, which asking again won't change; one to the account (a token no
 *  longer good, an email not verified) may yet be put right, and a busy server answers later. */
export const refusedForGood = (status: number | undefined): boolean =>
  status != null && status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status);

/** What ListenBrainz couldn't be told of is tried again this long after. */
export const TELL_AGAIN_MS = 10 * 60 * 1000;

/** The most artists one ask names. */
const LISTENERS_PER_ASK = 500;

/** The answer's listeners by MusicBrainz id: an array of artists, each with how many people have
 *  played them (null for one no one has). */
export function listenersIn(body: unknown): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of Array.isArray(body) ? body : []) {
    if (!isRecord(r)) continue;
    const mbid = mbidOf(r.artist_mbid);
    if (mbid && typeof r.total_user_count === "number") out.set(mbid, r.total_user_count);
  }
  return out;
}

/**
 * HOW KNOWN ARTISTS ARE (0.19.0): how many of ListenBrainz's listeners have played each, by their
 * MusicBrainz ids, in one request, so a long list of artists (everyone who covered a song) opens on
 * the ones a person is likely to know. No key and no account, only the ids sent. Null when it didn't
 * answer: the asker keeps its own order.
 */
export async function listenersOf(
  mbids: readonly string[],
  ask: (url: string, body: unknown) => Promise<Fetched> = (url, body) =>
    getJson("listenbrainz", url, body),
): Promise<Map<string, number> | null> {
  const ids = [...new Set(mbids)].slice(0, LISTENERS_PER_ASK);
  if (ids.length === 0) return new Map();
  const got = await ask(`${LB}/1/popularity/artist`, { artist_mbids: ids });
  return got.kind === "ok" ? listenersIn(got.body) : null;
}

/** A list with its best known artists first; as it was where ListenBrainz didn't say, or says the
 *  same of two. */
export async function bestKnownFirst<T extends { mbid: string }>(
  list: readonly T[],
  listeners: (mbids: readonly string[]) => Promise<Map<string, number> | null> = listenersOf,
): Promise<T[]> {
  if (list.length < 2) return [...list];
  const n = await listeners(list.map((a) => a.mbid));
  return n ? [...list].sort((a, b) => (n.get(b.mbid) ?? 0) - (n.get(a.mbid) ?? 0)) : [...list];
}
