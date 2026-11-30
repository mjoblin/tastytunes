import { join } from "node:path";
import { app } from "electron";
import { jsonFileStore } from "./jsonStore";

/**
 * EACH COPY'S RELEASE, KEPT FOR GOOD (0.18.0, Liner Notes step 1): which MusicBrainz release a copy
 * of an album is (by its copy key, shared/model/copies albumCopyOf), how it was found, and whether
 * a person chose it. Small, so it is one saved file, not a cache: a match is made once, and a
 * person's correction is never thrown away to make room. A choice is replaced only by another
 * choice, or cleared. A copy that no release agreed with is kept too ("none"), so it isn't asked
 * about again at every pass. The release's whole answer is kept apart (lookups/releaseAnswers):
 * it can always be asked again by its id. What 1.0 keeps (ops docs/promises.md): this file's
 * shape, read by every later version; an entry a later version writes that this one doesn't read
 * is carried through and written back as it was.
 */
export type MatchHow = "tags" | "isrc" | "barcode" | "catalog" | "tracklist" | "chosen" | "none";

export interface AlbumMatch {
  /** The MusicBrainz release's id; null when none agreed ("none"). */
  release: string | null;
  how: MatchHow;
  /** When it was made, in ms. */
  at: number;
  /** A person chose it: replaced only by another choice, or cleared. */
  chosen?: true;
}

const HOWS = new Set<MatchHow>([
  "tags",
  "isrc",
  "barcode",
  "catalog",
  "tracklist",
  "chosen",
  "none",
]);
const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function isAlbumMatch(v: unknown): v is AlbumMatch {
  if (!isRecord(v)) return false;
  const { release, how, at, chosen } = v;
  return (
    (release === null || (typeof release === "string" && MBID.test(release))) &&
    typeof how === "string" &&
    HOWS.has(how as MatchHow) &&
    typeof at === "number" &&
    (chosen === undefined || chosen === true) &&
    (how === "none") === (release === null)
  );
}

// a later version's entries this one doesn't read, by key: kept out of the app and written back
let carried: Record<string, unknown> = {};
let carriedNotes: string[] = [];

const store = jsonFileStore<Record<string, AlbumMatch>>({
  pathOf: () => join(app.getPath("userData"), "album-matches.json"),
  scope: "album-matches",
  said: "your albums' matches",
  encode: (next) => {
    const back = Object.fromEntries(Object.entries(carried).filter(([k]) => !(k in next)));
    return { ...back, ...next };
  },
  kept: () => carriedNotes,
  load: (parsed, setAside) => {
    carried = {};
    carriedNotes = [];
    const out: Record<string, AlbumMatch> = {};
    if (parsed === undefined) return out;
    if (!isRecord(parsed)) {
      setAside.push("the file wasn't a set of matches, so none were read");
      return out;
    }
    for (const [k, v] of Object.entries(parsed)) {
      if (isAlbumMatch(v)) out[k] = v;
      else if (isRecord(v)) {
        carried[k] = v;
        carriedNotes.push(`the match for "${k}" isn't one this version reads, kept as it was`);
      } else setAside.push(`the match for "${k}" isn't one this version reads, left out`);
    }
    return out;
  },
});

/** A copy's match, by its copy key; undefined when it has none yet. */
export function matchOf(copyKey: string): AlbumMatch | undefined {
  return store.get()[copyKey];
}

/** Every copy's match. */
export function allMatches(): Readonly<Record<string, AlbumMatch>> {
  return store.get();
}

/** Keeps a copy's match; one a person chose stands against any that isn't a choice. Whether it
 *  was kept. */
export function setMatch(copyKey: string, match: AlbumMatch): boolean {
  const all = store.get();
  if (all[copyKey]?.chosen && !match.chosen) return false;
  store.set({ ...all, [copyKey]: match });
  return true;
}

/** Forgets a copy's match, a choice included: its next look matches it again. */
export function clearMatch(copyKey: string): void {
  const all = store.get();
  if (!(copyKey in all)) return;
  const { [copyKey]: _gone, ...rest } = all;
  store.set(rest);
}
