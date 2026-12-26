import { join } from "node:path";
import { app } from "electron";
import type { AlbumKind } from "@shared/model";
import { EntryStore } from "./entryStore";
import { registerCache } from "./diskCache";
import { MB, mbFetch } from "./mb";
import { RELEASE_INC, RELEASE_READ, releaseTracks, type MbReleaseAnswer } from "./releaseMatch";
import { matchOf, moveRelease, type MatchCopy } from "../data/albumMatches";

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

/** An artist of a release: their MusicBrainz id and name, and the name the release credits them
 *  under where that isn't theirs (an old record of someone who took another name since). */
export interface ReleaseArtist {
  id: string;
  name: string;
  as?: string;
}

/** What the store's index holds of each answer, read without opening its file: its track count,
 *  title, release group, artists and the album's kind by its group's secondary types (the group
 *  from 0.18.0's step 4, the artists and the kind from 0.20.0; a summary made before lacks them, and
 *  is remade from its file in the background the first time one is asked for). */
interface ReleaseSummary {
  tracks: number;
  title: string;
  group?: string | null;
  artists?: ReleaseArtist[];
  kind?: AlbumKind;
}

/** An album's kind by MusicBrainz's secondary types: none is a studio album, and live counts
 *  first (a live compilation is live), then a compilation, then a demo. */
export function albumKind(secondary: readonly string[] | null | undefined): AlbumKind {
  const types = (secondary ?? []).map((t) => t.toLowerCase());
  if (types.length === 0) return "studio";
  if (types.includes("live")) return "live";
  if (types.includes("compilation")) return "compilation";
  if (types.includes("demo")) return "demo";
  return "other";
}

/** Whose release an answer says it is. */
const artistsIn = (r: MbReleaseAnswer): ReleaseArtist[] =>
  (r["artist-credit"] ?? []).flatMap((c) => {
    const { id, name } = c.artist ?? {};
    if (!id || !name) return [];
    return [{ id, name, ...(c.name && c.name !== name ? { as: c.name } : {}) }];
  });

/** A summary made before the index held everything it does now. */
const summaryBehind = (s: ReleaseSummary): boolean =>
  s.group === undefined || s.artists === undefined || s.kind === undefined;

const store = new EntryStore<MbReleaseAnswer, ReleaseSummary>({
  dir: () => join(app.getPath("userData"), "cache"),
  name: "releases",
  cap: RELEASES_MAX,
  gzip: true,
  summarize: (r) => ({
    tracks: releaseTracks(r).length,
    title: r.title ?? "",
    group: r["release-group"]?.id ?? null,
    artists: artistsIn(r),
    kind: albumKind(r["release-group"]?.["secondary-types"]),
  }),
});
/** The last few answers read, parsed: opening the Album tab reads one release for its record,
 *  credits, places, versions and pressing at once, and each read was a file unzipped and parsed
 *  again. Read-only to every reader; set aside with the store. */
const RECENT_MAX = 4;
const recent = new Map<string, MbReleaseAnswer>();
registerCache({
  stats: () => store.stats(),
  clear: () => {
    recent.clear();
    store.clear();
  },
  flush: () => store.flush(),
});

/** The release request for an id. */
export const releaseUrl = (id: string): string =>
  `${MB}/ws/2/release/${encodeURIComponent(id)}?inc=${RELEASE_INC}&fmt=json`;

/** A kept release's answer, asking nothing; null when it isn't kept. */
export function keptRelease(id: string): MbReleaseAnswer | null {
  const held = recent.get(id);
  // still in the store (and its use counted, as a read from its file would be)
  if (held && store.summary(id) !== undefined) {
    recent.delete(id);
    recent.set(id, held);
    return held;
  }
  const answer = store.get(id);
  if (answer) {
    recent.set(id, answer);
    for (const old of recent.keys()) {
      if (recent.size <= RECENT_MAX) break;
      recent.delete(old);
    }
  } else recent.delete(id);
  return answer;
}

/** A kept release's answer for a sweep over every matched album (the credit index): read without
 *  counting a use, so the sweep never makes the whole store equally young. */
export function peekRelease(id: string): MbReleaseAnswer | null {
  return store.peek(id);
}

/** Whether the store has room for the quiet pass's next answers (lookups/albumMatchPass): it
 *  stops short of the cap, so a very large library never pushes out its own answers, and leaves
 *  the rest for the albums someone opens. */
export function releasesHaveRoom(): boolean {
  return store.stats().entries < RELEASES_MAX * 0.9;
}

/** A kept release's group, from the store's index (no answer opened); null when the release isn't
 *  kept. A summary made before the index held groups reads its answer once, and starts the
 *  background remaking of every such summary. */
export function keptGroupOf(id: string): string | null {
  const s = store.peekSummary(id);
  if (!s) return null;
  if (s.group !== undefined) return s.group;
  void summariesRead();
  return store.get(id)?.["release-group"]?.id ?? null;
}

/** A copy's matched release's group, asking nothing; null when it has no release (yet), or the
 *  release's answer isn't kept. */
export function matchedGroupOf(copy: MatchCopy): string | null {
  const release = matchOf(copy)?.release;
  return release ? keptGroupOf(release) : null;
}

/** A copy's matched release's kind of album, asking and opening nothing; null when it has no release
 *  (yet), its answer isn't kept, or its summary is from before the index held kinds (its remaking
 *  started here). */
export function matchedKindOf(copy: MatchCopy): AlbumKind | null {
  const release = matchOf(copy)?.release;
  const s = release ? store.peekSummary(release) : undefined;
  if (!s) return null;
  if (s.kind === undefined) void summariesRead();
  return s.kind ?? null;
}

/** Remakes the index's summaries made before it held everything it does now, a few files a tick;
 *  settled once they are (at once when none are behind). */
export const summariesRead = (): Promise<unknown> => store.refreshSummaries(summaryBehind);

/** A copy's matched release and whose it is, asking nothing; null when it has no release (yet), or
 *  the release's answer isn't kept. From the store's index alone: every artist in the library is
 *  asked about at once (artistPrefetch), and a file opened for each album held the app up. One whose
 *  summary is from before says nothing until it is remade, which this starts. */
export function matchedArtistsOf(
  copy: MatchCopy,
): { release: string; artists: ReleaseArtist[] } | null {
  const release = matchOf(copy)?.release;
  const s = release ? store.peekSummary(release) : undefined;
  if (!release || !s) return null;
  if (s.artists) return { release, artists: s.artists };
  void summariesRead();
  return null;
}

/** Whether a release's answer is kept, asking and opening nothing. */
export const releaseKept = (id: string): boolean => store.peekSummary(id) != null;

/** Who hears that a release's answer was kept (lookups/creditIndex: who is on the albums it is
 *  matched to). Whoever asked for it, however long after the match. */
const hearers: Array<(id: string) => void> = [];
export function onReleaseKept(hear: (id: string) => void): void {
  hearers.push(hear);
}

/** Who hears that a matched release was joined into another (lookups/creditIndex: the albums it
 *  holds by the one's id are the other's). */
const mergeHearers: Array<(was: string, now: string) => void> = [];
export function onReleaseMerged(hear: (was: string, now: string) => void): void {
  mergeHearers.push(hear);
}

/** Keeps a matched release's answer. */
export function keepRelease(answer: MbReleaseAnswer): void {
  recent.delete(answer.id);
  store.set(answer.id, answer);
  for (const hear of hearers) hear(answer.id);
}

/**
 * A release's answer: the kept one, else asked (on the urgent lane when someone is looking);
 * `fresh` asks whatever is kept, the gate's last minute included (a look asked again). null when MusicBrainz knows no such
 * release; undefined when it didn't answer (asked again later). An answer asked here is not
 * kept: whoever takes it keeps it.
 *
 * TWO RELEASES JOINED INTO ONE on MusicBrainz (0.20.0): the old id is answered with the one it went
 * into, under that one's id, where the answer is then kept. A match left on the old id never found
 * it, so its album showed no release's credits and was asked about at every launch: the matches
 * move to the id answered with.
 */
export async function releaseAnswer(
  id: string,
  urgent: boolean,
  ask: (url: string, urgent: boolean, fresh?: boolean) => ReturnType<typeof mbFetch> = mbFetch,
  fresh = false,
): Promise<MbReleaseAnswer | null | undefined> {
  const kept = fresh ? null : store.get(id);
  if (kept) return kept;
  const got = await ask(releaseUrl(id), urgent, fresh);
  if (got.kind === "missing") return null;
  if (got.kind !== "ok") return undefined;
  const body = got.body as MbReleaseAnswer;
  if (!body?.id) return null;
  if (body.id !== id && moveRelease(id, body.id))
    for (const hear of mergeHearers) hear(id, body.id);
  body.ttRead = RELEASE_READ;
  return body;
}

/** Whether a kept answer was asked for all a look now reads (RELEASE_READ). */
export const releaseReadNow = (answer: MbReleaseAnswer): boolean =>
  (answer.ttRead ?? 1) >= RELEASE_READ;
