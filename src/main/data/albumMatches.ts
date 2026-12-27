import { join } from "node:path";
import { app } from "electron";
import { sameCopyLength, type AlbumCopy, type MatchHow } from "@shared/model";
import { isMbid } from "@shared/mbid";
import { jsonFileStore, type SavedPart } from "./jsonStore";

/**
 * EACH COPY'S RELEASE, KEPT FOR GOOD (0.18.0, Liner Notes step 1): which MusicBrainz release a copy
 * of an album is (by its copy key, shared/model/copies albumCopyOf), how it was found, and whether
 * a person chose it. Small, so it is one saved file, not a cache: a match is made once, and a
 * person's correction is never thrown away to make room. A choice is replaced only by another
 * choice, or cleared. A copy that no release agreed with is kept too ("none"), so it isn't asked
 * about again at every pass. The release's whole answer is kept apart (lookups/releaseAnswers):
 * it can always be asked again by its id. A match is a copy's by its key AND its length: two
 * albums alike in artist, title, track count and format (two self-titled records, a CD and its
 * remaster) share a key, so a key holds a short list, one match a length, read by the rule the DR
 * map keeps (sameCopyLength). What 1.0 keeps (ops docs/promises.md): this file's shape, read by
 * every later version; an entry a later version writes that this one doesn't read is carried
 * through and written back as it was, and stands as settled: nothing here matches that copy
 * again or chooses for it.
 */
export type { MatchHow };

/** A copy as its match is kept by: its key, and its length and track count for the rule two
 *  lengths are one copy's by. */
export type MatchCopy = Pick<AlbumCopy, "key" | "secs" | "tracks">;

export interface AlbumMatch {
  /** The MusicBrainz release's id; null when none agreed ("none"). */
  release: string | null;
  how: MatchHow;
  /** When it was made, in ms. */
  at: number;
  /** A person chose it: replaced only by another choice, or cleared. */
  chosen?: true;
  /** The matcher's version that made it (MATCHER_VERSION); absent: the first. */
  v?: number;
  /** Made this session and kept nowhere: a share of the asks ran out (lookups/albumMatch). Never
   *  saved. */
  unfinished?: true;
  /** The copy's length when it was made, in seconds (null when a track's is unknown); absent in a
   *  match made before lengths were kept, which agrees with any length. */
  secs?: number | null;
  /** Made while a file of the copy could not be read (no streamer, a server slow to answer):
   *  shown, and matched again by the library's pass, which reads the tags. */
  untagged?: true;
  /** The copy is this one medium of the release (one disc of a set kept as its own album), by
   *  its position; absent when the copy is the whole release's audio. */
  medium?: number;
  /** A person's choice alone: the copy's track lengths in seconds, shortest first, which its files
   *  keep when their tags change, so the choice is found again under the album's new name
   *  (lookups/choiceFollows). Absent when a track's length was unknown, or from before 0.19.0. */
  lengths?: number[];
}

/** The matcher's version, raised when it learns to find what it couldn't (2: an ISRC's releases
 *  reached, 0.18.0; 3: the album before the single of its name, 4: a release by its own name,
 *  0.18.0-rc.5), so a "none" an earlier one made is asked about again. */
export const MATCHER_VERSION = 4;
/** How long a "none" the matcher made stands before the copy is asked about again: MusicBrainz
 *  gains releases. A "none" a person chose stands for good. */
const NONE_STANDS_MS = 30 * 24 * 60 * 60 * 1000;

/** Whether a kept match still stands: a release or a person's choice always; the matcher's
 *  "none" for 30 days, and only when the matcher that made it is the current one. */
export function stands(m: AlbumMatch, now = Date.now()): boolean {
  if (m.release !== null || m.chosen) return true;
  return (m.v ?? 1) >= MATCHER_VERSION && now - m.at < NONE_STANDS_MS;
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

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function isAlbumMatch(v: unknown): v is AlbumMatch {
  if (!isRecord(v)) return false;
  const { release, how, at, chosen, secs, untagged, medium, lengths } = v;
  return (
    (release === null || isMbid(release)) &&
    typeof how === "string" &&
    HOWS.has(how as MatchHow) &&
    typeof at === "number" &&
    (chosen === undefined || chosen === true) &&
    (v.v === undefined || typeof v.v === "number") &&
    (secs === undefined || secs === null || typeof secs === "number") &&
    (untagged === undefined || untagged === true) &&
    (medium === undefined || (Number.isInteger(medium) && (medium as number) > 0)) &&
    (lengths === undefined ||
      (Array.isArray(lengths) && lengths.every((n) => typeof n === "number"))) &&
    (how === "none") === (release === null)
  );
}

/** A key's entry as the file keeps it: one match, or a list when copies of different lengths
 *  share the key. */
type Entry = AlbumMatch | AlbumMatch[];

const isEntry = (v: unknown): v is Entry =>
  Array.isArray(v) ? v.length > 0 && v.every(isAlbumMatch) : isAlbumMatch(v);

const listOf = (e: Entry | undefined): AlbumMatch[] => (e ? (Array.isArray(e) ? e : [e]) : []);

// a later version's entries this one doesn't read, by key: kept out of the app and written back
let carried: Record<string, unknown> = {};
let carriedNotes: string[] = [];

const store = jsonFileStore<Record<string, Entry>>({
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
    const out: Record<string, Entry> = {};
    if (parsed === undefined) return out;
    if (!isRecord(parsed)) {
      setAside.push("the file wasn't a set of matches, so none were read");
      return out;
    }
    for (const [k, v] of Object.entries(parsed)) {
      if (isEntry(v)) out[k] = v;
      else if (isRecord(v) || Array.isArray(v)) {
        carried[k] = v;
        carriedNotes.push(`the match for "${k}" isn't one this version reads, kept as it was`);
      } else setAside.push(`the match for "${k}" isn't one this version reads, left out`);
    }
    return out;
  },
});

/** The file, for a backup (data/backup). */
export const savedMatches: SavedPart = store;

/** A key's match for this copy: the one whose length agrees with the copy's (an older match
 *  with no length agrees with any). */
const forCopy = (list: readonly AlbumMatch[], copy: MatchCopy): AlbumMatch | undefined =>
  list.find((m) => sameCopyLength(m.secs, copy));

/** A copy's match; undefined when it has none yet, or its "none" no longer stands (stands: it is
 *  asked about again). */
export function matchOf(copy: MatchCopy): AlbumMatch | undefined {
  const m = forCopy(listOf(store.get()[copy.key]), copy);
  return m && stands(m) ? m : undefined;
}

/** A copy's kept match whether or not it still stands: a "none" past its time is still what a
 *  look shows until the library's pass asks again (choice B: the quiet pass, not a look). */
export function keptMatchFor(copy: MatchCopy): AlbumMatch | undefined {
  return forCopy(listOf(store.get()[copy.key]), copy);
}

/** Whether a later version of the app keeps this copy's match, in a shape this one doesn't read:
 *  settled, so nothing here matches it again or chooses for it. */
export function heldByLater(copy: Pick<MatchCopy, "key">): boolean {
  store.get(); // the file read first: its later entries are known once it is
  return copy.key in carried;
}

/** Every match kept. */
export function allMatches(): AlbumMatch[] {
  return Object.values(store.get()).flatMap(listOf);
}

/** Every match a person chose, with the key it is kept under. */
export function allChoices(): Array<{ key: string; match: AlbumMatch }> {
  return Object.entries(store.get()).flatMap(([key, e]) =>
    listOf(e).flatMap((match) => (match.chosen ? [{ key, match }] : [])),
  );
}

/** A person's choice kept as `to`'s instead of the copy it was made for, whose tags have changed.
 *  In one write, so it is never under both or neither. Whether it moved. */
export function moveChoice(from: { key: string; match: AlbumMatch }, to: MatchCopy): boolean {
  if (heldByLater(to)) return false;
  const all = store.get();
  const left = listOf(all[from.key]).filter((m) => m !== from.match);
  const there = (from.key === to.key ? left : listOf(all[to.key])).filter(
    (m) => !sameCopyLength(m.secs, to),
  );
  const { [from.key]: _was, ...others } = all;
  const entry = (list: AlbumMatch[]): Entry => (list.length === 1 ? list[0] : list);
  store.set({
    ...others,
    ...(left.length > 0 ? { [from.key]: entry(left) } : {}),
    [to.key]: entry([...there, { ...from.match, secs: to.secs }]),
  });
  return true;
}

/** Keeps a copy's match, with the copy's length; one a person chose stands against any that isn't
 *  a choice, and a later version's entry against anything. Whether it was kept. */
export function setMatch(copy: MatchCopy, match: AlbumMatch): boolean {
  if (heldByLater(copy)) return false;
  const all = store.get();
  const list = listOf(all[copy.key]);
  const was = forCopy(list, copy);
  if (was?.chosen && !match.chosen) return false;
  const { unfinished: _never, ...kept } = match;
  const next = [...list.filter((m) => m !== was), { ...kept, secs: copy.secs }];
  store.set({ ...all, [copy.key]: next.length === 1 ? next[0] : next });
  return true;
}

/** Every match of a release MusicBrainz has joined into another, choices too, as that one's: the
 *  same release under the id it answers with now, the rest of each match as it was. Whether any
 *  was its. */
export function moveRelease(was: string, now: string): boolean {
  if (!isMbid(now)) return false;
  const all = store.get();
  const moved = Object.entries(all).filter(([, e]) => listOf(e).some((m) => m.release === was));
  if (moved.length === 0) return false;
  const one = (m: AlbumMatch): AlbumMatch => (m.release === was ? { ...m, release: now } : m);
  const next = moved.map(([k, e]): [string, Entry] => [k, Array.isArray(e) ? e.map(one) : one(e)]);
  store.set({ ...all, ...Object.fromEntries(next) });
  return true;
}

/** Forgets a copy's match, a choice included: its next look matches it again. */
export function clearMatch(copy: MatchCopy): void {
  if (heldByLater(copy)) return;
  const all = store.get();
  const list = listOf(all[copy.key]);
  const was = forCopy(list, copy);
  if (!was) return;
  const rest = list.filter((m) => m !== was);
  const { [copy.key]: _gone, ...others } = all;
  store.set(
    rest.length === 0 ? others : { ...others, [copy.key]: rest.length === 1 ? rest[0] : rest },
  );
}
