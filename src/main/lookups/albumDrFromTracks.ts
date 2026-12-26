import {
  albumCopyOf,
  albumDr14,
  albumsWithOwnTracks,
  audioAnalysisKey,
  drWithheld,
  integrateLoudnessHistograms,
  sameCopyLength,
  type AlbumCopy,
  type AlbumDr,
  type MediaIndexPools,
  type MediaNode,
} from "@shared/model";

/** What the album check reads: the recorded album values and each track's measured DR. */
export interface AlbumDrSources {
  /** The album DRs already recorded, by album key. */
  recorded: ReadonlyMap<string, AlbumDr>;
  /** A track's measured DR by its content key; undefined when it has not been analysed. */
  dr(trackKey: string): number | undefined;
  /** A track's loudness histogram, read only for an album found complete, and for a DR of 0. */
  hist(trackKey: string): readonly number[] | null | undefined;
}

interface PoolCopies {
  /** Each album with its own tracks (by its folder where the server gives one, so two copies on
   *  one server are two), by which copy it is. */
  copies: Map<string, Array<{ own: MediaNode[]; copy: AlbumCopy }>>;
  /** The copies each track is on, by its content key. */
  holding: Map<string, Set<string>>;
}
const worked = new WeakMap<MediaIndexPools, PoolCopies>();

function copiesIn(pool: MediaIndexPools): PoolCopies {
  const had = worked.get(pool);
  if (had) return had;
  const copies: PoolCopies["copies"] = new Map();
  const holding: PoolCopies["holding"] = new Map();
  for (const { album, own } of albumsWithOwnTracks(pool)) {
    if (!album.artist || own.length === 0) continue;
    const copy = album.copy ?? albumCopyOf(album, own);
    const same = copies.get(copy.key);
    if (same) same.push({ own, copy });
    else copies.set(copy.key, [{ own, copy }]);
    for (const t of own) {
      const k = audioAnalysisKey(t);
      const on = holding.get(k);
      if (on) on.add(copy.key);
      else holding.set(k, new Set([copy.key]));
    }
  }
  const made = { copies, holding };
  worked.set(pool, made);
  return made;
}

/** Whether a measured track's DR was withheld (its histogram opened only for a DR of 0). */
function withheld(src: AlbumDrSources, trackKey: string): boolean {
  const dr = src.dr(trackKey);
  return dr != null && dr <= 0 && drWithheld({ dr, loudHist: src.hist(trackKey) });
}

/**
 * AN ALBUM'S DR FROM ITS TRACKS (an album page showed no DR for an album nine-tenths measured by
 * play). The album value used to be written by the album sweep alone, so tracks measured
 * one at a time as they played (or by the Tracks lens's Analyze audio) never added up to an
 * album. Every album in the ready indexes whose every track is measured gets the sweep's own
 * number: albumDr14 of the track DRs (the reference's mean of every track, a DR0 interlude
 * included), and the loudness integrated across their histograms when every track carries
 * one. An album with a track whose DR was withheld gets none. An album already recorded at its track count is left as it is; one recorded at another
 * count (tracks added or removed) is recorded again. Kept per copy since 0.18.0
 * (shared/model/copies albumCopyOf): a CD rip and a hi-res copy of one album are two entries,
 * each album's own tracks found by its folder where the server gives one. Copies alike in every
 * fact (twin editions with the same tracks and format) are left to an explicit sweep: nothing
 * tells them apart. An album with no artist is left too (its tracks cannot be told from a
 * same-titled album's). With `onlyTrackKey`, only the album holding that track, found without
 * walking the library: a pool never changes, so what its albums hold is worked out once
 * (copiesIn), where each track measured in a sweep walked every album again.
 */
export function albumDrsFromTracks(
  pools: readonly MediaIndexPools[],
  src: AlbumDrSources,
  onlyTrackKey?: string,
  now = Date.now(),
): { key: string; entry: AlbumDr }[] {
  const out: { key: string; entry: AlbumDr }[] = [];
  const done = new Set<string>();
  for (const pool of pools) {
    const { copies, holding } = copiesIn(pool);
    for (const key of onlyTrackKey != null ? (holding.get(onlyTrackKey) ?? []) : copies.keys()) {
      const same = copies.get(key) ?? [];
      if (same.length !== 1 || done.has(key)) continue;
      const { own, copy } = same[0];
      const keys = own.map((t) => audioAnalysisKey(t));
      const kept = src.recorded.get(key);
      if (kept?.tracks === own.length && sameCopyLength(kept.secs, copy)) continue;
      const drs: number[] = [];
      for (const k of keys) {
        const dr = src.dr(k);
        if (dr == null) break;
        drs.push(dr);
      }
      if (drs.length !== keys.length || keys.some((k) => withheld(src, k))) continue;
      const hists: (readonly number[])[] = [];
      for (const k of keys) {
        const h = src.hist(k);
        if (h) hists.push(h);
      }
      const lufs = hists.length === keys.length ? integrateLoudnessHistograms(hists) : null;
      out.push({
        key,
        entry: { dr: albumDr14(drs), tracks: own.length, analyzedAt: now, lufs, secs: copy.secs },
      });
      done.add(key);
    }
  }
  return out;
}

/**
 * ALBUM DRS KEPT WITH A WITHHELD TRACK COUNTED AS A 0 (before 0.20.0), by album key: read from the
 * tracks' own results, so nothing is measured again to find them. A track measured with a DR since
 * completes its album as any other does (albumDrsFromTracks).
 */
export function misreadAlbumDrs(pools: readonly MediaIndexPools[], src: AlbumDrSources): string[] {
  const out = new Set<string>();
  for (const pool of pools)
    for (const [key, same] of copiesIn(pool).copies) {
      const kept = src.recorded.get(key);
      if (!kept) continue;
      const ofKept = same.filter(
        ({ own, copy }) => kept.tracks === own.length && sameCopyLength(kept.secs, copy),
      );
      if (ofKept.some(({ own }) => own.some((t) => withheld(src, audioAnalysisKey(t)))))
        out.add(key);
    }
  return [...out];
}

/** A key the DR map has kept per copy since 0.18.0: artist|title|tracks|rate|bits. */
const COPY_KEY = /\|\d+\|\d*\|\d*$/;

/**
 * THE DR VALUES KEPT BEFORE 0.18.0, read once: an entry under artist|title moves to its copy when
 * exactly one album copy in the ready indexes has those names and that track count (it can be no
 * other's; the same files on two media servers are one copy, met twice), and is dropped from the
 * old key either way once an index has an album of that name;
 * one whose album no index has stays where it is, read by name (keptForCopy) until it does. Its
 * copy's own tracks then refresh it as they are measured (albumDrsFromTracks).
 */
export function legacyDrMoves(
  pools: readonly MediaIndexPools[],
  recorded: ReadonlyMap<string, AlbumDr>,
): { from: string; to: string | null; entry: AlbumDr }[] {
  const copies = new Map<string, AlbumCopy[]>();
  for (const pool of pools)
    for (const album of pool.albums) {
      if (!album.copy) continue;
      const named = `${album.artist ?? ""}|${album.title}`.toLowerCase();
      copies.set(named, [...(copies.get(named) ?? []), album.copy]);
    }
  const out: { from: string; to: string | null; entry: AlbumDr }[] = [];
  for (const [from, entry] of recorded) {
    if (COPY_KEY.test(from)) continue;
    const candidates = copies.get(from);
    if (!candidates) continue;
    const fit = candidates.filter((c) => c.tracks === entry.tracks);
    // told apart by key and length, as a kept value is read back: two servers' indexes of the same
    // files hold the same key, and counting them as two dropped the value with nowhere to go
    const [first] = fit;
    const one =
      first != null && fit.every((c) => c.key === first.key && sameCopyLength(c.secs, first));
    const to = one && !recorded.has(first.key) ? first.key : null;
    out.push({ from, to, entry: to ? { ...entry, secs: first.secs } : entry });
  }
  return out;
}
