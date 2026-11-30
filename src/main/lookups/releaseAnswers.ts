import { join } from "node:path";
import { app } from "electron";
import { EntryStore } from "./entryStore";
import { registerCache } from "./diskCache";
import { MB, mbFetch } from "./mb";
import { RELEASE_INC, releaseTracks, type MbReleaseAnswer } from "./releaseMatch";

/**
 * A MATCHED RELEASE'S WHOLE ANSWER (0.18.0, Liner Notes step 1): the one request a release is asked
 * with (releaseMatch RELEASE_INC) as MusicBrainz answered it, kept by the release's id, each in its
 * own gzipped file (about 200 KB of JSON a release, a tenth of that kept). Kept apart from the
 * match (data/albumMatches) because it can always be asked again by its id: a later version that
 * reads more of it asks again, and nothing is ever matched twice. Only a matched release's answer
 * is kept; a candidate that didn't agree is read and let go.
 */
/** The most answers kept: a library of more albums than this asks again by id for the oldest. */
const RELEASES_MAX = 5000;

const store = new EntryStore<MbReleaseAnswer, { tracks: number; title: string }>({
  dir: () => join(app.getPath("userData"), "cache"),
  name: "releases",
  cap: RELEASES_MAX,
  gzip: true,
  summarize: (r) => ({ tracks: releaseTracks(r).length, title: r.title ?? "" }),
});
registerCache(store);

/** The release request for an id. */
export const releaseUrl = (id: string): string =>
  `${MB}/ws/2/release/${encodeURIComponent(id)}?inc=${RELEASE_INC}&fmt=json`;

/** A kept release's answer, asking nothing; null when it isn't kept. */
export function keptRelease(id: string): MbReleaseAnswer | null {
  return store.get(id);
}

/** Whether the store has room for the quiet pass's next answers (lookups/albumMatchPass): it
 *  stops short of the cap, so a very large library never pushes out its own answers, and leaves
 *  the rest for the albums someone opens. */
export function releasesHaveRoom(): boolean {
  return store.stats().entries < RELEASES_MAX * 0.9;
}

/** Keeps a matched release's answer. */
export function keepRelease(answer: MbReleaseAnswer): void {
  store.set(answer.id, answer);
}

/**
 * A release's answer: the kept one, else asked (on the urgent lane when someone is looking);
 * `fresh` asks whatever is kept (a look asked again). null when MusicBrainz knows no such
 * release; undefined when it didn't answer (asked again later). An answer asked here is not
 * kept: whoever takes it keeps it.
 */
export async function releaseAnswer(
  id: string,
  urgent: boolean,
  ask: (url: string, urgent: boolean) => ReturnType<typeof mbFetch> = mbFetch,
  fresh = false,
): Promise<MbReleaseAnswer | null | undefined> {
  const kept = fresh ? null : store.get(id);
  if (kept) return kept;
  const got = await ask(releaseUrl(id), urgent);
  if (got.kind === "missing") return null;
  if (got.kind !== "ok") return undefined;
  const body = got.body as MbReleaseAnswer;
  return body?.id ? body : null;
}
