// EXPERIMENT (0.7 exploration): persisted audio analysis. Two stores that
// join the Settings cache row and its Clear button: per-track analyses under
// CONTENT identity — the trackInfo key precedent; server object ids churn on
// rescans — and the tiny album-DR map, written only for albums whose every
// track measured. The track analyses keep ONE FILE PER ENTRY since 0.11.0
// (EntryStore): their single file had reached 14 MB, parsed whole on the
// first read and rewritten whole two seconds after every read; the many-key
// reads (the rows' DR and loudness) answer from the store's index alone.
import { join } from "node:path";
import { app } from "electron";
import type { AlbumDr, AudioAnalysis, KnownStats, MediaIndexPools } from "@shared/model";
import {
  currentFeatures,
  FEATURES_SINCE,
  KEY_VERSION,
  keyFromStored,
  keyName,
  TEMPO_VERSION,
  tempoBpm,
} from "@shared/model";
import { isRecord } from "@shared/guards";
import { storedWidth, toneOf, unb64 } from "@shared/analysisCodec";
import { DiskCache, registerCache } from "./diskCache";
import { EntryStore } from "./entryStore";
import {
  albumDrsFromTracks,
  legacyDrMoves,
  misreadAlbumDrs,
  type AlbumDrSources,
} from "./albumDrFromTracks";

/** Tracks kept with their whole analysis (about 63 KB each): a large library's worth (0.18.0; it was
 *  2,000, some 167 albums, past which the oldest lost their DR, loudness, tempo and key unsaid, and
 *  the albums compared by their sound with them). Settings' cache row says the size and clears it. */
const TRACK_CAP = 20_000;
/** Albums' own values, small and apart from their tracks': more than that many tracks make. */
const ALBUM_CAP = 10_000;

// What the rows read without opening an entry: its DR and loudness, and since 0.12.0 its tempo
// and key as Info says them (above their floors, and only from features whose facts still stand,
// shared/model). `sv` is the oldest features version its tempo and key were read from
// (FEATURES_SINCE): a summary made before tempo and key joined has none, and one made under
// another rule may hold a tempo since corrected or lack one that stands, so
// refreshAnalysisSummaries remakes both. `kv` is the key estimator's version
// (0.16.0): a summary made under another says the older estimator's key, so it is remade too, its
// key read again from the stored chroma.
interface Summary {
  dr: number;
  lufs: number | null;
  bpm?: number | null;
  key?: string | null;
  sv?: number;
  kv?: number;
  /** The tempo reading's version (0.19.0): one made under another is read again from its beats. */
  bv?: number;
  /** Its sound for the albums compared by it (0.18.0, "sounds like, in your library"): the tonal
   *  balance, the stereo width and the loudness range; `tv` the version they were made under (a
   *  summary made before is remade in the background, refreshAnalysisSummaries). */
  tone?: number[] | null;
  width?: number | null;
  lra?: number | null;
  tv?: number;
}

/** The sound summaries' version: 1, tone, width and loudness range (0.18.0). */
const TONE_VERSION = 1;
const tracks = new EntryStore<AudioAnalysis, Summary>({
  dir: () => join(app.getPath("userData"), "cache"),
  name: "analysis",
  cap: TRACK_CAP,
  summarize: (a) => {
    const f = currentFeatures(a.features);
    return {
      dr: a.dr,
      lufs: a.lufs ?? null,
      bpm: tempoBpm(f?.beats),
      key: keyName(keyFromStored(f)),
      sv: FEATURES_SINCE,
      kv: KEY_VERSION,
      bv: TEMPO_VERSION,
      tone: a.strip ? toneOf(unb64(a.strip.bands))?.map((v) => Math.round(v * 1000) / 1000) : null,
      width: storedWidth(f?.stereo),
      lra: a.lra ?? null,
      tv: TONE_VERSION,
    };
  },
  // the single-file cache before 0.11.0, read once into entry files and left in place
  legacyFile: "analysis.json",
  isValue: (v): v is AudioAnalysis => isAnalysisShape(v),
});
registerCache(tracks);
const albums = new DiskCache<AlbumDr>("albumdr", ALBUM_CAP);

// The IPC layer hands these unknowns from our own renderer; the guards keep
// the cache from swallowing a malformed shape (S38 — a seam gets a guard).
function isAnalysisShape(v: unknown): v is AudioAnalysis {
  return isRecord(v) && typeof v.dr === "number" && Array.isArray(v.peakQ) && Array.isArray(v.rmsQ);
}

function isAlbumDrShape(v: unknown): v is AlbumDr {
  return (
    isRecord(v) &&
    typeof v.dr === "number" &&
    typeof v.tracks === "number" &&
    typeof v.analyzedAt === "number"
  );
}

export function audioAnalysisGet(key: string): AudioAnalysis | null {
  return tracks.get(key);
}

export function audioAnalysisPut(key: string, analysis: unknown): void {
  if (isAnalysisShape(analysis)) tracks.set(key, analysis);
}

/** Each measured track's loudness strip (a byte a frame, base64), cache-only: all the Album tab's
 *  shape of every track draws, so a second screen asks this rather than whole analyses. */
export function audioLoudMany(keys: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of keys) {
    const loud = tracks.get(k)?.strip?.loud;
    if (loud) out[k] = loud;
  }
  return out;
}

/** The known DR per key — cache-only, for the album modal's rows and the range across them. */
export function audioDrMany(keys: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of keys) {
    const a = tracks.summary(k);
    if (a && a.dr > 0) out[k] = a.dr;
  }
  return out;
}

/** Cache-only DR, loudness, tempo and key per key (the rows' cells, the Tracks view's sorts and
 *  facets, the DR tooltip). Every stored track is in it, one with no figure to give too (silence;
 *  0.20.0): left out, it counted as never measured, and its album was measured again whenever its
 *  notes were first opened. */
export function audioStatsMany(keys: string[]): Record<string, KnownStats> {
  const out: Record<string, KnownStats> = {};
  for (const k of keys) {
    const a = tracks.summary(k);
    if (!a) continue;
    out[k] = { dr: a.dr > 0 ? a.dr : null, lufs: a.lufs, bpm: a.bpm ?? null, key: a.key ?? null };
  }
  return out;
}

/** Remakes the summaries made before tempo and key were in them, or under another features or
 *  key version or another reading of the tempo, in the background; resolves to how many changed (the rows then read again: main's
 *  analysisStats push). */
export function refreshAnalysisSummaries(): Promise<number> {
  return tracks.refreshSummaries(
    (s) =>
      s.sv !== FEATURES_SINCE ||
      s.kv !== KEY_VERSION ||
      s.bv !== TEMPO_VERSION ||
      s.tv !== TONE_VERSION,
  );
}

export function albumDrPut(key: string, entry: unknown): void {
  if (isAlbumDrShape(entry)) albums.set(key, entry);
}

/** Albums whose every track is now measured get their DR recorded (albumDrsFromTracks): after
 *  a track's analysis is stored (its album only), and before the map is handed out (all). */
export function recordAlbumDrsFromTracks(
  pools: readonly MediaIndexPools[],
  onlyTrackKey?: string,
): { key: string; entry: AlbumDr }[] {
  const sources = (): AlbumDrSources => ({
    recorded: new Map(albums.snapshot()),
    dr: (k) => tracks.peekSummary(k)?.dr,
    hist: (k) => tracks.get(k)?.loudHist,
  });
  // the full pass, before the map is handed out: the values kept per artist and title before
  // 0.18.0, moved to their copies once, and those that counted a DR never read, taken out
  if (onlyTrackKey == null) {
    for (const { from, to, entry } of legacyDrMoves(pools, new Map(albums.snapshot()))) {
      if (to) albums.set(to, entry);
      albums.delete(from);
    }
    for (const key of misreadAlbumDrs(pools, sources())) albums.delete(key);
  }
  const found = albumDrsFromTracks(pools, sources(), onlyTrackKey);
  for (const { key, entry } of found) albums.set(key, entry);
  return found;
}

export function albumDrMap(): Record<string, AlbumDr> {
  return Object.fromEntries(albums.snapshot());
}

/** A track's sound as its summary holds it (the albums compared by it): null until measured with
 *  its strip, or before its summary was remade. Read without counting a use: a comparison sweeps
 *  every stored analysis, and must not make them all equally young. */
export function trackSound(key: string): {
  dr: number;
  lufs: number | null;
  lra: number | null;
  tone: number[];
  width: number | null;
} | null {
  const s = tracks.peekSummary(key);
  if (!s || s.dr <= 0 || !s.tone?.length) return null;
  return { dr: s.dr, lufs: s.lufs, lra: s.lra ?? null, tone: s.tone, width: s.width ?? null };
}
