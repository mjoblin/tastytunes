// EXPERIMENT (0.7 exploration): the Analyze-audio sweep and the album-DR
// map's renderer face. Sweeps are SEQUENTIAL and GLOBALLY SERIALIZED —
// media servers dislike concurrent fetches (the range sweep's Asset
// lesson), and one queue gives the progress affordance a single honest
// position. An album's DR is recorded only when EVERY track measured: the
// TT album value is the mean of all its tracks, so a partial read has no
// honest number (per-track results still persist, so a retry only reads
// what's missing).
import { useCallback, useEffect, useMemo, useState } from "react";
import { tt } from "@/api";
import { useStore } from "@/store";
import { useAlbumPools } from "@/hooks/useIndexPools";
import {
  albumCopyOf,
  albumNameKey,
  keptForCopy,
  audioAnalysisKey,
  drWithheld,
  type AlbumDr,
  type MediaNode,
  integrateLoudnessHistograms,
  type KnownStats,
} from "@shared/model";
import { albumDr14 } from "@/lib/dr14";
import { analyzeTrack, storedIsCurrent } from "@/components/media/waveformAnalysis";

const pending = new Set<string>();
let queueTail: Promise<unknown> = Promise.resolve();
let waiting = 0;
/** The albums queued or measuring, by album key, as main hears of them: an agent's export asks
 *  main whether its album is still being measured (main/app/analysisRuns). */
const analyzing = new Map<string, { serverUdn: string; albumId: string }>();
const tellMain = (): void => {
  void tt.analyzingAlbums([...analyzing.values()]).catch(() => undefined);
};

export interface AnalyzeAlbumResult {
  tracks: number;
  analyzed: number;
  /** The recorded album DR; null when any track failed to read, or had its DR withheld. */
  dr: number | null;
  /** Every track was already current, so every one was measured again (againIfDone). */
  again: boolean;
}

/**
 * ANALYZE AUDIO ALWAYS DOES REAL WORK (0.12.0), so a reanalysis can always be
 * forced. The tracks with no analysis, or one an earlier version wrote, are measured; when
 * there are none, every track is measured again from its file. A current analysis of an unchanged
 * file comes out the same, but a file replaced under the same title, artist, album and length
 * keeps its old one otherwise. True when the sweep should measure again.
 */
async function againIfDone(tracks: readonly MediaNode[]): Promise<boolean> {
  const current = await Promise.all(tracks.map((t) => storedIsCurrent(audioAnalysisKey(t))));
  return current.every(Boolean);
}

/** The reason Analyze audio is disabled on the streamer's own server: its
 *  ContentDirectory hands out device-internal file paths for the audio, not
 *  HTTP, so the bytes are out of reach by design (investigated 2026-08-29; a
 *  sweep of a stick ended at "Read 0 of 13 tracks"). */
export const USB_ANALYSIS_HINT = "Tracks on the streamer's USB drive can't be read.";

export async function analyzeAlbum(
  album: MediaNode,
  serverUdn: string,
  pathTitles: string[],
): Promise<AnalyzeAlbumResult | "busy" | null> {
  // which album the sweep is on, by its names (its progress, the guard against a second); its
  // DR is kept per copy, named once its tracks are known
  const key = albumNameKey(album);
  if (pending.has(key)) return "busy";
  pending.add(key);
  analyzing.set(key, { serverUdn, albumId: album.id });
  tellMain();
  waiting++;
  const run = queueTail.then(() => {
    waiting--;
    return sweep(key, album, serverUdn, pathTitles);
  });
  queueTail = run.catch(() => undefined);
  try {
    return await run;
  } finally {
    pending.delete(key);
    analyzing.delete(key);
    tellMain();
  }
}

async function sweep(
  key: string,
  album: MediaNode,
  serverUdn: string,
  pathTitles: string[],
): Promise<AnalyzeAlbumResult | null> {
  const progress = (at: number, total: number): void =>
    useStore.getState().setAnalysisProgress({
      key,
      album: album.title,
      at,
      total,
      queued: waiting,
    });
  // Visible from the first breath — the browse and the first fetch are
  // exactly the silent seconds the affordance exists for (total 0 = "still
  // counting"; the indicator withholds numbers until they're real).
  progress(0, 0);
  try {
    let nodes: MediaNode[];
    try {
      nodes = await tt.mediaBrowse(serverUdn, album.id, [...pathTitles, album.title]);
    } catch {
      return null;
    }
    const tracks: MediaNode[] = nodes.filter((n) => !n.isContainer);
    if (tracks.length === 0) {
      // A box set browses as volumes — descend one level for their tracks.
      for (const c of nodes.filter((n) => n.isContainer)) {
        try {
          const kids = await tt.mediaBrowse(serverUdn, c.id, [...pathTitles, album.title, c.title]);
          tracks.push(...kids.filter((n) => !n.isContainer));
        } catch {
          // an unreadable volume leaves the album incomplete below
        }
      }
    }
    if (tracks.length === 0) return null;
    const again = await againIfDone(tracks);
    const drs = await sweepTracks(tracks, serverUdn, progress, again);
    const read = drs.filter((dr): dr is number => dr != null);
    if (read.length !== tracks.length)
      return { tracks: tracks.length, analyzed: drs.length, dr: null, again };
    // the album's loudness integrates across every track's gated blocks (the
    // standard's album measurement), read back from the cache just written
    const stored = await Promise.all(
      tracks.map((t) => tt.audioAnalysisGet(audioAnalysisKey(t)).catch(() => null)),
    );
    const hists: number[][] = [];
    for (const a of stored) if (a?.loudHist) hists.push(a.loudHist);
    const lufs = hists.length === tracks.length ? integrateLoudnessHistograms(hists) : null;
    // kept per copy (shared/model/copies): the index's own, else the one its tracks make (an
    // album browsed on a server no index has)
    const copy = album.copy ?? albumCopyOf(album, tracks);
    const entry: AlbumDr = {
      dr: albumDr14(read),
      tracks: tracks.length,
      analyzedAt: Date.now(),
      lufs,
      secs: copy.secs,
    };
    void tt.albumDrPut(copy.key, entry);
    useStore.getState().setAlbumDrEntry(copy.key, entry);
    return { tracks: tracks.length, analyzed: drs.length, dr: entry.dr, again };
  } finally {
    // a queued sweep repaints the affordance immediately; otherwise go quiet
    if (waiting === 0) useStore.getState().setAnalysisProgress(null);
  }
}

/** The per-track loop every sweep shares: sequential, progress at each step,
 *  the DRs of the tracks that read (null for one withheld: drWithheld). */
async function sweepTracks(
  tracks: readonly MediaNode[],
  serverUdn: string,
  progress: (at: number, total: number) => void,
  force = false,
): Promise<(number | null)[]> {
  const drs: (number | null)[] = [];
  for (let i = 0; i < tracks.length; i++) {
    progress(i + 1, tracks.length);
    const t = tracks[i];
    // a sweep's measuring never stops for a skip (0.14.0)
    const a = await analyzeTrack(t.serverUdn ?? serverUdn, t.id, audioAnalysisKey(t), {
      force,
      keep: true,
    });
    if (a) drs.push(drWithheld(a) ? null : a.dr);
  }
  return drs;
}

/**
 * One track measured in its turn on the sweeps' queue, quietly (0.16.0, the album being played:
 * lib/albumOnPlay): no progress shown, an Analyze audio asked for meanwhile waiting for this one
 * file only, the file read at the unhurried pace and kept against a skip. Its analysis, or null.
 */
export function analyzeInTurn(
  serverUdn: string,
  objectId: string,
  contentKey: string,
): Promise<Awaited<ReturnType<typeof analyzeTrack>>> {
  const run = queueTail.then(() =>
    analyzeTrack(serverUdn, objectId, contentKey, { keep: true, pace: true }).catch(() => null),
  );
  queueTail = run.catch(() => undefined);
  return run;
}

/**
 * Analyze an arbitrary set of tracks — the Tracks lens's "Analyze audio" on
 * whatever is shown ("all my 2023 tracks"). Same queue, same pulse (labelled
 * by the caller: "48 tracks"), same per-track persistence; no album DR is
 * written — an album's number needs an album's every track, and a filter is
 * not an album. Returns how many read.
 */
export async function analyzeTracks(
  label: string,
  tracks: readonly MediaNode[],
): Promise<{ tracks: number; analyzed: number; again: boolean } | "busy" | null> {
  if (tracks.length === 0) return null;
  const key = `tracks:${label}`;
  if (pending.has(key)) return "busy";
  pending.add(key);
  waiting++;
  const run = queueTail.then(async () => {
    waiting--;
    const progress = (at: number, total: number): void =>
      useStore.getState().setAnalysisProgress({ key, album: label, at, total, queued: waiting });
    progress(0, tracks.length);
    try {
      const again = await againIfDone(tracks);
      const drs = await sweepTracks(tracks, tracks[0].serverUdn ?? "", progress, again);
      return { tracks: tracks.length, analyzed: drs.length, again };
    } finally {
      if (waiting === 0) useStore.getState().setAnalysisProgress(null);
    }
  });
  queueTail = run.catch(() => undefined);
  try {
    return await run;
  } finally {
    pending.delete(key);
  }
}

let loadedFor: string | null = null;

/** The album-DR map, loaded into the store; surfaces read it live (the sweep and a track's
 *  stored analysis update it in place). Main fills in albums completed track by track when it
 *  hands the map out, so the map is asked again whenever the set of ready indexes changes (an
 *  index that lands after the first load). The loaded-for mark is module scope and never
 *  cleared in a cleanup — the StrictMode seed rule. */
export function useAlbumDr(): Record<string, AlbumDr> {
  const map = useStore((s) => s.albumDr);
  const ready = useStore((s) =>
    s.mediaIndex
      .filter((x) => x.state === "ready")
      .map((x) => x.udn)
      .sort()
      .join("|"),
  );
  useEffect(() => {
    if (loadedFor === ready) return;
    loadedFor = ready;
    void tt
      .albumDrMap()
      .then((m) => useStore.getState().setAlbumDr(m))
      // a read that failed (a second screen's app restarting, say) is asked again by the next
      // surface that opens, never kept as the map
      .catch(() => {
        if (loadedFor === ready) loadedFor = null;
      });
  }, [ready]);
  return map;
}

/** An album's DR, read per copy (0.18.0, shared/model/copies keptForCopy): its own copy's, or
 *  the index's copy of a browsed folder row, or the one kept under its names for an album no
 *  index has. The one reader every surface that shows an album's DR asks. */
export function useAlbumDrOf(): (album: MediaNode) => AlbumDr | null {
  const map = useAlbumDr();
  const pools = useAlbumPools();
  return useCallback((album: MediaNode) => keptForCopy(map, album, pools ?? []), [map, pools]);
}

/**
 * The KNOWN DR per content key — cache-only, never a fetch (audioDrMany) —
 * for every surface that shows a DR cell beside a track: the Tracks lens,
 * the Queue, a playlist's tracks, the Favorites tracks (2026-09-02, "DR
 * wherever a track row is"). Re-read when the key set changes and when a
 * sweep finishes; empty while waveforms are off. Recently Played cannot join:
 * its entries keep no duration, and duration is part of the content key.
 */
/** Known DR and loudness per content key — ONE cache-only read (main's
 *  audioStatsMany), re-read when the keys change or a sweep ends. */
export function useKnownStats(keys: readonly string[]): Record<string, KnownStats> {
  const waveformsOn = useStore((s) => s.settings.waveforms);
  const sweepIdle = useStore((s) => s.analysisProgress == null);
  // main remade the summaries (tempo and key joined them in 0.12.0): read again
  const epoch = useStore((s) => s.analysisStatsEpoch);
  const sig = keys.join("\u0000");
  const [map, setMap] = useState<Record<string, KnownStats>>({});
  useEffect(() => {
    if (!waveformsOn || !sweepIdle || sig === "") return;
    let stale = false;
    void tt
      .audioStatsMany(sig.split("\u0000"))
      .then((m) => {
        if (!stale) setMap(m);
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [sig, sweepIdle, waveformsOn, epoch]);
  return map;
}

/** Which of these keys have a stored analysis, in the order given: the same cache-only read,
 *  once, for a surface that draws a stored analysis rather than a cell (the Library's Tracks
 *  door picks its waveforms by it). */
export async function analyzedKeys(keys: readonly string[]): Promise<string[]> {
  const known = await tt.audioStatsMany([...keys]).catch(() => null);
  return known ? keys.filter((k) => k in known) : [];
}

/** The DR view of useKnownStats — what the Queue, Playlists and Favorites rows read. */
export function useKnownDrs(keys: readonly string[]): Record<string, number> {
  const stats = useKnownStats(keys);
  return useMemo(() => {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(stats)) if (v.dr != null) out[k] = v.dr;
    return out;
  }, [stats]);
}
